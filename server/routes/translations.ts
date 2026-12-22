import { learnerTranslation } from '../services/learnerProjection';
import { Router } from "express";
import { storage } from "../storage";
import { isOperatorOrAdmin } from "../middleware/authMiddleware";
import { fileManager } from "../services/fileManager";
import { asyncHandler, createHttpError } from "./routerHelpers";
import { getAIServiceForFeature } from "../services/aiServiceFactory";

/**
 * 번역 오류를 분류하여 치명적 오류(크레딧 소진, 인증 실패) 여부를 판별합니다.
 * 치명적 오류는 루프를 즉시 중단해야 하는 오류입니다.
 */
function classifyTranslationError(error: unknown): { isFatal: boolean; userMessage: string } {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('insufficient_quota') ||
    msg.includes('credit')
  ) {
    return { isFatal: true, userMessage: 'AI API 할당량이 소진되었습니다. 잠시 후 다시 시도하거나 API 크레딧을 충전하세요.' };
  }
  if (
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('unauthenticated') ||
    msg.includes('invalid api key') ||
    msg.includes('api_key') ||
    msg.includes('authentication') ||
    msg.includes('permission denied')
  ) {
    return { isFatal: true, userMessage: 'AI API 인증에 실패했습니다. 시스템 어드민에서 API 키 설정을 확인하세요.' };
  }
  return { isFatal: false, userMessage: (error instanceof Error ? error.message : String(error)) };
}

import { detectContentLocale } from "@shared/contentLocale";
import { checkOperatorCategoryAccess } from "./categoryAccess";
export default function createTranslationsRouter(isAuthenticated: any) {
  const router = Router();

  router.get("/api/languages", asyncHandler(async (req, res) => {
    const languages = await storage.getActiveSupportedLanguages();
    res.json(languages);
  }));

  router.get("/api/admin/languages", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const languages = await storage.getSupportedLanguages();
    res.json(languages);
  }));

  router.post("/api/admin/languages", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { code, name, nativeName, displayOrder } = req.body;
    if (!code || !name || !nativeName) {
      throw createHttpError(400, "언어 코드, 이름, 네이티브 이름은 필수입니다");
    }

    const language = await storage.createSupportedLanguage({
      code,
      name,
      nativeName,
      isActive: true,
      isDefault: false,
      displayOrder: displayOrder || 99,
    });
    res.json(language);
  }));

  router.put("/api/admin/languages/:code", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { code } = req.params;
    const updates = req.body;
    const language = await storage.updateSupportedLanguage(code, updates);
    res.json(language);
  }));

  router.delete("/api/admin/languages/:code", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { code } = req.params;

    if (code === 'ko') {
      throw createHttpError(400, "기본 언어(한국어)는 삭제할 수 없습니다");
    }

    await storage.deleteSupportedLanguage(code);
    res.json({ success: true });
  }));

  router.get("/api/scenarios/:scenarioId/translations/:locale", asyncHandler(async (req, res) => {
    const { scenarioId, locale } = req.params;
    const scenario = await storage.getScenario(scenarioId);
    if (!scenario?.isPublic || scenario.isDeleted) throw createHttpError(404, "Scenario not found");
    const translation = await storage.getScenarioTranslation(scenarioId, locale);

    if (!translation) {
      throw createHttpError(404, "번역을 찾을 수 없습니다");
    }

    res.json(learnerTranslation(translation));
  }));

  router.get("/api/scenarios/:scenarioId/translations", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { scenarioId } = req.params;
    const translations = await storage.getScenarioTranslations(scenarioId);
    res.json(translations);
  }));

  router.put("/api/admin/scenarios/:scenarioId/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { scenarioId, locale } = req.params;
    const {
      title,
      description,
      situation,
      timeline,
      stakes,
      playerRole,
      objectives,
      skills,
      successCriteriaOptimal,
      successCriteriaGood,
      successCriteriaAcceptable,
      successCriteriaFailure,
      personaContexts,
      isMachineTranslated
    } = req.body;

    if (!title) {
      throw createHttpError(400, "제목은 필수입니다");
    }

    const translation = await storage.upsertScenarioTranslation({
      scenarioId,
      locale,
      title,
      description,
      situation,
      timeline,
      stakes,
      playerRole,
      objectives: objectives || null,
      skills: skills || null,
      successCriteriaOptimal,
      successCriteriaGood,
      successCriteriaAcceptable,
      successCriteriaFailure,
      personaContexts: personaContexts || null,
      isMachineTranslated: isMachineTranslated || false,
      isReviewed: false,
    });

    res.json(translation);
  }));

  router.post("/api/admin/scenarios/:scenarioId/translations/:locale/review", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { scenarioId, locale } = req.params;
    const userId = req.user?.id;

    if (!userId) {
      throw createHttpError(401, "인증이 필요합니다");
    }

    const translation = await storage.markScenarioTranslationReviewed(scenarioId, locale, userId);
    res.json(translation);
  }));

  router.delete("/api/admin/scenarios/:scenarioId/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { scenarioId, locale } = req.params;

    if (locale === 'ko') {
      throw createHttpError(400, "기본 언어 번역은 삭제할 수 없습니다");
    }

    await storage.deleteScenarioTranslation(scenarioId, locale);
    res.json({ success: true });
  }));

  router.post("/api/admin/scenarios/:scenarioId/generate-translation", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { scenarioId } = req.params;
    const { targetLocale, sourceLocale = 'ko' } = req.body;

    if (!targetLocale) {
      throw createHttpError(400, "대상 언어가 필요합니다");
    }

    if (sourceLocale === targetLocale) {
      throw createHttpError(400, "원문 언어와 대상 언어가 동일합니다");
    }

    const allScenarios = await fileManager.getAllScenarios();
    const scenario = allScenarios.find(s => s.id === scenarioId);
    if (!scenario) {
      throw createHttpError(404, "시나리오를 찾을 수 없습니다");
    }

    const languages = await storage.getActiveSupportedLanguages();
    const targetLang = languages.find(l => l.code === targetLocale);
    const sourceLang = languages.find(l => l.code === sourceLocale);
    if (!targetLang) {
      throw createHttpError(400, "지원하지 않는 대상 언어입니다");
    }
    if (!sourceLang) {
      throw createHttpError(400, "지원하지 않는 원문 언어입니다");
    }

    const languageNames: Record<string, string> = {
      'ko': 'Korean (한국어)',
      'en': 'English',
      'ja': 'Japanese (日本語)',
      'zh': 'Chinese Simplified (简体中文)',
    };

    let sourceData: any = {
      title: scenario.title,
      description: scenario.description,
      situation: (scenario as any).context?.situation || '',
      timeline: (scenario as any).context?.timeline || '',
      stakes: (scenario as any).context?.stakes || '',
      playerRole: '',
      objectives: (scenario as any).objectives || [],
      skills: (scenario as any).skills || [],
      successCriteriaOptimal: (scenario as any).successCriteria?.optimal || '',
      successCriteriaGood: (scenario as any).successCriteria?.good || '',
      successCriteriaAcceptable: (scenario as any).successCriteria?.acceptable || '',
      successCriteriaFailure: (scenario as any).successCriteria?.failure || '',
    };

    const playerRoleObj = (scenario as any).context?.playerRole;
    sourceData.playerRole = typeof playerRoleObj === 'object'
      ? [playerRoleObj?.position, playerRoleObj?.department, playerRoleObj?.experience, playerRoleObj?.responsibility].filter(Boolean).join(' / ')
      : (playerRoleObj || '');

    const scenarioPersonas = (scenario as any).personas || [];
    const personaContextsSource = scenarioPersonas.map((p: any) => ({
      personaId: p.id || p.personaRef || '',
      personaName: p.name || p.id || '',
      position: p.position || '',
      department: p.department || '',
      role: p.role || '',
      experience: p.experience || '',
      stance: p.stance || '',
      goal: p.goal || '',
      tradeoff: p.tradeoff || '',
    })).filter((p: any) => p.personaId);
    sourceData.personaContexts = personaContextsSource;

    if (sourceLocale !== 'ko') {
      const sourceTranslation = await storage.getScenarioTranslation(scenarioId, sourceLocale);
      if (!sourceTranslation) {
        throw createHttpError(400, `원문 언어(${sourceLocale})의 번역이 존재하지 않습니다`);
      }
      sourceData = {
        title: sourceTranslation.title,
        description: sourceTranslation.description || '',
        situation: sourceTranslation.situation || '',
        timeline: sourceTranslation.timeline || '',
        stakes: sourceTranslation.stakes || '',
        playerRole: sourceTranslation.playerRole || '',
        objectives: sourceTranslation.objectives || [],
        skills: (sourceTranslation as any).skills || (scenario as any).skills || [],
        successCriteriaOptimal: sourceTranslation.successCriteriaOptimal || '',
        successCriteriaGood: sourceTranslation.successCriteriaGood || '',
        successCriteriaAcceptable: sourceTranslation.successCriteriaAcceptable || '',
        successCriteriaFailure: sourceTranslation.successCriteriaFailure || '',
        personaContexts: (sourceTranslation as any).personaContexts || personaContextsSource,
      };
    }

    const personaContextsPrompt = sourceData.personaContexts?.length > 0
      ? `\nPersona Contexts (translate position, department, role, experience, stance, goal, tradeoff for each persona):\n${JSON.stringify(sourceData.personaContexts, null, 2)}`
      : '';

    const personaContextsJsonFormat = sourceData.personaContexts?.length > 0
      ? `,
    "personaContexts": [
      {
        "personaId": "keep the original personaId unchanged",
        "position": "translated position",
        "department": "translated department",
        "role": "translated role",
        "experience": "translated experience",
        "stance": "translated stance",
        "goal": "translated goal",
        "tradeoff": "translated tradeoff"
      }
    ]`
      : '';

    const prompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} roleplay scenario into ${languageNames[targetLocale] || targetLocale}. 
Maintain the professional tone and context. Provide translations in JSON format.

Source scenario:
Title: ${sourceData.title}
Description: ${sourceData.description}
Situation: ${sourceData.situation}
Timeline: ${sourceData.timeline}
Stakes: ${sourceData.stakes}
Player Role: ${sourceData.playerRole}
Objectives: ${JSON.stringify(sourceData.objectives)}
Skills (Key Competencies): ${JSON.stringify(sourceData.skills)}
Success Criteria (Optimal): ${sourceData.successCriteriaOptimal}
Success Criteria (Good): ${sourceData.successCriteriaGood}
Success Criteria (Acceptable): ${sourceData.successCriteriaAcceptable}
Success Criteria (Failure): ${sourceData.successCriteriaFailure}${personaContextsPrompt}

Return ONLY valid JSON in this exact format:
{
  "title": "translated title",
  "description": "translated description",
  "situation": "translated situation",
  "timeline": "translated timeline",
  "stakes": "translated stakes",
  "playerRole": "translated player role",
  "objectives": ["translated objective 1", "translated objective 2"],
  "skills": ["translated skill 1", "translated skill 2"],
  "successCriteriaOptimal": "translated optimal criteria",
  "successCriteriaGood": "translated good criteria",
  "successCriteriaAcceptable": "translated acceptable criteria",
  "successCriteriaFailure": "translated failure criteria"${personaContextsJsonFormat}
}`;

    const aiService = await getAIServiceForFeature('translation');
    const rawResponse = await aiService.generateText(prompt);

    let translation;
    try {
      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        translation = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error("JSON not found in response");
      }
    } catch (parseError) {
      console.error("Failed to parse AI translation response:", parseError);
      throw createHttpError(500, "AI 응답 파싱 실패");
    }

    res.json({ success: true, translation });
  }));

  router.post("/api/admin/scenarios/:scenarioId/auto-translate", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { scenarioId } = req.params;
    const { sourceLocale = 'ko' } = req.body;

    const allScenarios = await fileManager.getAllScenarios();
    const scenario = allScenarios.find(s => s.id === scenarioId);
    if (!scenario) {
      throw createHttpError(404, "시나리오를 찾을 수 없습니다");
    }

    const languages = await storage.getActiveSupportedLanguages();
    const targetLocales = languages.filter(l => l.code !== sourceLocale).map(l => l.code);

    if (targetLocales.length === 0) {
      throw createHttpError(400, "번역 가능한 대상 언어가 없습니다. 시스템 언어 설정을 확인하세요.");
    }

    const languageNames: Record<string, string> = {
      'ko': 'Korean (한국어)',
      'en': 'English',
      'ja': 'Japanese (日本語)',
      'zh': 'Chinese Simplified (简体中文)',
    };

    let translatedCount = 0;
    const failedLocales: { locale: string; reason: string }[] = [];
    let fatalError: string | undefined;

    const playerRoleObj = (scenario as any).context?.playerRole;
    const playerRoleStr = typeof playerRoleObj === 'object'
      ? [playerRoleObj?.position, playerRoleObj?.department, playerRoleObj?.experience, playerRoleObj?.responsibility].filter(Boolean).join(' / ')
      : (playerRoleObj || '');

    const scenarioPersonas = (scenario as any).personas || [];
    const personaContexts = scenarioPersonas.map((p: any) => ({
      personaId: p.id || p.personaRef || '',
      position: p.position || '',
      department: p.department || '',
      role: p.role || '',
      experience: p.experience || '',
      stance: p.stance || '',
      goal: p.goal || '',
      tradeoff: p.tradeoff || '',
    })).filter((p: any) => p.personaId);

    await storage.upsertScenarioTranslation({
      scenarioId,
      locale: sourceLocale,
      sourceLocale,
      isOriginal: true,
      title: scenario.title,
      description: scenario.description,
      situation: (scenario as any).context?.situation || '',
      timeline: (scenario as any).context?.timeline || '',
      stakes: (scenario as any).context?.stakes || '',
      playerRole: playerRoleStr,
      objectives: (scenario as any).objectives || [],
      successCriteriaOptimal: (scenario as any).successCriteria?.optimal || '',
      successCriteriaGood: (scenario as any).successCriteria?.good || '',
      successCriteriaAcceptable: (scenario as any).successCriteria?.acceptable || '',
      successCriteriaFailure: (scenario as any).successCriteria?.failure || '',
      personaContexts,
      isMachineTranslated: false,
      isReviewed: true,
    });

    let aiService;
    try {
      aiService = await getAIServiceForFeature('translation');
    } catch (e) {
      const classified = classifyTranslationError(e);
      return res.json({ success: true, translatedCount: 0, targetLocales, failedLocales: [], fatalError: classified.userMessage });
    }

    for (const targetLocale of targetLocales) {
      if (fatalError) break;

      const personaContextsPrompt = personaContexts.length > 0
        ? `\nPersona Contexts (translate position, department, role, experience, stance, goal, tradeoff for each persona):\n${JSON.stringify(personaContexts, null, 2)}`
        : '';

      const personaContextsJsonFormat = personaContexts.length > 0
        ? `,
    "personaContexts": [
      {
        "personaId": "keep the original personaId unchanged",
        "position": "translated position",
        "department": "translated department",
        "role": "translated role",
        "experience": "translated experience",
        "stance": "translated stance",
        "goal": "translated goal",
        "tradeoff": "translated tradeoff"
      }
    ]`
        : '';

      const prompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} roleplay scenario into ${languageNames[targetLocale] || targetLocale}. 
Maintain the professional tone and context. Provide translations in JSON format.

Source scenario:
Title: ${scenario.title}
Description: ${scenario.description}
Situation: ${(scenario as any).context?.situation || ''}
Timeline: ${(scenario as any).context?.timeline || ''}
Stakes: ${(scenario as any).context?.stakes || ''}
Player Role: ${playerRoleStr}
Objectives: ${JSON.stringify((scenario as any).objectives || [])}
Skills: ${JSON.stringify((scenario as any).skills || [])}
Success Criteria - Optimal: ${(scenario as any).successCriteria?.optimal || ''}
Success Criteria - Good: ${(scenario as any).successCriteria?.good || ''}
Success Criteria - Acceptable: ${(scenario as any).successCriteria?.acceptable || ''}
Success Criteria - Failure: ${(scenario as any).successCriteria?.failure || ''}${personaContextsPrompt}

Return ONLY valid JSON:
{
  "title": "translated title",
  "description": "translated description",
  "situation": "translated situation",
  "timeline": "translated timeline",
  "stakes": "translated stakes",
  "playerRole": "translated player role",
  "objectives": ["translated objective 1", "translated objective 2"],
  "skills": ["translated skill 1", "translated skill 2"],
  "successCriteriaOptimal": "translated optimal criteria",
  "successCriteriaGood": "translated good criteria",
  "successCriteriaAcceptable": "translated acceptable criteria",
  "successCriteriaFailure": "translated failure criteria"${personaContextsJsonFormat}
}`;

      try {
        const rawResponse = await aiService.generateText(prompt);

        const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const translation = JSON.parse(jsonMatch[0]);
          await storage.upsertScenarioTranslation({
            scenarioId,
            locale: targetLocale,
            sourceLocale,
            isOriginal: false,
            title: translation.title,
            description: translation.description,
            situation: translation.situation,
            timeline: translation.timeline,
            stakes: translation.stakes,
            playerRole: translation.playerRole,
            objectives: translation.objectives || [],
            skills: Array.isArray(translation.skills) ? translation.skills : undefined,
            successCriteriaOptimal: translation.successCriteriaOptimal,
            successCriteriaGood: translation.successCriteriaGood,
            successCriteriaAcceptable: translation.successCriteriaAcceptable,
            successCriteriaFailure: translation.successCriteriaFailure,
            personaContexts: translation.personaContexts || personaContexts,
            isMachineTranslated: true,
            isReviewed: false,
          });
          translatedCount++;
        }
      } catch (e) {
        console.error(`Failed to translate scenario ${scenarioId} to ${targetLocale}:`, e);
        const classified = classifyTranslationError(e);
        if (classified.isFatal) {
          fatalError = classified.userMessage;
          failedLocales.push({ locale: targetLocale, reason: classified.userMessage });
        } else {
          failedLocales.push({ locale: targetLocale, reason: classified.userMessage });
        }
      }
    }

    res.json({
      success: true,
      message: `${translatedCount}개 언어로 번역 완료`,
      translatedCount,
      targetLocales,
      failedLocales,
      ...(fatalError ? { fatalError } : {}),
    });
  }));

  router.get("/api/personas/:personaId/translations/:locale", asyncHandler(async (req, res) => {
    const { personaId, locale } = req.params;
    const translation = await storage.getPersonaTranslation(personaId, locale);

    if (!translation) {
      throw createHttpError(404, "번역을 찾을 수 없습니다");
    }

    res.json(translation);
  }));

  router.get("/api/personas/:personaId/translations", asyncHandler(async (req, res) => {
    const { personaId } = req.params;
    const translations = await storage.getPersonaTranslations(personaId);
    res.json(translations);
  }));

  router.put("/api/admin/personas/:personaId/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { personaId, locale } = req.params;
    const {
      name,
      personalityTraits,
      communicationStyle,
      motivation,
      fears,
      personalityDescription,
      education,
      previousExperience,
      majorProjects,
      expertise,
      background,
      isMachineTranslated
    } = req.body;

    if (!name) {
      throw createHttpError(400, "이름은 필수입니다");
    }

    const translation = await storage.upsertPersonaTranslation({
      personaId,
      locale,
      name,
      personalityTraits: Array.isArray(personalityTraits) ? personalityTraits : undefined,
      communicationStyle: communicationStyle || undefined,
      motivation: motivation || undefined,
      fears: Array.isArray(fears) ? fears : undefined,
      personalityDescription: personalityDescription || undefined,
      education: education || undefined,
      previousExperience: previousExperience || undefined,
      majorProjects: Array.isArray(majorProjects) ? majorProjects : undefined,
      expertise: Array.isArray(expertise) ? expertise : undefined,
      background: background || undefined,
      isMachineTranslated: isMachineTranslated || false,
      isReviewed: false,
    });

    res.json(translation);
  }));

  router.post("/api/admin/personas/:personaId/translations/:locale/review", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { personaId, locale } = req.params;
    const userId = req.user?.id;

    if (!userId) {
      throw createHttpError(401, "인증이 필요합니다");
    }

    const translation = await storage.markPersonaTranslationReviewed(personaId, locale, userId);
    res.json(translation);
  }));

  router.delete("/api/admin/personas/:personaId/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { personaId, locale } = req.params;

    if (locale === 'ko') {
      throw createHttpError(400, "기본 언어 번역은 삭제할 수 없습니다");
    }

    await storage.deletePersonaTranslation(personaId, locale);
    res.json({ success: true });
  }));

  router.post("/api/admin/personas/:personaId/generate-translation", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const { personaId } = req.params;
    const { targetLocale, sourceLocale = 'ko' } = req.body;

    if (!targetLocale) {
      throw createHttpError(400, "대상 언어가 필요합니다");
    }

    const personas = await storage.getAllMbtiPersonas();
    const persona = personas.find((p: any) => p.id === personaId);
    if (!persona) {
      throw createHttpError(404, "페르소나를 찾을 수 없습니다");
    }

    const languageNames: Record<string, string> = {
      'ko': 'Korean (한국어)',
      'en': 'English',
      'ja': 'Japanese (日本語)',
      'zh': 'Chinese Simplified (简体中文)',
    };

    const p = persona as any;
    let srcName: string = p.mbti || p.id;
    let srcTraits: string[] = p.personalityTraits || [];
    let srcCommunication: string = p.communicationStyle || '';
    let srcMotivation: string = p.motivation || '';
    let srcFears: string[] = p.fears || [];
    let srcEducation: string = p.background?.social?.preference || '';
    let srcExperience: string = p.background?.social?.behavior || '';
    let srcProjects: string[] = p.background?.hobbies || [];
    let srcExpertise: string[] = p.background?.personal_values || [];

    if (sourceLocale !== 'ko') {
      const sourceTranslation = await storage.getPersonaTranslation(personaId, sourceLocale);
      if (sourceTranslation) {
        srcName = sourceTranslation.name;
        srcTraits = (sourceTranslation as any).personalityTraits || [];
        srcCommunication = (sourceTranslation as any).communicationStyle || '';
        srcMotivation = (sourceTranslation as any).motivation || '';
        srcFears = (sourceTranslation as any).fears || [];
        srcEducation = (sourceTranslation as any).education || '';
        srcExperience = (sourceTranslation as any).previousExperience || '';
        srcProjects = (sourceTranslation as any).majorProjects || [];
        srcExpertise = (sourceTranslation as any).expertise || [];
      }
    }

    const sourceBlock = [
      `Name: ${srcName}`,
      srcTraits.length ? `Personality Traits (array): ${JSON.stringify(srcTraits)}` : '',
      srcCommunication ? `Communication Style: ${srcCommunication}` : '',
      srcMotivation ? `Motivation: ${srcMotivation}` : '',
      srcFears.length ? `Fears (array): ${JSON.stringify(srcFears)}` : '',
      srcTraits.length
        ? `Personality Description (write 2-3 sentences summarizing the persona's character in target language based on the traits above): ${srcTraits.join(', ')}`
        : '',
      srcEducation ? `Education: ${srcEducation}` : '',
      srcExperience ? `Previous Experience: ${srcExperience}` : '',
      srcProjects.length ? `Major Projects (array): ${JSON.stringify(srcProjects)}` : '',
      srcExpertise.length ? `Expertise (array): ${JSON.stringify(srcExpertise)}` : '',
    ].filter(Boolean).join('\n');

    const exampleJson = JSON.stringify({
      name: "translated MBTI type name",
      personalityTraits: ["trait 1", "trait 2"],
      communicationStyle: "communication style description",
      motivation: "motivation description",
      fears: ["fear 1", "fear 2"],
      personalityDescription: "2-3 sentence personality overview",
      education: "education background",
      previousExperience: "previous experience",
      majorProjects: ["project 1", "project 2"],
      expertise: ["expertise 1", "expertise 2"],
    }, null, 2);

    const prompt = `You are a professional translator. Translate the following ${languageNames[sourceLocale] || sourceLocale} MBTI persona into ${languageNames[targetLocale] || targetLocale}.

Rules:
- Return ONLY valid JSON, no other text
- Translate every field that has source content; keep arrays as arrays
- For "personalityDescription": always write 2-3 sentences synthesizing the personality traits into a coherent character description in the target language
- Omit a field only if its source line is absent

Source:
${sourceBlock}

Return JSON matching this structure (include all fields that have source content):
${exampleJson}`;

    const aiService = await getAIServiceForFeature('translation');
    const rawResponse = await aiService.generateText(prompt);
    const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);

    if (jsonMatch) {
      const translation = JSON.parse(jsonMatch[0]);
      res.json({ success: true, translation });
    } else {
      throw new Error("Invalid AI response format");
    }
  }));

  router.get("/api/categories/:categoryId/translations/:locale", asyncHandler(async (req, res) => {
    const { categoryId, locale } = req.params;
    const translation = await storage.getCategoryTranslation(categoryId, locale);

    if (!translation) {
      throw createHttpError(404, "번역을 찾을 수 없습니다");
    }

    res.json(translation);
  }));

  router.get("/api/categories/:categoryId/translations", asyncHandler(async (req, res) => {
    const { categoryId } = req.params;
    const translations = await storage.getCategoryTranslations(categoryId);
    res.json(translations);
  }));

  const assertCategoryEditor = async (user: any, categoryId: string) => {
    const access = await checkOperatorCategoryAccess(user, categoryId);
    if (!access.hasAccess) throw createHttpError(403, access.error || "Access denied");
  };

  router.put("/api/admin/categories/:categoryId/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { categoryId, locale } = req.params;
    const {
      name,
      description,
      isMachineTranslated
    } = req.body;

    await assertCategoryEditor(req.user, categoryId);
    if (!name?.trim()) {
      throw createHttpError(400, "Translated name is required");
    }
    const category = await storage.getCategory(categoryId);
    if (!category) throw createHttpError(404, "Category not found");

    const translation = await storage.upsertCategoryTranslation({
      categoryId,
      locale,
      sourceLocale: detectContentLocale(category.name, category.description),
      name: name.trim(),
      description: description?.trim() || null,
      isMachineTranslated: isMachineTranslated || false,
      isReviewed: false,
    });

    res.json(translation);
  }));

  // The original lives on the category itself, so any translation (including "ko") can be removed.
  router.delete("/api/admin/categories/:categoryId/translations/:locale", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { categoryId, locale } = req.params;

    await assertCategoryEditor(req.user, categoryId);
    await storage.deleteCategoryTranslation(categoryId, locale);
    res.json({ success: true });
  }));

  router.post("/api/admin/generate-all-translations", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req: any, res) => {
    const { targetLocale, contentType, sourceLocale = 'ko' } = req.body;

    if (!targetLocale || !contentType) {
      throw createHttpError(400, "대상 언어와 콘텐츠 타입이 필요합니다");
    }

    if (sourceLocale === targetLocale) {
      throw createHttpError(400, "원문 언어와 대상 언어가 동일합니다");
    }

    const languages = await storage.getActiveSupportedLanguages();
    const targetLang = languages.find(l => l.code === targetLocale);
    const sourceLang = languages.find(l => l.code === sourceLocale);
    if (!targetLang) {
      throw createHttpError(400, "지원하지 않는 대상 언어입니다");
    }
    if (!sourceLang) {
      throw createHttpError(400, "지원하지 않는 원문 언어입니다");
    }

    const languageNames: Record<string, string> = {
      'ko': 'Korean (한국어)',
      'en': 'English',
      'ja': 'Japanese (日本語)',
      'zh': 'Chinese Simplified (简体中文)',
    };

    let count = 0;
    let fatalError: string | undefined;
    let aiService;
    try {
      aiService = await getAIServiceForFeature('translation');
    } catch (e) {
      const classified = classifyTranslationError(e);
      return res.json({ success: true, count: 0, fatalError: classified.userMessage });
    }

    if (contentType === 'scenarios') {
      const scenarios = await storage.getAllScenarios();
      for (const scenario of scenarios) {
        if (fatalError) break;
        const existing = await storage.getScenarioTranslation(String(scenario.id), targetLocale);
        if (!existing) {
          let sourceTitle = scenario.title;
          let sourceDesc = scenario.description;

          if (sourceLocale !== 'ko') {
            const sourceTranslation = await storage.getScenarioTranslation(String(scenario.id), sourceLocale);
            if (!sourceTranslation) continue;
            sourceTitle = sourceTranslation.title;
            sourceDesc = sourceTranslation.description || '';
          }

          const prompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} roleplay scenario into ${languageNames[targetLocale] || targetLocale}. 
Maintain the professional tone and context. Return ONLY valid JSON.

Source scenario:
Title: ${sourceTitle}
Description: ${sourceDesc}

Return JSON: {"title": "translated title", "description": "translated description"}`;

          try {
            const rawResponse = await aiService.generateText(prompt);
            const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const translation = JSON.parse(jsonMatch[0]);
              await storage.upsertScenarioTranslation({
                scenarioId: String(scenario.id),
                locale: targetLocale,
                title: translation.title,
                description: translation.description,
                isMachineTranslated: true,
                isReviewed: false,
                sourceLocale: sourceLocale,
              });
              count++;
            }
          } catch (e) {
            console.error(`Failed to translate scenario ${scenario.id}:`, e);
            const classified = classifyTranslationError(e);
            if (classified.isFatal) { fatalError = classified.userMessage; break; }
          }
        }
      }
    } else if (contentType === 'personas') {
      const personas = await storage.getAllMbtiPersonas();
      for (const persona of personas) {
        if (fatalError) break;
        const existing = await storage.getPersonaTranslation((persona as any).id, targetLocale);
        if (!existing) {
          const personaData = persona as any;
          let sourceName = '';
          let sourceDesc = '';

          if (sourceLocale !== 'ko') {
            const sourceTranslation = await storage.getPersonaTranslation(personaData.id, sourceLocale);
            if (!sourceTranslation) continue;
            sourceName = sourceTranslation.name;
            sourceDesc = sourceTranslation.personalityDescription || '';
          }

          const prompt = sourceLocale === 'ko'
            ? `Translate the following ${languageNames[sourceLocale] || sourceLocale} MBTI persona into ${languageNames[targetLocale] || targetLocale}. 
Return ONLY valid JSON.

Source: MBTI ${personaData.mbti}, Traits: ${JSON.stringify(personaData.personalityTraits || [])}

Return JSON: {"name": "type name", "personalityDescription": "description"}`
            : `Translate the following ${languageNames[sourceLocale] || sourceLocale} MBTI persona into ${languageNames[targetLocale] || targetLocale}. 
Return ONLY valid JSON.

Source: Name: ${sourceName}, Description: ${sourceDesc}

Return JSON: {"name": "type name", "personalityDescription": "description"}`;

          try {
            const rawResponse = await aiService.generateText(prompt);
            const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const translation = JSON.parse(jsonMatch[0]);
              await storage.upsertPersonaTranslation({
                personaId: persona.id,
                locale: targetLocale,
                name: translation.name,
                personalityDescription: translation.personalityDescription,
                isMachineTranslated: true,
                isReviewed: false,
                sourceLocale: sourceLocale,
              });
              count++;
            }
          } catch (e) {
            console.error(`Failed to translate persona ${persona.id}:`, e);
            const classified = classifyTranslationError(e);
            if (classified.isFatal) { fatalError = classified.userMessage; break; }
          }
        }
      }
    } else if (contentType === 'categories') {
      const categories = await storage.getAllCategories();
      for (const category of categories) {
        if (fatalError) break;
        const existing = await storage.getCategoryTranslation(String(category.id), targetLocale);
        if (!existing) {
          let sourceName = category.name;
          let sourceDesc = category.description || '';

          if (sourceLocale !== 'ko') {
            const sourceTranslation = await storage.getCategoryTranslation(String(category.id), sourceLocale);
            if (!sourceTranslation) continue;
            sourceName = sourceTranslation.name;
            sourceDesc = sourceTranslation.description || '';
          }

          const prompt = `Translate the following ${languageNames[sourceLocale] || sourceLocale} category into ${languageNames[targetLocale] || targetLocale}. 
Return ONLY valid JSON.

Source: Name: ${sourceName}, Description: ${sourceDesc}

Return JSON: {"name": "translated name", "description": "translated description"}`;

          try {
            const rawResponse = await aiService.generateText(prompt);
            const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const translation = JSON.parse(jsonMatch[0]);
              await storage.upsertCategoryTranslation({
                categoryId: String(category.id),
                locale: targetLocale,
                name: translation.name,
                description: translation.description,
                isMachineTranslated: true,
                isReviewed: false,
                sourceLocale: sourceLocale,
              });
              count++;
            }
          } catch (e) {
            console.error(`Failed to translate category ${category.id}:`, e);
            const classified = classifyTranslationError(e);
            if (classified.isFatal) { fatalError = classified.userMessage; break; }
          }
        }
      }
    }

    res.json({ success: true, count, ...(fatalError ? { fatalError } : {}) });
  }));

  router.get("/api/admin/translation-status", isAuthenticated, isOperatorOrAdmin, asyncHandler(async (req, res) => {
    const languages = await storage.getActiveSupportedLanguages();
    const nonDefaultLanguages = languages.filter((l: any) => !l.isDefault);
    const scenarios = await storage.getAllScenarios();
    const personas = await storage.getAllMbtiPersonas();
    const categories = await storage.getAllCategories();

    const scenarioTranslations: Record<string, { count: number; reviewed: number; machine: number }> = {};
    const personaTranslations: Record<string, { count: number; reviewed: number; machine: number }> = {};
    const categoryTranslations: Record<string, { count: number; reviewed: number; machine: number }> = {};

    for (const lang of nonDefaultLanguages) {
      scenarioTranslations[(lang as any).code] = { count: 0, reviewed: 0, machine: 0 };
      personaTranslations[(lang as any).code] = { count: 0, reviewed: 0, machine: 0 };
      categoryTranslations[(lang as any).code] = { count: 0, reviewed: 0, machine: 0 };
    }

    for (const scenario of scenarios) {
      const translations = await storage.getScenarioTranslations(String(scenario.id));
      for (const t of translations) {
        if (scenarioTranslations[(t as any).locale]) {
          scenarioTranslations[(t as any).locale].count++;
          if ((t as any).isReviewed) scenarioTranslations[(t as any).locale].reviewed++;
          if ((t as any).isMachineTranslated) scenarioTranslations[(t as any).locale].machine++;
        }
      }
    }

    for (const persona of personas) {
      const translations = await storage.getPersonaTranslations((persona as any).id);
      for (const t of translations) {
        if (personaTranslations[(t as any).locale]) {
          personaTranslations[(t as any).locale].count++;
          if ((t as any).isReviewed) personaTranslations[(t as any).locale].reviewed++;
          if ((t as any).isMachineTranslated) personaTranslations[(t as any).locale].machine++;
        }
      }
    }

    for (const category of categories) {
      const translations = await storage.getCategoryTranslations(String((category as any).id));
      for (const t of translations) {
        if (categoryTranslations[(t as any).locale]) {
          categoryTranslations[(t as any).locale].count++;
          if ((t as any).isReviewed) categoryTranslations[(t as any).locale].reviewed++;
          if ((t as any).isMachineTranslated) categoryTranslations[(t as any).locale].machine++;
        }
      }
    }

    res.json({
      scenarios: { total: scenarios.length, translated: scenarioTranslations },
      personas: { total: personas.length, translated: personaTranslations },
      categories: { total: categories.length, translated: categoryTranslations },
    });
  }));

  return router;
}
