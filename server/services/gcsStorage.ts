/**
 * Storage path helpers & Replit Object Storage file listing.
 *
 * Google Cloud Storage (GCS) and Cloud Run support have been retired.
 * All media is stored and served exclusively via Replit Object Storage.
 * Exported helper signatures are retained for caller compatibility.
 */

// Startup environment logging
console.log(`[Storage Config] Environment detection:`);
console.log(`  - REPL_ID: ${process.env.REPL_ID ? 'SET (Replit)' : 'NOT SET'}`);
console.log(`  - PRIVATE_OBJECT_DIR: ${process.env.PRIVATE_OBJECT_DIR ? 'SET' : 'NOT SET'}`);
if (process.env.PRIVATE_OBJECT_DIR) {
  console.log(`[Storage Config] ✅ Storage Backend: Replit Object Storage`);
  console.log(`[Storage Config]    /objects/* routes: ENABLED`);
} else {
  console.log(`[Storage Config] ⚠️ Replit Object Storage not configured (PRIVATE_OBJECT_DIR unset)`);
}

export function isCloudRun(): boolean {
  return false;
}

export function isReplitEnvironment(): boolean {
  return !!process.env.REPL_ID;
}

export function isGCSAvailable(): boolean {
  return false;
}

/**
 * Normalize an object path by stripping legacy gcs:// prefixes, full URL hosts,
 * and query strings (?t=timestamp, etc.).
 */
export function normalizeObjectPath(path: string | null | undefined): string | null {
  if (!path) return null;

  let cleanPath = path;

  if (cleanPath.startsWith('gcs://')) {
    cleanPath = cleanPath.substring(6);
  }

  try {
    if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
      const url = new URL(cleanPath);
      cleanPath = url.pathname.replace(/^\/+/, '');
    }
  } catch {
    // Not a URL, continue with path processing
  }

  const queryIndex = cleanPath.indexOf('?');
  if (queryIndex !== -1) {
    cleanPath = cleanPath.substring(0, queryIndex);
  }

  return cleanPath;
}

/**
 * Pass-through media path helper (Replit Object Storage serves via /objects?key=...).
 */
export async function transformToSignedUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  return path;
}

export async function safeTransformToSignedUrl(path: string): Promise<string> {
  return path;
}

export async function transformScenarioMedia(scenario: any): Promise<any> {
  return scenario;
}

export async function transformScenariosMedia(scenarios: any[]): Promise<any[]> {
  return scenarios;
}

export async function transformPersonaMedia(persona: any): Promise<any> {
  return persona;
}

export async function transformPersonasMedia(personas: any[]): Promise<any[]> {
  return personas;
}

/**
 * List files in Replit Object Storage with the given prefix.
 */
export async function listGCSFiles(prefix: string): Promise<{ name: string; signedUrl: string; updatedAt: Date }[]> {
  const publicSearchPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS;
  if (!publicSearchPaths) {
    return [];
  }

  try {
    const { getObjectStorageClient } = await import("../replit_integrations/object_storage/objectStorage");
    const storageClient = getObjectStorageClient();

    const searchPaths = publicSearchPaths.split(',').map(p => p.trim()).filter(p => p.length > 0);
    if (searchPaths.length === 0) {
      console.error('PUBLIC_OBJECT_SEARCH_PATHS is empty');
      return [];
    }

    const allResults: { name: string; signedUrl: string; updatedAt: Date }[] = [];

    for (const searchPath of searchPaths) {
      const cleanPath = searchPath.startsWith('/') ? searchPath.slice(1) : searchPath;
      const parts = cleanPath.split('/');
      if (parts.length < 1) continue;

      const bucketName = parts[0];
      const bucket = storageClient.bucket(bucketName);
      const basePath = parts.slice(1).join('/');
      const fullPrefix = basePath ? `${basePath}/${prefix}` : prefix;

      console.log(`📁 Replit Object Storage 파일 목록 조회: bucket=${bucketName}, prefix=${fullPrefix}`);

      const [files] = await bucket.getFiles({ prefix: fullPrefix });

      for (const file of files) {
        if (file.name.endsWith('/')) continue;

        try {
          const metadata = file.metadata;
          const relativePath = basePath && file.name.startsWith(basePath + '/')
            ? file.name.substring(basePath.length + 1)
            : file.name;

          allResults.push({
            name: relativePath,
            signedUrl: `/objects?key=${encodeURIComponent(relativePath)}`,
            updatedAt: metadata.updated ? new Date(metadata.updated) : new Date()
          });
        } catch (signError) {
          console.error(`파일 처리 실패: ${file.name}`, signError);
        }
      }
    }

    allResults.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    console.log(`📁 Found ${allResults.length} files with prefix: ${prefix}`);

    return allResults;
  } catch (error) {
    console.error('Replit Object Storage 파일 목록 조회 실패:', error);
    return [];
  }
}
