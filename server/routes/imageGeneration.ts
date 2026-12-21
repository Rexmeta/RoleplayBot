import { Router } from 'express';
import { GoogleGenAI } from "@google/genai";
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { trackImageUsage } from '../services/aiUsageTracker';
import { fileManager } from '../services/fileManager';
import { mediaStorage } from '../services/mediaStorage';
import { transformToSignedUrl } from '../services/gcsStorage';
import { asyncHandler, createHttpError } from './routerHelpers';
import { escapeHtml, assertSafePathSegment, assertSafeJoinedPath } from '../utils/htmlEscape';
import { getModelForFeature } from '../services/aiServiceFactory';
import {
  normalizeTemplateKey,
  resolveTemplatePromptHint,
  bulkPersonaTemplatePlanRequestSchema,
  bulkPersonaTemplateStartRequestSchema,
} from '../../shared/personaImageTemplates';
import { isAuthenticated } from '../auth';
import { isOperatorOrAdmin } from '../middleware/authMiddleware';
import { BulkPersonaImageJobManager, createDefaultBulkDeps } from '../services/bulkPersonaImageJob';

const IMAGE_CONFIG = {
  scenario: {
    original: { width: 1200, height: 800, quality: 85 },
    thumbnail: { width: 400, height: 300, quality: 80 }
  },
  persona: {
    original: { width: 800, height: 800, quality: 90 },
    thumbnail: { width: 200, height: 200, quality: 80 }
  }
};

const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const genAI = new GoogleGenAI({ apiKey });

const router = Router();

router.post('/generate-scenario-image', asyncHandler(async (req, res) => {
  const {
    scenarioId,
    scenarioTitle,
    description,
    theme,
    industry,
    situation,
    timeline,
    stakes,
    playerRole,
    personas,
    objectives,
    skills,
    customPrompt,
  } = req.body;

  if (!scenarioTitle) {
    throw createHttpError(400, '시나리오 제목이 필요합니다.');
  }

  const imageModel = await getModelForFeature('image');

  let oldImagePath: string | null = null;
  let existingScenario: any = null;
  if (scenarioId) {
    try {
      existingScenario = await fileManager.getScenarioById(scenarioId);
      oldImagePath = existingScenario?.image || null;
    } catch (e) {
      // 기존 시나리오를 찾지 못해도 진행
    }
  }

  let imagePrompt: string;
  if (customPrompt && customPrompt.trim()) {
    imagePrompt = `Photorealistic professional business photograph: ${escapeHtml(customPrompt.trim())}. `;
    imagePrompt += `High quality corporate photography, natural lighting, sharp focus, professional setting, modern business environment. `;
    imagePrompt += `NO text, NO speech bubbles, NO captions, NO graphic overlays.`;
  } else {
    const resolvedDescription = description || existingScenario?.description;
    const resolvedTheme = theme || existingScenario?.theme;
    const resolvedIndustry = industry || existingScenario?.industry;
    const resolvedSituation = situation || existingScenario?.context?.situation;
    const resolvedTimeline = timeline || existingScenario?.context?.timeline;
    const resolvedStakes = stakes || existingScenario?.context?.stakes;
    const resolvedPlayerRole = playerRole || existingScenario?.context?.playerRole;
    const resolvedPersonas = Array.isArray(personas) && personas.length > 0
      ? personas
      : existingScenario?.personas;
    const resolvedObjectives = Array.isArray(objectives) && objectives.length > 0
      ? objectives
      : existingScenario?.objectives;
    const resolvedSkills = Array.isArray(skills) && skills.length > 0
      ? skills
      : existingScenario?.skills;

    imagePrompt = generateImagePrompt(
      scenarioTitle,
      resolvedDescription,
      resolvedTheme,
      resolvedIndustry,
      resolvedSituation,
      {
        timeline: resolvedTimeline,
        stakes: resolvedStakes,
        playerRole: resolvedPlayerRole,
        personas: resolvedPersonas,
        objectives: resolvedObjectives,
        skills: resolvedSkills,
      },
    );
  }

  console.log(`🎨 Gemini 이미지 생성 요청: ${scenarioTitle}`);
  console.log(`프롬프트: ${imagePrompt}`);

  let result: any;
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });
    result = await ai.models.generateContent({
      model: imageModel,
      contents: [{ role: 'user', parts: [{ text: imagePrompt }] }]
    });
  } catch (apiError: any) {
    console.error('Gemini 이미지 생성 오류:', apiError);
    if (apiError.message?.includes('quota') || apiError.status === 429) {
      let retryAfter: string | null = null;
      let isFreeTierLimit = false;
      try {
        const parsed = JSON.parse(apiError.message);
        const violations = parsed?.error?.details?.find((d: any) => d['@type']?.includes('QuotaFailure'))?.violations || [];
        isFreeTierLimit = violations.some((v: any) => v.quotaId?.includes('FreeTier'));
        const retryInfo = parsed?.error?.details?.find((d: any) => d['@type']?.includes('RetryInfo'));
        if (retryInfo?.retryDelay) retryAfter = retryInfo.retryDelay;
      } catch {}
      throw Object.assign(createHttpError(429, '요청 한도 초과'), {
        error: '요청 한도 초과',
        details: isFreeTierLimit
          ? 'Gemini 이미지 생성 모델은 유료 API 키가 필요합니다. Google AI Studio에서 결제를 활성화해주세요.'
          : `API 요청 한도를 초과했습니다. ${retryAfter ? retryAfter + ' 후 다시' : '잠시 후'} 시도해주세요.`,
        retryAfter,
        isFreeTierLimit,
        fallbackImageUrl: 'https://images.unsplash.com/photo-1557804506-669a67965ba0?w=1024&h=1024&fit=crop&auto=format'
      });
    }
    if (apiError.message?.includes('safety') || apiError.message?.includes('policy')) {
      throw Object.assign(createHttpError(400, '콘텐츠 정책 위반'), {
        error: '콘텐츠 정책 위반',
        details: '생성하려는 이미지가 콘텐츠 정책에 위반됩니다. 다른 내용으로 시도해주세요.',
        fallbackImageUrl: 'https://images.unsplash.com/photo-1557804506-669a67965ba0?w=1024&h=1024&fit=crop&auto=format'
      });
    }
    throw apiError;
  }

  console.log('📋 Gemini API 응답:', JSON.stringify(result, null, 2));

  let imageUrl = null;
  if (result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts) {
    for (const part of result.candidates[0].content.parts) {
      if (part.inlineData) {
        const imageData = part.inlineData;
        imageUrl = `data:${imageData.mimeType};base64,${imageData.data}`;
        break;
      }
    }
  }

  if (!imageUrl) {
    console.error('❌ 이미지 데이터를 찾을 수 없음. candidates:', result.candidates);
    throw new Error('이미지가 생성되지 않았습니다. Gemini API 응답에서 이미지 데이터를 찾을 수 없습니다.');
  }

  const { imagePath: localImagePath } = await mediaStorage.saveScenarioImage(imageUrl, scenarioTitle);

  console.log(`✅ Gemini 이미지 생성 성공, Object Storage 저장 완료: ${localImagePath}`);

  trackImageUsage({
    model: imageModel,
    provider: 'gemini',
    metadata: { type: 'scenario', scenarioTitle }
  });

  if (scenarioId) {
    try {
      await fileManager.updateScenario(scenarioId, {
        image: localImagePath,
        imagePrompt: customPrompt || null
      } as any);
      console.log(`✅ 시나리오 이미지 URL 데이터베이스 저장 완료: ${scenarioId}`);

      if (oldImagePath && oldImagePath !== localImagePath) {
        const oldThumbPath = oldImagePath.replace('.webp', '-thumb.webp');
        const deleted = await mediaStorage.deleteMultipleFromStorage([oldImagePath, oldThumbPath]);
        if (deleted > 0) {
          console.log(`🗑️ 기존 시나리오 이미지 삭제 완료: ${deleted}개 파일`);
        }
      }
    } catch (dbError) {
      console.error('❌ 시나리오 이미지 URL 데이터베이스 저장 실패:', dbError);
    }
  }

  const signedImageUrl = await transformToSignedUrl(localImagePath) || localImagePath;

  res.json({
    success: true,
    imageUrl: signedImageUrl,
    storagePath: localImagePath,
    originalImageUrl: imageUrl,
    prompt: imagePrompt,
    metadata: {
      model: imageModel,
      provider: "gemini",
      savedLocally: true,
      savedToDatabase: !!scenarioId
    }
  });
}));

export interface ScenarioImageExtraContext {
  timeline?: string;
  stakes?: string;
  playerRole?: {
    position?: string;
    department?: string;
    experience?: string;
    responsibility?: string;
  };
  personas?: Array<{
    name?: string;
    gender?: string;
    department?: string;
    position?: string;
    stance?: string;
  }>;
  objectives?: string[];
  skills?: string[];
}

function sanitizePromptText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const clipped = collapsed.length > maxLen ? `${collapsed.slice(0, maxLen).trim()}...` : collapsed;
  return escapeHtml(clipped);
}

function generateImagePrompt(
  title: string,
  description?: string,
  theme?: string,
  industry?: string,
  situation?: string,
  extra?: ScenarioImageExtraContext,
): string {
  const parts: string[] = [];
  const sceneParts: string[] = [];

  const combinedText = [title, description, theme, industry, situation, extra?.stakes]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ');
  const combinedLower = combinedText.toLowerCase();

  // 업종별 기본 배경
  const industryBackground: Record<string, string> = {
    '제조업': 'industrial factory or manufacturing facility',
    'IT': 'modern tech office with computers and glass walls',
    '금융': 'professional banking or financial corporate office',
    '의료': 'modern hospital or clinical consultation room',
    '교육': 'educational institution or seminar room',
    '유통': 'retail store or logistics operations center',
    '건설': 'construction site or architectural engineering office',
    '컨설팅': 'executive consulting boardroom',
    '공공': 'formal public institution conference room',
  };
  const background =
    (industry && industryBackground[industry]) ||
    (industry ? `authentic ${sanitizePromptText(industry, 60)} workplace environment` : 'modern corporate workplace environment');

  // 제목·상황에서 장면 유형 추론
  let sceneType = 'authentic workplace conversation between professionals';
  if (combinedText.includes('파업') || combinedText.includes('노사')) {
    sceneType = 'tense labor negotiation meeting between management and union representatives';
  } else if (combinedText.includes('협상') || combinedText.includes('계약') || combinedLower.includes('negotiat')) {
    sceneType = 'focused business negotiation meeting at a conference table';
  } else if (combinedText.includes('위기') || combinedLower.includes('crisis') || combinedText.includes('긴급') || combinedText.includes('장애')) {
    sceneType = 'urgent crisis response meeting with concerned professionals';
  } else if (combinedText.includes('발표') || combinedText.includes('프레젠테이션') || combinedLower.includes('pitch')) {
    sceneType = 'business presentation in a meeting room';
  } else if (combinedText.includes('면담') || combinedText.includes('상담') || combinedText.includes('코칭') || combinedText.includes('피드백') || combinedText.includes('평가')) {
    sceneType = 'one-on-one professional coaching or performance feedback meeting';
  } else if (combinedText.includes('클레임') || combinedText.includes('항의') || combinedText.includes('불만') || combinedText.includes('고객')) {
    sceneType = 'professional client service or customer resolution meeting';
  } else if (combinedText.includes('영업') || combinedText.includes('세일즈') || combinedLower.includes('sales')) {
    sceneType = 'B2B sales consultation meeting between account manager and client';
  } else if (combinedText.includes('회의') || combinedText.includes('미팅')) {
    sceneType = 'corporate team meeting around a conference table';
  } else if (combinedText.includes('공장') || combinedText.includes('생산') || combinedText.includes('제조')) {
    sceneType = 'factory floor or production line discussion';
  } else if (combinedText.includes('개발') || combinedText.includes('소프트웨어') || combinedText.includes('서비스')) {
    sceneType = 'product and engineering team collaborating at workstations';
  } else if (combinedText.includes('신입') || combinedText.includes('온보딩') || combinedText.includes('팀원')) {
    sceneType = 'workplace mentoring and team collaboration scene';
  }

  sceneParts.push(sceneType);
  sceneParts.push(`in a ${background}`);

  if (combinedLower.includes('긴장') || combinedText.includes('갈등') || combinedText.includes('어려운') || combinedText.includes('압박')) {
    sceneParts.push('with a tense yet professional atmosphere');
  } else if (combinedText.includes('협력') || combinedText.includes('협업')) {
    sceneParts.push('with a collaborative and focused atmosphere');
  }

  parts.push(`Photorealistic documentary-style editorial photograph of ${sceneParts.join(', ')}.`);

  // 실제 시나리오 컨텍스트 반영
  const contextLines: string[] = [];
  const cleanTitle = sanitizePromptText(title, 120);
  if (cleanTitle) contextLines.push(`Scenario topic: ${cleanTitle}`);

  const cleanTheme = sanitizePromptText(theme, 80);
  if (cleanTheme) contextLines.push(`Theme: ${cleanTheme}`);

  const cleanIndustry = sanitizePromptText(industry, 80);
  if (cleanIndustry) contextLines.push(`Industry: ${cleanIndustry}`);

  const cleanDescription = sanitizePromptText(description, 260);
  if (cleanDescription) contextLines.push(`Summary: ${cleanDescription}`);

  const cleanSituation = sanitizePromptText(situation, 320);
  if (cleanSituation && cleanSituation !== cleanDescription) {
    contextLines.push(`Situation: ${cleanSituation}`);
  }

  const cleanStakes = sanitizePromptText(extra?.stakes, 180);
  if (cleanStakes) contextLines.push(`Stakes & emotional tone: ${cleanStakes}`);

  const cleanTimeline = sanitizePromptText(extra?.timeline, 120);
  if (cleanTimeline) contextLines.push(`Timeframe/urgency: ${cleanTimeline}`);

  // 등장인물 구성 (플레이어 역할 + 상대 페르소나)
  const participantDescriptions: string[] = [];
  if (extra?.playerRole) {
    const roleBits = [
      sanitizePromptText(extra.playerRole.department, 40),
      sanitizePromptText(extra.playerRole.position, 40),
    ].filter(Boolean);
    if (roleBits.length > 0) {
      participantDescriptions.push(`protagonist (${roleBits.join(' ')})`);
    }
  }
  if (Array.isArray(extra?.personas) && extra.personas.length > 0) {
    const personaBits = extra.personas.slice(0, 3).map((p) => {
      const genderWord = p.gender === 'female' ? 'female' : p.gender === 'male' ? 'male' : '';
      const role = [sanitizePromptText(p.department, 35), sanitizePromptText(p.position, 35)]
        .filter(Boolean)
        .join(' ');
      const stance = sanitizePromptText(p.stance, 60);
      const base = [genderWord, role || 'colleague'].filter(Boolean).join(' ');
      return stance ? `${base} (${stance})` : base;
    });
    if (personaBits.length > 0) {
      participantDescriptions.push(`counterpart(s): ${personaBits.join(', ')}`);
    }
  }
  if (participantDescriptions.length > 0) {
    contextLines.push(`Participants: ${participantDescriptions.join('; ')}`);
  }

  if (Array.isArray(extra?.objectives) && extra.objectives.length > 0) {
    const objText = extra.objectives
      .slice(0, 2)
      .map((o) => sanitizePromptText(o, 100))
      .filter(Boolean)
      .join('; ');
    if (objText) contextLines.push(`Key focus: ${objText}`);
  }

  if (contextLines.length > 0) {
    parts.push(`Reflect this specific scenario context visually: ${contextLines.join('. ')}.`);
  }

  parts.push(
    'Translate the scenario context into concrete visual details: authentic physical setting, appropriate attire, natural body language, realistic facial expressions, and relevant workplace props.',
  );
  parts.push('Natural lighting, shallow depth of field, cinematic 3:2 composition, sharp focus, high quality photography.');
  parts.push('STRICTLY NO text, NO words, NO letters, NO labels, NO speech bubbles, NO captions, NO graphic overlays, NO watermarks.');

  return parts.join(' ');
}

async function saveImageToLocal(base64ImageUrl: string, scenarioTitle: string): Promise<string> {
  try {
    const matches = base64ImageUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches) {
      throw new Error('유효하지 않은 base64 이미지 형식입니다.');
    }

    const imageData = matches[2];

    const safeTitle = scenarioTitle
      .replace(/[^a-zA-Z0-9가-힣\s]/g, '')
      .replace(/\s+/g, '-')
      .substring(0, 50);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const baseFilename = `${safeTitle}-${timestamp}`;

    const imageDir = path.join(process.cwd(), 'scenarios', 'images');

    if (!fs.existsSync(imageDir)) {
      fs.mkdirSync(imageDir, { recursive: true });
    }

    const buffer = Buffer.from(imageData, 'base64');
    const originalSize = buffer.length;

    const originalFilename = `${baseFilename}.webp`;
    const originalPath = path.join(imageDir, originalFilename);

    await sharp(buffer)
      .resize(IMAGE_CONFIG.scenario.original.width, IMAGE_CONFIG.scenario.original.height, {
        fit: 'cover',
        position: 'center'
      })
      .webp({ quality: IMAGE_CONFIG.scenario.original.quality })
      .toFile(originalPath);

    const thumbnailFilename = `${baseFilename}-thumb.webp`;
    const thumbnailPath = path.join(imageDir, thumbnailFilename);

    await sharp(buffer)
      .resize(IMAGE_CONFIG.scenario.thumbnail.width, IMAGE_CONFIG.scenario.thumbnail.height, {
        fit: 'cover',
        position: 'center'
      })
      .webp({ quality: IMAGE_CONFIG.scenario.thumbnail.quality })
      .toFile(thumbnailPath);

    const originalStats = fs.statSync(originalPath);
    const thumbnailStats = fs.statSync(thumbnailPath);

    console.log(`📁 이미지 최적화 완료:`);
    console.log(`   원본: ${(originalSize / 1024 / 1024).toFixed(2)}MB → ${(originalStats.size / 1024).toFixed(0)}KB (${((1 - originalStats.size / originalSize) * 100).toFixed(0)}% 감소)`);
    console.log(`   썸네일: ${(thumbnailStats.size / 1024).toFixed(0)}KB`);

    const webPath = `/scenarios/images/${originalFilename}`;

    return webPath;

  } catch (error) {
    console.error('이미지 로컬 저장 실패:', error);
    throw error;
  }
}

function getThumbnailPath(imagePath: string): string {
  if (!imagePath) return imagePath;

  if (imagePath.endsWith('.webp') && !imagePath.includes('-thumb')) {
    return imagePath.replace('.webp', '-thumb.webp');
  }

  return imagePath;
}

router.post('/generate-preview', asyncHandler(async (req, res) => {
  const { scenarioTitle } = req.body;

  if (!scenarioTitle) {
    throw createHttpError(400, '시나리오 제목이 필요합니다.');
  }

  const imageModel = await getModelForFeature('image');

  const simplePrompt = `A minimal, professional illustration representing "${escapeHtml(scenarioTitle)}", modern business style, clean composition, corporate colors, vector-like appearance`;

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });
  const result = await ai.models.generateContent({
    model: imageModel,
    contents: [{ role: 'user', parts: [{ text: simplePrompt }] }]
  });

  let imageUrl = null;
  if (result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts) {
    for (const part of result.candidates[0].content.parts) {
      if (part.inlineData && part.inlineData.data && part.inlineData.mimeType) {
        const imageData = part.inlineData;
        imageUrl = `data:${imageData.mimeType};base64,${imageData.data}`;
        break;
      }
    }
  }

  if (!imageUrl) {
    console.error('미리보기 이미지 API 응답:', JSON.stringify(result, null, 2));
    throw new Error('미리보기 이미지가 생성되지 않았습니다. Gemini API가 이미지를 반환하지 않았습니다.');
  }

  const { imagePath: localImagePath } = await mediaStorage.saveScenarioImage(imageUrl, scenarioTitle);

  trackImageUsage({
    model: imageModel,
    provider: 'gemini',
    metadata: { type: 'preview', scenarioTitle }
  });

  const signedImageUrl = await transformToSignedUrl(localImagePath) || localImagePath;

  res.json({
    success: true,
    imageUrl: signedImageUrl,
    storagePath: localImagePath,
    originalImageUrl: imageUrl,
    prompt: simplePrompt,
    isPreview: true,
    metadata: {
      savedLocally: true
    }
  });
}));

router.post('/generate-persona-base', asyncHandler(async (req, res) => {
  const { personaId, mbti, gender, personalityTraits, imageStyle, templateKey, appearanceHint } = req.body;

  if (!personaId || !mbti || !gender) {
    throw createHttpError(400, '페르소나 ID, MBTI, 성별이 필요합니다.');
  }

  const normalizedTemplate = normalizeTemplateKey(templateKey);
  const resolvedAppearanceHint = resolveTemplatePromptHint({
    templateKey: normalizedTemplate,
    personaId,
    gender,
    appearanceHint,
  });

  const imageModel = await getModelForFeature('image');

  const imagePrompt = generatePersonaImagePrompt(
    mbti,
    gender,
    personalityTraits || [],
    imageStyle || '',
    resolvedAppearanceHint
  );

  console.log(`🎨 페르소나 기본 이미지 생성 요청: ${personaId} (${mbti}, ${gender}, template=${normalizedTemplate || 'default'})`);
  console.log(`프롬프트: ${imagePrompt}`);

  let result: any;
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });
    result = await ai.models.generateContent({
      model: imageModel,
      contents: [{ role: 'user', parts: [{ text: imagePrompt }] }]
    });
  } catch (apiError: any) {
    console.error('페르소나 기본 이미지 생성 오류:', apiError);
    if (apiError.message?.includes('quota') || apiError.status === 429) {
      let retryAfter: string | null = null;
      let isFreeTierLimit = false;
      try {
        const parsed = JSON.parse(apiError.message);
        const violations = parsed?.error?.details?.find((d: any) => d['@type']?.includes('QuotaFailure'))?.violations || [];
        isFreeTierLimit = violations.some((v: any) => v.quotaId?.includes('FreeTier'));
        const retryInfo = parsed?.error?.details?.find((d: any) => d['@type']?.includes('RetryInfo'));
        if (retryInfo?.retryDelay) retryAfter = retryInfo.retryDelay;
      } catch {}
      throw Object.assign(createHttpError(429, '요청 한도 초과'), {
        error: '요청 한도 초과',
        details: isFreeTierLimit
          ? 'Gemini 이미지 생성 모델은 유료 API 키가 필요합니다. Google AI Studio에서 결제를 활성화해주세요.'
          : `API 요청 한도를 초과했습니다. ${retryAfter ? retryAfter + ' 후 다시' : '잠시 후'} 시도해주세요.`,
        retryAfter,
        isFreeTierLimit
      });
    }
    throw apiError;
  }

  console.log('📊 Gemini API 응답:', JSON.stringify({
    candidates: result.candidates?.length,
    firstCandidate: result.candidates?.[0]?.content?.parts?.map((p: any) => ({
      hasInlineData: !!p.inlineData,
      hasMimeType: !!p.inlineData?.mimeType,
      hasData: !!p.inlineData?.data,
      dataLength: p.inlineData?.data?.length,
      textLength: p.text?.length
    }))
  }));

  let imageUrl = null;
  if (result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts) {
    for (const part of result.candidates[0].content.parts) {
      const inlineData = part.inlineData;
      if (inlineData && inlineData.data && inlineData.mimeType) {
        imageUrl = `data:${inlineData.mimeType};base64,${inlineData.data}`;
        console.log(`✅ 이미지 데이터 발견: ${inlineData.mimeType}, 크기: ${inlineData.data.length} bytes`);
        break;
      }
    }
  }

  if (!imageUrl) {
    console.error('❌ 이미지 데이터를 찾을 수 없음');
    console.error('🔍 전체 응답:', JSON.stringify(result, null, 2));
    throw new Error('이미지가 생성되지 않았습니다. Gemini API가 이미지를 반환하지 않았습니다.');
  }

  const { imagePath: localImagePath } = await mediaStorage.savePersonaImage(
    imageUrl,
    personaId,
    'neutral',
    gender,
    normalizedTemplate,
  );

  console.log(`✅ 페르소나 기본 이미지 생성 성공: ${localImagePath}`);

  trackImageUsage({
    model: imageModel,
    provider: 'gemini',
    metadata: { type: 'persona-base', personaId, mbti, gender, templateKey: normalizedTemplate || 'default' }
  });

  const signedImageUrl = await transformToSignedUrl(localImagePath) || localImagePath;

  res.json({
    success: true,
    imageUrl: signedImageUrl,
    storagePath: localImagePath,
    templateKey: normalizedTemplate || 'default',
    appearanceHint: resolvedAppearanceHint || undefined,
    originalImageUrl: imageUrl,
    prompt: imagePrompt,
    metadata: {
      model: imageModel,
      provider: "gemini",
      personaId,
      mbti,
      gender,
      savedLocally: true
    }
  });
}));

/**
 * Concise appearance description suitable for use inside a Veo video prompt.
 * Omits photography-specific language ("portrait photograph", "headshot", etc.)
 * and returns only the person/attire/setting details Veo needs to render appearance.
 */
export function generatePersonaAppearanceHint(
  mbti: string,
  gender: string,
  personalityTraits: string[],
): string {
  const genderEn = gender === 'male' ? 'man' : 'woman';

  const mbtiVisualTraits: Record<string, string> = {
    'ENFJ': 'warm smile, friendly eyes, approachable expression',
    'ENFP': 'bright eyes, enthusiastic expression, creative vibe',
    'ENTJ': 'confident gaze, strong presence, professional demeanor',
    'ENTP': 'sharp eyes, curious expression, innovative look',
    'ESFJ': 'gentle smile, caring expression, welcoming presence',
    'ESFP': 'lively expression, energetic vibe, fun personality',
    'ESTJ': 'serious expression, organized demeanor, professional look',
    'ESTP': 'confident smile, active vibe, dynamic presence',
    'INFJ': 'thoughtful eyes, calm expression, deep presence',
    'INFP': 'gentle expression, creative aura, dreamy look',
    'INTJ': 'analytical gaze, focused expression, strategic presence',
    'INTP': 'curious eyes, thoughtful expression, intellectual vibe',
    'ISFJ': 'kind smile, warm presence, reliable demeanor',
    'ISFP': 'soft expression, artistic vibe, gentle presence',
    'ISTJ': 'composed expression, practical demeanor, steady presence',
    'ISTP': 'calm eyes, practical look, independent vibe',
  };

  const visualTrait = mbtiVisualTraits[mbti] || 'neutral expression, professional demeanor';

  let traitDescription = '';
  if (personalityTraits && personalityTraits.length > 0) {
    const traitsEn = personalityTraits.slice(0, 2).map(escapeHtml).join(', ');
    traitDescription = `, showing ${traitsEn}`;
  }

  return (
    `A ${genderEn} with ${visualTrait}${traitDescription}. ` +
    `Business casual attire. Modern office background with natural professional lighting.`
  );
}

function generatePersonaImagePrompt(
  mbti: string,
  gender: string,
  personalityTraits: string[],
  imageStyle: string,
  appearanceHint?: string
): string {
  const genderEn = gender === 'male' ? 'man' : 'woman';

  const mbtiVisualTraits: Record<string, string> = {
    'ENFJ': 'warm smile, friendly eyes, approachable expression',
    'ENFP': 'bright eyes, enthusiastic expression, creative vibe',
    'ENTJ': 'confident gaze, strong presence, professional demeanor',
    'ENTP': 'sharp eyes, curious expression, innovative look',
    'ESFJ': 'gentle smile, caring expression, welcoming presence',
    'ESFP': 'lively expression, energetic vibe, fun personality',
    'ESTJ': 'serious expression, organized demeanor, professional look',
    'ESTP': 'confident smile, active vibe, dynamic presence',
    'INFJ': 'thoughtful eyes, calm expression, deep presence',
    'INFP': 'gentle expression, creative aura, dreamy look',
    'INTJ': 'analytical gaze, focused expression, strategic presence',
    'INTP': 'curious eyes, thoughtful expression, intellectual vibe',
    'ISFJ': 'kind smile, warm presence, reliable demeanor',
    'ISFP': 'soft expression, artistic vibe, gentle presence',
    'ISTJ': 'composed expression, practical demeanor, steady presence',
    'ISTP': 'calm eyes, practical look, independent vibe'
  };

  const visualTrait = mbtiVisualTraits[mbti] || 'neutral expression, professional demeanor';

  let traitDescription = '';
  if (personalityTraits && personalityTraits.length > 0) {
    const traitsEn = personalityTraits.slice(0, 2).map(escapeHtml).join(', ');
    traitDescription = `, showing ${traitsEn}`;
  }

  const styleDesc = escapeHtml(imageStyle || 'professional business portrait photography');
  const appearanceDesc = appearanceHint && appearanceHint.trim()
    ? `${escapeHtml(appearanceHint.trim())}, `
    : '';

  let prompt = `Photorealistic professional portrait photograph of a ${appearanceDesc}${genderEn}, ${visualTrait}${traitDescription}. `;
  prompt += `${styleDesc}. `;
  prompt += `Head and shoulders portrait in modern office or meeting room background, `;
  prompt += `professional corporate environment with neutral office setting, `;
  prompt += `natural professional lighting, high quality photography, `;
  prompt += `business casual attire, looking at camera, `;
  prompt += `neutral expression for base portrait, sharp focus, professional headshot. `;
  prompt += `NO text, NO speech bubbles, NO captions, NO graphic overlays, NO watermarks.`;

  return prompt;
}

async function savePersonaImageToLocal(
  base64ImageUrl: string,
  personaId: string,
  emotion: string,
  gender: 'male' | 'female' = 'male'
): Promise<string> {
  try {
    assertSafePathSegment(personaId, 'persona ID');
    assertSafePathSegment(gender, 'gender');

    const matches = base64ImageUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches) {
      throw new Error('유효하지 않은 base64 이미지 형식입니다.');
    }

    const imageData = matches[2];

    const imageDir = path.join(process.cwd(), 'attached_assets', 'personas', personaId, gender);
    assertSafeJoinedPath(imageDir, path.join(process.cwd(), 'attached_assets', 'personas'), 'persona image directory');

    if (!fs.existsSync(imageDir)) {
      fs.mkdirSync(imageDir, { recursive: true });
    }

    const emotionEnglishMap: Record<string, string> = {
      '중립': 'neutral',
      '기쁨': 'joy',
      '슬픔': 'sad',
      '분노': 'angry',
      '놀람': 'surprise',
      '호기심': 'curious',
      '불안': 'anxious',
      '단호': 'determined',
      '실망': 'disappointed',
      '당혹': 'confused'
    };

    const emotionEn = emotionEnglishMap[emotion] || emotion;
    assertSafePathSegment(emotionEn, 'emotion');

    const buffer = Buffer.from(imageData, 'base64');
    const originalSize = buffer.length;

    const { original: origConfig, thumbnail: thumbConfig } = IMAGE_CONFIG.persona;

    const optimizedFilename = `${emotionEn}.webp`;
    const optimizedPath = path.join(imageDir, optimizedFilename);
    assertSafeJoinedPath(optimizedPath, imageDir, 'optimized persona image path');
    await sharp(buffer)
      .resize(origConfig.width, origConfig.height, { fit: 'cover', position: 'center' })
      .webp({ quality: origConfig.quality })
      .toFile(optimizedPath);

    const thumbnailFilename = `${emotionEn}-thumb.webp`;
    const thumbnailPath = path.join(imageDir, thumbnailFilename);
    assertSafeJoinedPath(thumbnailPath, imageDir, 'thumbnail persona image path');
    await sharp(buffer)
      .resize(thumbConfig.width, thumbConfig.height, { fit: 'cover', position: 'center' })
      .webp({ quality: thumbConfig.quality })
      .toFile(thumbnailPath);

    const optimizedSize = fs.statSync(optimizedPath).size;
    const thumbSize = fs.statSync(thumbnailPath).size;
    const savedBytes = originalSize - optimizedSize;
    const savedPercent = ((savedBytes / originalSize) * 100).toFixed(1);

    console.log(`📁 페르소나 이미지 최적화 저장: ${emotionEn}`);
    console.log(`   원본: ${(originalSize/1024).toFixed(0)}KB → 최적화: ${(optimizedSize/1024).toFixed(0)}KB (${savedPercent}% 감소)`);
    console.log(`   썸네일: ${(thumbSize/1024).toFixed(0)}KB`);

    const webPath = `/personas/${personaId}/${gender}/${optimizedFilename}`;

    return webPath;

  } catch (error) {
    console.error('페르소나 이미지 로컬 저장 실패:', error);
    throw error;
  }
}

router.post('/generate-persona-expressions', asyncHandler(async (req, res) => {
  const { personaId, mbti, gender, personalityTraits, imageStyle, templateKey } = req.body;

  if (!personaId || !mbti || !gender) {
    throw createHttpError(400, '페르소나 ID, MBTI, 성별이 필요합니다.');
  }

  const normalizedTemplate = normalizeTemplateKey(templateKey);
  const imageModel = await getModelForFeature('image');

  assertSafePathSegment(personaId, 'persona ID');
  assertSafePathSegment(gender, 'gender');
  if (normalizedTemplate) {
    assertSafePathSegment(normalizedTemplate, 'template key');
  }

  console.log(`🎨 페르소나 표정 이미지 일괄 생성 시작: ${personaId} (${mbti}, ${gender}, template=${normalizedTemplate || 'default'})`);

  const storageKey = normalizedTemplate
    ? `personas/${personaId}/templates/${normalizedTemplate}/${gender}/neutral.webp`
    : `personas/${personaId}/${gender}/neutral.webp`;
  console.log(`📷 기본 이미지 조회: ${storageKey}`);

  let batchBaseBuffer = await mediaStorage.readImageBuffer(storageKey);

  if (!batchBaseBuffer && normalizedTemplate) {
    throw Object.assign(createHttpError(400, '선택한 템플릿의 기본 이미지가 없습니다.'), {
      error: '기본 이미지가 없습니다.',
      details: `먼저 '${normalizedTemplate}' 템플릿의 ${gender} 기본(중립) 이미지를 생성해주세요.`
    });
  }

  if (!batchBaseBuffer) {
    const baseDir = path.join(process.cwd(), 'attached_assets', 'personas', personaId, gender);
    const fallbackDir = path.join(process.cwd(), 'attached_assets', 'personas', personaId);
    assertSafeJoinedPath(baseDir, path.join(process.cwd(), 'attached_assets', 'personas'), 'persona base directory');
    assertSafeJoinedPath(fallbackDir, path.join(process.cwd(), 'attached_assets', 'personas'), 'persona fallback directory');
    let localPath = '';
    for (const p of [
      path.join(baseDir, 'neutral.webp'),
      path.join(baseDir, 'neutral.png'),
      path.join(fallbackDir, 'neutral.webp'),
      path.join(fallbackDir, 'neutral.png')
    ]) {
      if (fs.existsSync(p)) { localPath = p; break; }
    }

    if (!localPath) {
      throw Object.assign(createHttpError(400, '기본 이미지가 없습니다.'), {
        error: '기본 이미지가 없습니다.',
        details: `먼저 ${gender} 성별의 기본(중립) 이미지를 생성해주세요.`
      });
    }

    batchBaseBuffer = fs.readFileSync(localPath);
    console.log(`📷 로컬 폴백 기본 이미지: ${localPath}`);
  } else {
    console.log(`📷 Object Storage 기본 이미지 로드 성공: ${storageKey}`);
  }

  const baseImageBase64 = batchBaseBuffer.toString('base64');

  const emotions = [
    { korean: '기쁨', english: 'joy', description: 'joyful, happy, smiling broadly' },
    { korean: '슬픔', english: 'sad', description: 'sad, downcast, melancholic' },
    { korean: '분노', english: 'angry', description: 'angry, frustrated, upset' },
    { korean: '놀람', english: 'surprise', description: 'surprised, amazed, astonished' },
    { korean: '호기심', english: 'curious', description: 'curious, interested, intrigued' },
    { korean: '불안', english: 'anxious', description: 'anxious, worried, concerned' },
    { korean: '단호', english: 'determined', description: 'determined, firm, resolute' },
    { korean: '실망', english: 'disappointed', description: 'disappointed, let down, discouraged' },
    { korean: '당혹', english: 'confused', description: 'confused, bewildered, perplexed' }
  ];

  const generatedImages: Array<{
    emotion: string;
    emotionKorean: string;
    imageUrl: string;
    success: boolean;
    error?: string;
  }> = [];

  for (const emotion of emotions) {
    try {
      console.log(`  → ${emotion.korean} (${emotion.english}) 이미지 생성 중...`);

      const imagePrompt = generateExpressionImagePrompt(
        mbti,
        gender,
        personalityTraits || [],
        imageStyle || '',
        emotion.description
      );

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });

      const result = await ai.models.generateContent({
        model: imageModel,
        contents: [{
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'image/png',
                data: baseImageBase64
              }
            },
            { text: imagePrompt }
          ]
        }]
      });

      let imageUrl = null;
      if (result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts) {
        for (const part of result.candidates[0].content.parts) {
          if (part.inlineData) {
            const imageData = part.inlineData;
            imageUrl = `data:${imageData.mimeType};base64,${imageData.data}`;
            break;
          }
        }
      }

      if (imageUrl) {
        const { imagePath: localImagePath } = await mediaStorage.savePersonaImage(
          imageUrl,
          personaId,
          emotion.korean,
          gender,
          normalizedTemplate,
        );

        const signedImageUrl = await transformToSignedUrl(localImagePath) || localImagePath;

        generatedImages.push({
          emotion: emotion.english,
          emotionKorean: emotion.korean,
          imageUrl: signedImageUrl,
          storagePath: localImagePath,
          success: true
        } as any);

        trackImageUsage({
          model: imageModel,
          provider: 'gemini',
          metadata: {
            type: 'persona-expression',
            personaId,
            emotion: emotion.english,
            gender,
            templateKey: normalizedTemplate || 'default',
          }
        });

        console.log(`  ✅ ${emotion.korean} 이미지 생성 완료`);
      } else {
        generatedImages.push({
          emotion: emotion.english,
          emotionKorean: emotion.korean,
          imageUrl: '',
          success: false,
          error: '이미지 데이터를 찾을 수 없음'
        });
        console.log(`  ❌ ${emotion.korean} 이미지 생성 실패`);
      }

      await new Promise(resolve => setTimeout(resolve, 500));

    } catch (emotionError: any) {
      console.error(`  ❌ ${emotion.korean} 이미지 생성 오류:`, emotionError.message);
      generatedImages.push({
        emotion: emotion.english,
        emotionKorean: emotion.korean,
        imageUrl: '',
        success: false,
        error: emotionError.message
      });
    }
  }

  const successCount = generatedImages.filter(img => img.success).length;
  const totalCount = emotions.length;

  console.log(`✅ 페르소나 표정 이미지 일괄 생성 완료: ${successCount}/${totalCount} 성공`);

  res.json({
    success: true,
    totalGenerated: successCount,
    totalRequested: totalCount,
    images: generatedImages,
    metadata: {
      personaId,
      mbti,
      gender,
      model: imageModel,
      provider: "gemini"
    }
  });
}));

router.post('/generate-persona-single-expression', asyncHandler(async (req, res) => {
  const { personaId, mbti, gender, personalityTraits, imageStyle, emotion, templateKey, appearanceHint } = req.body;

  if (!personaId || !mbti || !gender || !emotion) {
    throw createHttpError(400, '페르소나 ID, MBTI, 성별, 표정이 필요합니다.');
  }

  const normalizedTemplate = normalizeTemplateKey(templateKey);
  const resolvedAppearanceHint = resolveTemplatePromptHint({
    templateKey: normalizedTemplate,
    personaId,
    gender,
    appearanceHint,
  });

  const imageModel = await getModelForFeature('image');

  assertSafePathSegment(personaId, 'persona ID');
  assertSafePathSegment(gender, 'gender');
  if (normalizedTemplate) {
    assertSafePathSegment(normalizedTemplate, 'template key');
  }

  console.log(`🎨 페르소나 단일 표정 이미지 생성: ${personaId} - ${emotion} (${gender}, template=${normalizedTemplate || 'default'})`);

  const emotionMap: Record<string, { english: string; description: string }> = {
    '중립': { english: 'neutral', description: 'neutral, calm, composed' },
    '기쁨': { english: 'joy', description: 'joyful, happy, smiling broadly' },
    '슬픔': { english: 'sad', description: 'sad, downcast, melancholic' },
    '분노': { english: 'angry', description: 'angry, frustrated, upset' },
    '놀람': { english: 'surprise', description: 'surprised, amazed, astonished' },
    '호기심': { english: 'curious', description: 'curious, interested, intrigued' },
    '불안': { english: 'anxious', description: 'anxious, worried, concerned' },
    '단호': { english: 'determined', description: 'determined, firm, resolute' },
    '실망': { english: 'disappointed', description: 'disappointed, let down, discouraged' },
    '당혹': { english: 'confused', description: 'confused, bewildered, perplexed' }
  };

  const emotionInfo = emotionMap[emotion];
  if (!emotionInfo) {
    throw Object.assign(createHttpError(400, '지원하지 않는 표정입니다.'), {
      error: '지원하지 않는 표정입니다.',
      validEmotions: Object.keys(emotionMap)
    });
  }

  if (emotion === '중립') {
    const imagePrompt = generatePersonaImagePrompt(
      mbti,
      gender,
      personalityTraits || [],
      imageStyle || '',
      resolvedAppearanceHint
    );

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });
    const result = await ai.models.generateContent({
      model: imageModel,
      contents: [{ role: 'user', parts: [{ text: imagePrompt }] }]
    });

    let imageUrl = null;
    if (result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts) {
      for (const part of result.candidates[0].content.parts) {
        if (part.inlineData && part.inlineData.data && part.inlineData.mimeType) {
          imageUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
          break;
        }
      }
    }

    if (!imageUrl) {
      throw new Error('이미지가 생성되지 않았습니다.');
    }

    const { imagePath: localImagePath } = await mediaStorage.savePersonaImage(
      imageUrl,
      personaId,
      emotion,
      gender,
      normalizedTemplate,
    );

    trackImageUsage({
      model: imageModel,
      provider: 'gemini',
      metadata: { type: 'persona-single-expression', personaId, emotion, gender, templateKey: normalizedTemplate || 'default' }
    });

    const signedImageUrl = await transformToSignedUrl(localImagePath) || localImagePath;

    return res.json({
      success: true,
      emotion,
      emotionEnglish: emotionInfo.english,
      imageUrl: signedImageUrl,
      storagePath: localImagePath,
      templateKey: normalizedTemplate || 'default',
      metadata: { personaId, mbti, gender, model: imageModel }
    });
  }

  const singleStorageKey = normalizedTemplate
    ? `personas/${personaId}/templates/${normalizedTemplate}/${gender}/neutral.webp`
    : `personas/${personaId}/${gender}/neutral.webp`;
  console.log(`📷 단일 표정 생성 - 기본 이미지 조회: ${singleStorageKey}`);

  let baseImageBase64 = '';
  const singleBaseBuffer = await mediaStorage.readImageBuffer(singleStorageKey);

  if (singleBaseBuffer) {
    baseImageBase64 = singleBaseBuffer.toString('base64');
    console.log(`📷 Object Storage 기본 이미지 로드 성공: ${singleStorageKey}`);
  } else if (normalizedTemplate) {
    throw Object.assign(createHttpError(400, '선택한 템플릿의 기본 이미지가 없습니다.'), {
      error: '기본 이미지가 없습니다.',
      details: `먼저 '${normalizedTemplate}' 템플릿의 ${gender} 기본(중립) 이미지를 생성해주세요.`
    });
  } else {
    const baseDir = path.join(process.cwd(), 'attached_assets', 'personas', personaId, gender);
    const fallbackDir = path.join(process.cwd(), 'attached_assets', 'personas', personaId);
    assertSafeJoinedPath(baseDir, path.join(process.cwd(), 'attached_assets', 'personas'), 'persona base directory');
    assertSafeJoinedPath(fallbackDir, path.join(process.cwd(), 'attached_assets', 'personas'), 'persona fallback directory');
    let localPath = '';
    for (const p of [
      path.join(baseDir, 'neutral.webp'),
      path.join(baseDir, 'neutral.png'),
      path.join(fallbackDir, 'neutral.webp'),
      path.join(fallbackDir, 'neutral.png')
    ]) {
      if (fs.existsSync(p)) { localPath = p; break; }
    }

    if (!localPath) {
      throw Object.assign(createHttpError(400, '기본 이미지가 없습니다.'), {
        error: '기본 이미지가 없습니다.',
        details: `먼저 ${gender} 성별의 기본(중립) 이미지를 생성해주세요.`
      });
    }

    baseImageBase64 = fs.readFileSync(localPath).toString('base64');
    console.log(`📷 로컬 폴백 기본 이미지: ${localPath}`);
  }

  const imagePrompt = generateExpressionImagePrompt(
    mbti,
    gender,
    personalityTraits || [],
    imageStyle || '',
    emotionInfo.description
  );

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY });
  const result = await ai.models.generateContent({
    model: imageModel,
    contents: [{
      role: 'user',
      parts: [
        { inlineData: { mimeType: 'image/png', data: baseImageBase64 } },
        { text: imagePrompt }
      ]
    }]
  });

  let imageUrl = null;
  if (result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts) {
    for (const part of result.candidates[0].content.parts) {
      if (part.inlineData && part.inlineData.data && part.inlineData.mimeType) {
        imageUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        break;
      }
    }
  }

  if (!imageUrl) {
    throw new Error('이미지가 생성되지 않았습니다.');
  }

  const { imagePath: localImagePath } = await mediaStorage.savePersonaImage(
    imageUrl,
    personaId,
    emotion,
    gender,
    normalizedTemplate,
  );

  trackImageUsage({
    model: imageModel,
    provider: 'gemini',
    metadata: { type: 'persona-single-expression', personaId, emotion, gender, templateKey: normalizedTemplate || 'default' }
  });

  console.log(`✅ ${emotion} 표정 이미지 Object Storage 저장 완료: ${localImagePath}`);

  const signedImageUrl = await transformToSignedUrl(localImagePath) || localImagePath;

  res.json({
    success: true,
    emotion,
    emotionEnglish: emotionInfo.english,
    imageUrl: signedImageUrl,
    storagePath: localImagePath,
    templateKey: normalizedTemplate || 'default',
    metadata: { personaId, mbti, gender, model: imageModel }
  });
}));

function generateExpressionImagePrompt(
  mbti: string,
  gender: string,
  personalityTraits: string[],
  imageStyle: string,
  emotionDescription: string
): string {
  const genderEn = gender === 'male' ? 'man' : 'woman';

  const mbtiVisualTraits: Record<string, string> = {
    'ENFJ': 'warm appearance, friendly features',
    'ENFP': 'bright features, enthusiastic look',
    'ENTJ': 'confident features, strong presence',
    'ENTP': 'sharp features, innovative look',
    'ESFJ': 'gentle features, caring presence',
    'ESFP': 'lively features, energetic look',
    'ESTJ': 'serious features, professional look',
    'ESTP': 'confident features, dynamic presence',
    'INFJ': 'thoughtful features, calm presence',
    'INFP': 'gentle features, creative look',
    'INTJ': 'analytical features, focused presence',
    'INTP': 'curious features, intellectual look',
    'ISFJ': 'kind features, warm presence',
    'ISFP': 'soft features, artistic look',
    'ISTJ': 'composed features, steady presence',
    'ISTP': 'calm features, practical look'
  };

  const visualTrait = mbtiVisualTraits[mbti] || 'neutral features';
  const styleDesc = imageStyle || 'professional business portrait photography';

  let prompt = `Generate an image of the EXACT SAME person from the reference image. `;
  prompt += `Keep IDENTICAL: face, facial features, hair, skin tone, body type, clothing, and background environment. `;
  prompt += `ONLY CHANGE: facial expression to show ${emotionDescription}. `;
  prompt += `The background must remain the SAME office or meeting room environment as the reference image. `;
  prompt += `Professional business portrait with clear ${emotionDescription} expression. `;
  prompt += `Head and shoulders portrait, same office/meeting room background as reference, `;
  prompt += `natural professional lighting, high quality photography, `;
  prompt += `same business casual attire as reference, looking at camera, sharp focus. `;
  prompt += `NO text, NO speech bubbles, NO captions, NO graphic overlays, NO watermarks.`;

  return prompt;
}

router.post('/optimize-existing-images', asyncHandler(async (req, res) => {
  const imageDir = path.join(process.cwd(), 'scenarios', 'images');

  if (!fs.existsSync(imageDir)) {
    return res.json({
      success: true,
      message: '최적화할 이미지가 없습니다.',
      optimized: 0
    });
  }

  const files = fs.readdirSync(imageDir);
  const pngFiles = files.filter(f => f.endsWith('.png') || f.endsWith('.jpg') || f.endsWith('.jpeg'));

  console.log(`🔧 기존 이미지 최적화 시작: ${pngFiles.length}개 파일`);

  let optimizedCount = 0;
  let totalSavedBytes = 0;
  const results: Array<{ file: string; originalSize: number; newSize: number; thumbnailSize: number }> = [];

  for (const file of pngFiles) {
    try {
      const filePath = path.join(imageDir, file);
      const originalStats = fs.statSync(filePath);
      const originalSize = originalStats.size;

      if (file.includes('-thumb')) continue;

      const buffer = fs.readFileSync(filePath);
      const baseFilename = file.replace(/\.(png|jpg|jpeg)$/i, '');

      const optimizedFilename = `${baseFilename}.webp`;
      const optimizedPath = path.join(imageDir, optimizedFilename);

      await sharp(buffer)
        .resize(IMAGE_CONFIG.scenario.original.width, IMAGE_CONFIG.scenario.original.height, {
          fit: 'cover',
          position: 'center'
        })
        .webp({ quality: IMAGE_CONFIG.scenario.original.quality })
        .toFile(optimizedPath);

      const thumbnailFilename = `${baseFilename}-thumb.webp`;
      const thumbnailPath = path.join(imageDir, thumbnailFilename);

      await sharp(buffer)
        .resize(IMAGE_CONFIG.scenario.thumbnail.width, IMAGE_CONFIG.scenario.thumbnail.height, {
          fit: 'cover',
          position: 'center'
        })
        .webp({ quality: IMAGE_CONFIG.scenario.thumbnail.quality })
        .toFile(thumbnailPath);

      const optimizedStats = fs.statSync(optimizedPath);
      const thumbnailStats = fs.statSync(thumbnailPath);

      const savedBytes = originalSize - optimizedStats.size;
      totalSavedBytes += savedBytes;

      results.push({
        file,
        originalSize,
        newSize: optimizedStats.size,
        thumbnailSize: thumbnailStats.size
      });

      console.log(`   ✅ ${file}: ${(originalSize / 1024).toFixed(0)}KB → ${(optimizedStats.size / 1024).toFixed(0)}KB + ${(thumbnailStats.size / 1024).toFixed(0)}KB thumb`);
      optimizedCount++;

    } catch (fileError) {
      console.error(`   ❌ ${file} 최적화 실패:`, fileError);
    }
  }

  console.log(`🎉 기존 이미지 최적화 완료: ${optimizedCount}개 파일, ${(totalSavedBytes / 1024 / 1024).toFixed(2)}MB 절약`);

  res.json({
    success: true,
    optimized: optimizedCount,
    totalFiles: pngFiles.length,
    totalSavedMB: (totalSavedBytes / 1024 / 1024).toFixed(2),
    results
  });
}));

const bulkPersonaImageJobManager = new BulkPersonaImageJobManager(
  createDefaultBulkDeps({
    buildBasePrompt: generatePersonaImagePrompt,
    buildExpressionPrompt: generateExpressionImagePrompt,
  }),
);

router.post(
  '/bulk-persona-templates/plan',
  isAuthenticated,
  isOperatorOrAdmin,
  asyncHandler(async (req, res) => {
    const parsed = bulkPersonaTemplatePlanRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createHttpError(400, parsed.error.issues[0]?.message || '유효하지 않은 요청입니다.');
    }

    const plan = await bulkPersonaImageJobManager.buildPlan({
      templateKey: parsed.data.templateKey,
      gender: parsed.data.gender,
      targets: parsed.data.targets,
      regenerateAll: parsed.data.regenerateAll,
    });

    res.json({
      success: true,
      plan,
      activeJobId: bulkPersonaImageJobManager.getRunningJob()?.id ?? null,
    });
  }),
);

router.post(
  '/bulk-persona-templates/start',
  isAuthenticated,
  isOperatorOrAdmin,
  asyncHandler(async (req: any, res) => {
    const parsed = bulkPersonaTemplateStartRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw createHttpError(400, parsed.error.issues[0]?.message || '유료 AI 이미지 생성 전 확인이 필요합니다.');
    }

    const result = await bulkPersonaImageJobManager.startJob({
      templateKey: parsed.data.templateKey,
      gender: parsed.data.gender,
      targets: parsed.data.targets,
      regenerateAll: parsed.data.regenerateAll,
      userId: req.user?.id,
    });

    if (result.alreadyRunningJobId) {
      return res.status(409).json({
        success: false,
        error: '이미 진행 중인 일괄 생성 작업이 있습니다.',
        activeJobId: result.alreadyRunningJobId,
      });
    }

    if (!result.job) {
      return res.json({
        success: true,
        nothingToGenerate: true,
        plan: result.plan,
      });
    }

    res.status(202).json({
      success: true,
      jobId: result.job.id,
      job: result.job,
    });
  }),
);

router.get(
  '/bulk-persona-templates/active',
  isAuthenticated,
  isOperatorOrAdmin,
  asyncHandler(async (_req, res) => {
    const job = bulkPersonaImageJobManager.getLatestJob();
    res.json({ success: true, job });
  }),
);

router.get(
  '/bulk-persona-templates/:jobId',
  isAuthenticated,
  isOperatorOrAdmin,
  asyncHandler(async (req, res) => {
    const job = bulkPersonaImageJobManager.getJob(req.params.jobId);
    if (!job) {
      throw createHttpError(404, '일괄 생성 작업을 찾을 수 없습니다.');
    }
    res.json({ success: true, job });
  }),
);

router.post(
  '/bulk-persona-templates/:jobId/cancel',
  isAuthenticated,
  isOperatorOrAdmin,
  asyncHandler(async (req, res) => {
    const job = bulkPersonaImageJobManager.cancelJob(req.params.jobId);
    if (!job) {
      throw createHttpError(404, '일괄 생성 작업을 찾을 수 없습니다.');
    }
    res.json({ success: true, job });
  }),
);

export {
  saveImageToLocal,
  savePersonaImageToLocal,
  getThumbnailPath,
  generateImagePrompt,
  generatePersonaImagePrompt,
  generateExpressionImagePrompt,
  bulkPersonaImageJobManager,
};
export default router;
