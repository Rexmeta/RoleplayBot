import * as fs from 'fs';
import * as path from 'path';
import { ObjectStorageService } from '../replit_integrations/object_storage';
import { storage } from '../storage';
import {
  auditReferencedMedia,
  collectReferencedMedia,
  formatMediaPreflightReport,
  type MediaPreflightReportFormat,
} from '../services/objectStorageMediaPreflight';

const objectStorage = new ObjectStorageService();

interface PreflightReportOptions {
  path: string;
  format: MediaPreflightReportFormat;
}

function parsePreflightReportOptions(args: string[]): PreflightReportOptions | undefined {
  let reportPath: string | undefined;
  let reportFormat: MediaPreflightReportFormat | undefined;

  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--preflight-report') {
      reportPath = args[++index];
      if (!reportPath || reportPath.startsWith('--')) {
        throw new Error('--preflight-report requires an output path');
      }
    } else if (args[index] === '--preflight-report-format') {
      const value = args[++index];
      if (value !== 'json' && value !== 'csv') {
        throw new Error('--preflight-report-format must be json or csv');
      }
      reportFormat = value;
    }
  }

  if (reportPath && !reportFormat) {
    throw new Error('--preflight-report-format is required when --preflight-report is used');
  }
  if (reportFormat && !reportPath) {
    throw new Error('--preflight-report is required when --preflight-report-format is used');
  }
  return reportPath && reportFormat ? { path: reportPath, format: reportFormat } : undefined;
}

function savePreflightReport(
  results: Awaited<ReturnType<typeof auditReferencedMedia>>,
  reportOptions?: PreflightReportOptions,
): void {
  if (!reportOptions) return;
  const reportPath = path.resolve(process.cwd(), reportOptions.path);
  fs.writeFileSync(reportPath, formatMediaPreflightReport(results, reportOptions.format), 'utf8');
  console.log(`사전 점검 보고서 저장: ${reportPath} (${reportOptions.format})`);
}

async function runMediaPreflight(reportOptions?: PreflightReportOptions): Promise<number> {
  console.log('\n=== 참조 미디어 Object Storage 사전 점검 (읽기 전용) ===');
  const scenarios = await storage.getAllScenarios(true);
  const personas = await storage.getAllMbtiPersonas();
  const references = collectReferencedMedia(scenarios, personas);

  if (references.length === 0) {
    console.log('검사할 시나리오 이미지·인트로 비디오 또는 페르소나 이미지 참조가 없습니다.');
    savePreflightReport([], reportOptions);
    return 0;
  }

  const results = await auditReferencedMedia(
    references,
    (key) => objectStorage.publicObjectExists(key),
  );
  const missing = results.filter((result) => !result.existsInPublicStorage);
  const locallyAvailable = missing.filter((result) => result.sourceAvailable).length;

  console.log(`참조 ${results.length}개 검사, 공개 Object Storage 누락 ${missing.length}개`);
  for (const result of missing) {
    const sourceStatus = result.sourceAvailable
      ? `로컬 원본 있음: ${result.localSourcePath}`
      : '로컬 원본 없음';
    console.log(`  ❌ ${result.owner} ${result.field}: ${result.key} (${sourceStatus})`);
  }
  if (missing.length > 0) {
    console.log(`누락 키 중 로컬 원본 확인 가능: ${locallyAvailable}/${missing.length}`);
  }
  savePreflightReport(results, reportOptions);
  return missing.length;
}

interface MigrationResult {
  success: boolean;
  migratedFiles: number;
  errors: string[];
}

async function uploadFileToObjectStorage(
  filePath: string,
  contentType: string
): Promise<string> {
  const buffer = fs.readFileSync(filePath);
  const uploadURL = await objectStorage.getObjectEntityUploadURL();
  
  const response = await fetch(uploadURL, {
    method: 'PUT',
    body: buffer,
    headers: {
      'Content-Type': contentType,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to upload: ${response.status}`);
  }

  const normalizedPath = objectStorage.normalizeObjectEntityPath(uploadURL);
  
  await objectStorage.trySetObjectEntityAclPolicy(uploadURL, {
    owner: 'system',
    visibility: 'public',
  });

  return normalizedPath;
}

async function migrateScenarioImages(): Promise<MigrationResult> {
  const result: MigrationResult = { success: true, migratedFiles: 0, errors: [] };
  const scenarioImagesDir = path.join(process.cwd(), 'scenarios', 'images');
  
  if (!fs.existsSync(scenarioImagesDir)) {
    console.log('📁 시나리오 이미지 디렉토리가 없습니다. 건너뜁니다.');
    return result;
  }

  const files = fs.readdirSync(scenarioImagesDir);
  console.log(`📁 시나리오 이미지 ${files.length}개 발견`);

  for (const file of files) {
    try {
      const filePath = path.join(scenarioImagesDir, file);
      const stat = fs.statSync(filePath);
      
      if (!stat.isFile()) continue;
      
      const ext = path.extname(file).toLowerCase();
      let contentType = 'image/webp';
      if (ext === '.png') contentType = 'image/png';
      if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
      
      console.log(`  ⬆️ 업로드 중: ${file}`);
      const objectPath = await uploadFileToObjectStorage(filePath, contentType);
      console.log(`  ✅ 완료: ${objectPath}`);
      
      result.migratedFiles++;
    } catch (error: any) {
      console.error(`  ❌ 실패: ${file} - ${error.message}`);
      result.errors.push(`${file}: ${error.message}`);
    }
  }

  return result;
}

async function migrateScenarioVideos(): Promise<MigrationResult> {
  const result: MigrationResult = { success: true, migratedFiles: 0, errors: [] };
  const videosDir = path.join(process.cwd(), 'scenarios', 'videos');
  
  if (!fs.existsSync(videosDir)) {
    console.log('📁 비디오 디렉토리가 없습니다. 건너뜁니다.');
    return result;
  }

  const files = fs.readdirSync(videosDir);
  console.log(`📁 비디오 ${files.length}개 발견`);

  for (const file of files) {
    try {
      const filePath = path.join(videosDir, file);
      const stat = fs.statSync(filePath);
      
      if (!stat.isFile()) continue;
      
      const ext = path.extname(file).toLowerCase();
      let contentType = 'video/webm';
      if (ext === '.mp4') contentType = 'video/mp4';
      
      console.log(`  ⬆️ 업로드 중: ${file}`);
      const objectPath = await uploadFileToObjectStorage(filePath, contentType);
      console.log(`  ✅ 완료: ${objectPath}`);
      
      result.migratedFiles++;
    } catch (error: any) {
      console.error(`  ❌ 실패: ${file} - ${error.message}`);
      result.errors.push(`${file}: ${error.message}`);
    }
  }

  return result;
}

async function migratePersonaImages(): Promise<MigrationResult> {
  const result: MigrationResult = { success: true, migratedFiles: 0, errors: [] };
  const personasDir = path.join(process.cwd(), 'attached_assets', 'personas');
  
  if (!fs.existsSync(personasDir)) {
    console.log('📁 페르소나 이미지 디렉토리가 없습니다. 건너뜁니다.');
    return result;
  }

  const personaFolders = fs.readdirSync(personasDir);
  console.log(`📁 페르소나 ${personaFolders.length}개 발견`);

  for (const personaId of personaFolders) {
    const personaPath = path.join(personasDir, personaId);
    const stat = fs.statSync(personaPath);
    
    if (!stat.isDirectory()) continue;
    
    const genderFolders = fs.readdirSync(personaPath);
    
    for (const genderFolder of genderFolders) {
      const genderPath = path.join(personaPath, genderFolder);
      const genderStat = fs.statSync(genderPath);
      
      if (!genderStat.isDirectory()) continue;
      
      const imageFiles = fs.readdirSync(genderPath);
      
      for (const imageFile of imageFiles) {
        try {
          const imagePath = path.join(genderPath, imageFile);
          const imgStat = fs.statSync(imagePath);
          
          if (!imgStat.isFile()) continue;
          
          const ext = path.extname(imageFile).toLowerCase();
          if (!['.webp', '.png', '.jpg', '.jpeg'].includes(ext)) continue;
          
          let contentType = 'image/webp';
          if (ext === '.png') contentType = 'image/png';
          if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
          
          console.log(`  ⬆️ 업로드 중: ${personaId}/${genderFolder}/${imageFile}`);
          const objectPath = await uploadFileToObjectStorage(imagePath, contentType);
          console.log(`  ✅ 완료: ${objectPath}`);
          
          result.migratedFiles++;
        } catch (error: any) {
          console.error(`  ❌ 실패: ${personaId}/${genderFolder}/${imageFile} - ${error.message}`);
          result.errors.push(`${personaId}/${genderFolder}/${imageFile}: ${error.message}`);
        }
      }
    }
  }

  return result;
}

async function main() {
  const reportOptions = parsePreflightReportOptions(process.argv.slice(2));
  const preflightOnly = process.argv.includes('--preflight-only');
  if (preflightOnly) {
    console.log('🔎 Object Storage 참조 미디어 사전 점검 시작 (업로드/DB 변경 없음)...');
    const missingCount = await runMediaPreflight(reportOptions);
    if (missingCount > 0) process.exitCode = 1;
    return;
  }

  console.log('🚀 Object Storage 마이그레이션 시작...\n');
  
  console.log('=== 시나리오 이미지 마이그레이션 ===');
  const scenarioResult = await migrateScenarioImages();
  
  console.log('\n=== 비디오 마이그레이션 ===');
  const videoResult = await migrateScenarioVideos();
  
  console.log('\n=== 페르소나 이미지 마이그레이션 ===');
  const personaResult = await migratePersonaImages();
  
  console.log('\n=== 마이그레이션 결과 ===');
  console.log(`시나리오 이미지: ${scenarioResult.migratedFiles}개 완료, ${scenarioResult.errors.length}개 오류`);
  console.log(`비디오: ${videoResult.migratedFiles}개 완료, ${videoResult.errors.length}개 오류`);
  console.log(`페르소나 이미지: ${personaResult.migratedFiles}개 완료, ${personaResult.errors.length}개 오류`);
  
  const totalMigrated = scenarioResult.migratedFiles + videoResult.migratedFiles + personaResult.migratedFiles;
  const totalErrors = scenarioResult.errors.length + videoResult.errors.length + personaResult.errors.length;
  
  console.log(`\n총 ${totalMigrated}개 파일 마이그레이션 완료, ${totalErrors}개 오류`);
  
  if (totalErrors > 0) {
    console.log('\n=== 오류 상세 ===');
    [...scenarioResult.errors, ...videoResult.errors, ...personaResult.errors].forEach(e => console.log(`  - ${e}`));
    process.exitCode = 1;
  }

  const unresolvedMediaCount = await runMediaPreflight(reportOptions);
  if (unresolvedMediaCount > 0) {
    console.error(`\n⚠️ Object Storage 동기화 미완료: ${unresolvedMediaCount}개 참조 미디어 키가 공개 경로에서 해결되지 않았습니다.`);
    process.exitCode = 1;
  } else {
    console.log('\n✅ 모든 참조 미디어 키가 공개 Object Storage에서 확인되었습니다.');
  }
}

main().catch((error) => {
  console.error('Object Storage migration/preflight failed:', error);
  process.exitCode = 1;
});
