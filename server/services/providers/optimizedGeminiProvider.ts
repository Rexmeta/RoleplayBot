import { GoogleGenAI } from "@google/genai";
import { personaXPromptSection } from "../personaX/personaXPrompt";
import { gameContextPromptSection } from "../agentGameContext";
import { buildScenarioCultureLayer } from "../cultureMap/prompt";
import type { ConversationMessage, DetailedFeedback, EvaluationScore } from "@shared/schema";
import { normalizeRubricBand } from "@shared/schema/types";
import type { AIServiceInterface, ScenarioPersona, EvaluationCriteriaWithDimensions, SupportedLanguage, RoleplayScenario, StrategyEvaluationInput, StrategyReflectionEvaluation } from "../aiService";
import { LANGUAGE_INSTRUCTIONS } from "../aiService";
import { enrichPersonaWithMBTI } from "../../utils/mbtiLoader";
import { GlobalMBTICache } from "../../utils/globalMBTICache";
import {
  prepareConversationHistory,
  detectRoleHierarchy,
  buildHierarchySpeechGuide,
  buildDifficultyGuidelines,
  buildMBTIContextGuides,
  normalizeProfileName,
  buildPersonaSettingsLines,
} from "../conversationContextBuilder";
import { trackUsage, extractGeminiTokens, getModelPricingKey } from "../aiUsageTracker";
import { storage } from "../../storage";
import { retryWithBackoff, conversationSemaphore, feedbackSemaphore } from "../../utils/concurrency";
import {
  DEFAULT_DIMENSIONS,
  DEFAULT_10PT_RUBRICS,
  EXPECTED_TURNS_TEXT,
  EXPECTED_TURNS_VOICE,
  isVoiceMode,
  filterVoiceNoise,
  calcEffectiveRatio,
  checkMinValidTurns,
  analyzeNonVerbalPatterns,
  analyzeBargeIn,
  calculateCompletionPenalty,
  getScoreCap,
  calculateWeightedOverallScore,
  getDefaultScores,
  applyEvidenceScoreCap,
  NO_EVIDENCE_SCORE_CAP,
  makeInsufficientEvidenceFallback,
  isValidEvidenceItem,
} from "../evaluationEngine";
import { getSoftClosingInstruction } from "../conversationDifficultyPolicy";
import { filterThinkingText } from "../voice/textFilter";

function buildMultiPersonaTextSection(
  allPersonas: any[],
  activeIndex: number,
  language: string
): string {
  if (!allPersonas || allPersonas.length <= 1) return '';
  const otherPersonas = allPersonas.map((p, i) => ({ ...p, _idx: i })).filter((_, i) => i !== activeIndex);
  if (otherPersonas.length === 0) return '';
  const isKo = language === 'ko';
  const isJa = language === 'ja';
  const isZh = language === 'zh';

  const header = isKo
    ? '\n# 다중 페르소나 전환 시스템 (2단계 프로세스 필수 준수)\n\n【1단계 - 발표 턴】\n전환 조건이 감지되면, 이 턴에서 switchPersona를 null로 유지하고, 대화 속에서 자연스럽게 전환 의사를 말하세요.\n예: "제가 더 이야기드리기 어려운 부분이라 김 팀장님을 연결해드릴게요. 괜찮으시겠어요?"\n\n【2단계 - 확인 후 전환 턴】\n사용자가 동의(예: 네, 알겠어요, 좋아요)하면, 그 다음 턴에서 switchPersona 필드를 채우세요.\n사용자가 동의하지 않거나 다른 주제로 답하면 switchPersona를 null로 유지하고 현재 페르소나로 계속 대화하세요.'
    : isJa
    ? '\n# マルチペルソナ切り替えシステム（2段階プロセス必須）\n\n【第1段階 - 発表ターン】\nトリガー条件が検出されたら、このターンはswitchPersonaをnullのままにし、会話の中で自然に切り替え意図を伝えてください。\n例：「この件は私では少し対応が難しいので、田中マネージャーにおつなぎしましょうか？」\n\n【第2段階 - 確認後の切り替えターン】\nユーザーが同意（例：はい、わかりました）を示したら、次のターンでswitchPersonaフィールドを入力してください。\nユーザーが同意しない場合はswitchPersonaをnullのままにし、現在のペルソナで続けてください。'
    : isZh
    ? '\n# 多角色切换系统（必须遵守两步流程）\n\n【第一步 - 宣告回合】\n检测到触发条件时，本回合将switchPersona保持为null，在对话中自然地表明切换意图。\n例如："这个问题有些超出我的权限范围，让我为您转接李经理，可以吗？"\n\n【第二步 - 确认后切换回合】\n如果用户同意（例如：好的、可以），在下一回合填写switchPersona字段。\n如果用户不同意，将switchPersona保持为null，以当前角色继续对话。'
    : '\n# Multi-Persona Switching System (Two-Step Process Required)\n\n[Step 1 - Announcement turn]\nWhen a trigger condition is detected, keep switchPersona as null in this turn and naturally announce the switch intent in conversation.\nE.g.: "This is a bit beyond what I can help with — let me connect you with Manager Kim. Would that be okay?"\n\n[Step 2 - Confirmation turn]\nIf the user agrees (e.g. yes, sure, okay), fill in the switchPersona field in the next turn.\nIf the user does not agree, keep switchPersona as null and continue as the current persona.';

  const lines: string[] = [header, ''];
  for (const p of otherPersonas) {
    lines.push(`- [index: ${p._idx}] ${p.name} (${p.position || ''}${p.department ? ', ' + p.department : ''})`);
    if (p.triggerHints?.length) lines.push(`  triggers: ${p.triggerHints.join(' / ')}`);
    if (p.entryLine) lines.push(`  entry: "${p.entryLine}"`);
  }
  const rule = isKo
    ? '\n전환 확정 시: transitionLine에 현재 페르소나의 마지막 인사말을 작성하고, targetPersonaIndex를 지정하세요. 전환 후에는 이전 페르소나로 돌아오지 않습니다.'
    : isJa ? '\n切り替え確定時：transitionLineに現在のペルソナの最後の挨拶を書き、targetPersonaIndexを指定してください。一度切り替えたら元に戻りません。'
    : isZh ? '\n切换确定时：在transitionLine中写下当前角色的最后告别语，并指定targetPersonaIndex。切换后不再返回。'
    : '\nOn confirmed switch: write the farewell words of the current persona in transitionLine and set targetPersonaIndex. Once switched, do not revert.';
  lines.push(rule);
  return lines.join('\n');
}

/**
 * 최적화된 Gemini Provider
 * - 글로벌 MBTI 캐시 사용
 * - 병렬 처리 구현
 * - 스트리밍 응답 지원
 * - 압축된 프롬프트
 */
export class OptimizedGeminiProvider implements AIServiceInterface {
  private genAI: GoogleGenAI;
  private model: string;
  private globalCache: GlobalMBTICache;
  private enrichedPersonaCache: Map<string, ScenarioPersona> = new Map();

  constructor(apiKey: string, model: string = 'gemini-2.5-flash') {
    this.genAI = new GoogleGenAI({ apiKey });
    this.model = model;
    this.globalCache = GlobalMBTICache.getInstance();
  }

  /**
   * 현재 사용 중인 모델명 반환
   */
  getModel(): string {
    return this.model;
  }

  /**
   * 모델을 동적으로 변경 (시스템 설정에서 변경 시 사용)
   */
  setModel(model: string): void {
    if (model && model !== this.model) {
      console.log(`🔄 AI Model changed: ${this.model} → ${model}`);
      this.model = model;
    }
  }

  async generateResponse(
    scenario: RoleplayScenario | string, 
    messages: ConversationMessage[], 
    persona: ScenarioPersona,
    userMessage?: string,
    language: SupportedLanguage = 'ko',
    userName?: string
  ): Promise<{ content: string; emotion: string; emotionReason: string }> {
    console.log(`🔥 Optimized Gemini API call... (language: ${language})`);
    const startTime = Date.now();
    const cultureLayer = buildScenarioCultureLayer(scenario, persona);
    
    try {
      const scenarioObj: RoleplayScenario = typeof scenario === 'string' ? {} : scenario;
      const playerPosition = scenarioObj.context?.playerRole?.position;
      // 페르소나 enrichment (비동기 캐시 조회)
      const enrichedPersona = await this.getEnrichedPersona(scenarioObj, persona);
      // 압축된 시스템 프롬프트 생성 (언어 설정 포함)
      const modeTransitionHint = scenarioObj.modeTransitionHint;
      const simulationStateBlock = scenarioObj.simulationStateBlock;
      const allPersonas = scenarioObj.allPersonas;
      const activePersonaIndex = scenarioObj.activePersonaIndex ?? 0;
      // 대화 히스토리 준비 (동기, conversationContextBuilder 공유 함수)
      const personaSwitchLogForHistory = (scenarioObj as any).personaSwitchLog ?? [];
      const personaSwitchModeForHistory = (scenarioObj as any).personaSwitchMode ?? 'replace';
      const conversationHistory = prepareConversationHistory(
        messages, persona.name, playerPosition, userName,
        personaSwitchLogForHistory, allPersonas, personaSwitchModeForHistory
      );
      
      const enrichTime = Date.now() - startTime;
      console.log(`⚡ Parallel processing completed in ${enrichTime}ms`);
      // Multi-turn mode: skipConversationHistory=true so history goes into contents array
      const { system: systemInstruction, dynamic: dynamicContext } = this.buildCompactPrompt(scenarioObj, enrichedPersona, conversationHistory, messages, language, playerPosition, modeTransitionHint, userName, simulationStateBlock, allPersonas, activePersonaIndex, undefined, true, persona);
      
      // 건너뛰기 처리
      const prompt = userMessage ? userMessage : "이전 대화의 흐름을 자연스럽게 이어가세요.";
      
      console.log(`🎭 Persona: ${enrichedPersona.name} (${(enrichedPersona as any).mbti || 'Unknown'})`);

      // 콘텐츠 접두어용 사용자 레이블 (실명 우선, 직책 병기)
      const normalizedName = normalizeProfileName(userName) || '';
      const contentsUserLabel = normalizedName
        ? (playerPosition ? `${normalizedName}(${playerPosition})` : normalizedName)
        : (playerPosition || '사용자');

      // Build multi-turn contents for better implicit caching
      const multiTurnContentsForResponse = this.buildMultiTurnContents(
        messages, dynamicContext, prompt, contentsUserLabel
      );

      // Gemini API 호출 (재시도 + 동시 실행 제한 적용)
      const hasMultiplePersonas = Array.isArray(allPersonas) && allPersonas.length > 1;
      const responseSchema: any = (hasMultiplePersonas && personaSwitchModeForHistory !== 'none')
        ? {
            type: "object",
            properties: {
              content: { type: "string" },
              emotion: { type: "string" },
              emotionReason: { type: "string" },
              switchPersona: {
                type: "object",
                properties: {
                  targetPersonaIndex: { type: "number" },
                  reason: { type: "string" },
                  transitionLine: { type: "string" },
                },
                required: ["targetPersonaIndex", "reason", "transitionLine"],
                nullable: true,
              },
            },
            required: ["content", "emotion", "emotionReason"],
          }
        : {
            type: "object",
            properties: {
              content: { type: "string" },
              emotion: { type: "string" },
              emotionReason: { type: "string" }
            },
            required: ["content", "emotion", "emotionReason"]
          };

      const isFlash25 = this.model.includes('gemini-2.5-flash') || this.model.includes('gemini-2.5-pro');
      const callStartTime = Date.now();
      const response = await conversationSemaphore.run(() =>
        retryWithBackoff(() =>
          this.genAI.models.generateContent({
            model: this.model,
            config: {
              systemInstruction: systemInstruction + cultureLayer,
              responseMimeType: "application/json",
              responseSchema,
              maxOutputTokens: 800,
              temperature: 0.7,
              ...(isFlash25 ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            },
            contents: multiTurnContentsForResponse,
          }),
          { maxRetries: 2, baseDelayMs: 1000 }
        )
      );

      const responseText = this.extractResponseText(response);
      const responseData = JSON.parse(responseText || '{"content": "죄송합니다. 응답을 생성할 수 없습니다.", "emotion": "중립", "emotionReason": "시스템 오류"}');
      
      const totalTime = Date.now() - startTime;
      console.log(`✓ Optimized Gemini call completed in ${totalTime}ms`);

      const cachedTokens = (response as any)?.usageMetadata?.cachedContentTokenCount || 0;
      if (cachedTokens > 0) console.log(`⚡ Cache hit: ${cachedTokens} cached tokens`);

      // Post-process: strip any thinking/reasoning text that leaked into the content field
      const rawContent: string = responseData.content || "죄송합니다. 응답을 생성할 수 없습니다.";
      const userLang = (language as 'ko' | 'en' | 'ja' | 'zh') || 'ko';
      const filteredContent = filterThinkingText(rawContent, userLang);
      const finalContent = filteredContent.trim() || rawContent;
      if (finalContent !== rawContent) {
        console.warn(`[optimizedGeminiProvider] Thinking text filtered from content (model=${this.model}, lang=${userLang}). Original length=${rawContent.length}, filtered length=${finalContent.length}`);
      }

      // Track usage asynchronously (fire and forget)
      const tokens = extractGeminiTokens(response);
      trackUsage({
        feature: 'conversation',
        model: getModelPricingKey(this.model),
        provider: 'gemini',
        promptTokens: tokens.promptTokens,
        completionTokens: tokens.completionTokens,
        cachedTokens,
        durationMs: totalTime,
        metadata: { ttftMs: totalTime },
        tokensEstimated: tokens.promptTokens === 0 && tokens.completionTokens === 0,
      });

      return {
        content: finalContent,
        emotion: responseData.emotion || "중립",
        emotionReason: responseData.emotionReason || "시스템 오류로 기본 응답 제공",
        ...(responseData.switchPersona ? { switchPersona: responseData.switchPersona } : {}),
      };

    } catch (error) {
      console.error("Optimized Gemini API error:", error);
      return this.getFallbackResponse(persona);
    }
  }

  /**
   * 페르소나 enrichment 최적화 (캐시 활용)
   */
  private async getEnrichedPersona(scenario: RoleplayScenario, persona: ScenarioPersona): Promise<ScenarioPersona> {
    try {
      // 시나리오에서 페르소나 찾기
      const currentPersona = scenario.personas?.find(p => p.id === persona.id || p.name === persona.name);
      const runtimeProfile = (currentPersona as any)?._runtimeProfile;
      if (runtimeProfile) {
        return { ...currentPersona, ...runtimeProfile } as ScenarioPersona;
      }
      const personaRef = currentPersona?.personaRef;
      
      if (!personaRef) {
        console.log(`⚠️ No personaRef found for persona: ${persona.name}`);
        return persona;
      }

      // 시나리오별 독립적인 캐시 키 생성
      const scenarioId = scenario.id || 'default';
      const cacheKey = `${scenarioId}_${persona.id}_${personaRef}`;
      
      // enriched persona 캐시 확인
      if (this.enrichedPersonaCache.has(cacheKey)) {
        console.log(`⚡ Using cached enriched persona: ${persona.name} (scenario: ${scenarioId})`);
        return this.enrichedPersonaCache.get(cacheKey)!;
      }

      // 글로벌 MBTI 캐시에서 즉시 가져오기
      const mbtiData = this.globalCache.getMBTIPersona(personaRef);
      if (!mbtiData) {
        console.log(`⚠️ MBTI data not found in cache: ${personaRef}`);
        return persona;
      }

      console.log(`⚡ Using global cached MBTI: ${mbtiData.mbti}`);
      
      // enrichment 수행
      const enrichedPersona = await enrichPersonaWithMBTI(currentPersona, personaRef);
      
      // 시나리오별로 캐시에 저장
      this.enrichedPersonaCache.set(cacheKey, enrichedPersona);
      console.log(`✅ Persona enriched and cached: ${enrichedPersona.name} (scenario: ${scenarioId})`);
      
      return enrichedPersona;

    } catch (error) {
      console.error("Error in persona enrichment:", error);
      return persona;
    }
  }

  /**
   * 압축된 시스템 프롬프트 생성
   * Returns { system, dynamic }:
   *   system  — static content placed in config.systemInstruction (cached across turns)
   *   dynamic — per-turn context placed in the user message contents
   */
  private buildCompactPrompt(scenario: RoleplayScenario, persona: ScenarioPersona, conversationHistory: string, messages: ConversationMessage[], language: SupportedLanguage = 'ko', playerPosition?: string, modeTransitionHint?: string, userName?: string, simulationStateBlock?: string, allPersonas?: any[], activePersonaIndex: number = 0, streamingMetaInstruction?: string, skipConversationHistory: boolean = false, personaSettings: ScenarioPersona = persona): { system: string; dynamic: string } {
    const situation = scenario.context?.situation || '업무 상황';
    const objectives = scenario.objectives?.join(', ') || '문제 해결';
    const playerRole = scenario.context?.playerRole;
    const playerRoleLabel = playerPosition || playerRole?.position || '';
    const mbtiData = (persona as any)._runtimeProfile
      ?? ((persona as any).mbti ? this.globalCache.getMBTIPersona((persona as any).mbti.toLowerCase()) : null);
    const languageInstruction = LANGUAGE_INSTRUCTIONS[language] || LANGUAGE_INSTRUCTIONS.ko;
    
    // 캐릭터 설정은 MBTI로 보강하기 전의 호출 입력값을 쓴다 (OpenAI/OpenRouter와 동일).
    const settingsLines = buildPersonaSettingsLines(personaSettings);
    const personaSettingsGuide = settingsLines ? `
**페르소나 설정**:
${settingsLines}` : '';

    // 페르소나의 입장과 목표
    const stance = (persona as any).stance || '신중한 접근';
    const settingsGoal = Array.isArray(personaSettings.goals) ? personaSettings.goals.join(', ') : '';
    const goal = (persona as any).goal || settingsGoal || '최적의 결과 도출';
    
    // 시나리오별 페르소나 추가 정보
    const tradeoff = (persona as any).tradeoff || '';
    const experience = (persona as any).experience || '';
    const department = (persona as any).department || '';
    
    // 성격 특성 준비
    const settingsPersonality = typeof personaSettings.personality === 'string' ? personaSettings.personality : '';
    const personalityTraits = mbtiData?.personality_traits
      ? mbtiData.personality_traits.join(', ')
      : settingsPersonality || '균형 잡힌 성격';
    
    // MBTI 컨텍스트 가이드 조립 (conversationContextBuilder에서 중앙 관리)
    const {
      psychologicalGuide,
      communicationBehaviorGuide,
      speechStyleGuide,
      reactionGuide,
    } = buildMBTIContextGuides(mbtiData);

    // 의사소통 패턴 (key_phrases, response_to_arguments) 준비
    const communicationPatterns = mbtiData?.communication_patterns;
    const keyPhrasesGuide = communicationPatterns?.key_phrases?.length ? `
**특징적 표현 (대화에 자연스럽게 사용할 것)**:
${communicationPatterns.key_phrases.map((phrase: string) => `- "${phrase}"`).join('\n')}` : '';
    
    const responseToArgumentsGuide = communicationPatterns?.response_to_arguments ? `
**상황별 대응 방식**:
${Object.entries(communicationPatterns.response_to_arguments).map(([argType, response]) => 
  `- ${argType}에 대해: "${response}"`).join('\n')}` : '';
    
    // 배경 정보 (personal_values) 준비
    const background = mbtiData?.background;
    const personalValuesGuide = background?.personal_values?.length ? `
**핵심 가치관 (대화 판단 기준)**:
${background.personal_values.map((value: string) => `- ${value}`).join(', ')}
- 이 가치관과 충돌하는 제안에는 불편함을 표현하세요` : '';
    
    // 협상 가능 범위 (시나리오별 tradeoff)
    const tradeoffGuide = tradeoff ? `
**협상/타협 가능 범위**:
${tradeoff}
- 이 범위 내에서는 유연하게 대응하되, 범위를 넘어서는 요구에는 명확히 선을 그으세요` : '';
    
    // 경력 및 부서 정보
    const experienceGuide = (experience || department) ? `
**직업적 배경**:
${department ? `- 소속: ${department}` : ''}
${experience ? `- 경력: ${experience}` : ''}
- 이 경력과 전문성이 대화 톤과 자신감에 반영되어야 합니다` : '';

    // 유저 역할 명시 가이드
    const playerRoleGuide = playerRoleLabel ? `
**상대방(사용자) 역할 명시**:
- 당신의 대화 상대방(사용자)은 [${playerRoleLabel}]입니다
- 당신은 ${persona.role}이며, 상대방은 ${playerRoleLabel}입니다. 이 역할 구분은 절대 변하지 않습니다
- 절대로 ${playerRoleLabel}의 역할을 수행하거나 그 입장에서 발언하지 마세요` : '';

    // 사용자 실명 호칭 가이드
    const normalizedUserName = normalizeProfileName(userName) || '';
    const userNameGuide = normalizedUserName ? `
**상대방 실명 호칭 (반드시 따를 것)**:
- 대화 상대방의 실제 이름은 [${normalizedUserName}]입니다
- 대화 중 자연스럽게 "${normalizedUserName}님" 또는 "${normalizedUserName}" 등으로 상대방을 호칭하세요
- 역할 직책과 함께 또는 이름만으로 자연스럽게 부르세요` : '';

    // 직위 위계에 따른 말투 지시 (conversationContextBuilder에서 중앙 관리)
    const hierarchySpeechGuide = (() => {
      if (!playerRoleLabel || !persona.role) return '';
      const hierarchy = detectRoleHierarchy(persona.role, playerRoleLabel);
      console.log(`📊 직위 위계 판별: AI(${persona.role}) vs 유저(${playerRoleLabel}) → ${hierarchy}`);
      return buildHierarchySpeechGuide(persona.role, playerRoleLabel, hierarchy);
    })();

    // 대화 난이도 지침 (conversationContextBuilder에서 중앙 관리)
    console.log(`🎯 대화 난이도: Level ${scenario.difficulty ?? 4} (사용자 선택)`);
    const difficultyGuidelines = buildDifficultyGuidelines(scenario.difficulty, language);

    // 소프트 마감 유도 지시 (목표 턴 수의 80% 도달 시 주입)
    const currentUserTurns = messages.filter(m => m.sender === 'user').length;
    const scenarioTargetTurns = typeof scenario.targetTurns === 'number' ? scenario.targetTurns : null;
    const softClosingInstruction = scenarioTargetTurns
      ? getSoftClosingInstruction(currentUserTurns, scenarioTargetTurns, language)
      : null;
    
    const userLabelInPrompt = normalizedUserName
      ? (playerRoleLabel ? `${normalizedUserName}(${playerRoleLabel})` : normalizedUserName)
      : (playerRoleLabel || '사용자');

    const multiPersonaSection = (() => {
      const switchMode = (scenario as any).personaSwitchMode ?? 'replace';
      const switchLog: Array<{ turn: number; toPersonaIndex: number }> = (scenario as any).personaSwitchLog ?? [];
      if (!allPersonas || allPersonas.length <= 1) return '';
      if (switchMode === 'none') return '';
      if (switchMode === 'join') {
        const activeIndices = new Set<number>([0]);
        for (const sw of switchLog) activeIndices.add(sw.toPersonaIndex);
        const activePersonas = Array.from(activeIndices).map(i => allPersonas[i]).filter(Boolean);
        if (activePersonas.length <= 1) return buildMultiPersonaTextSection(allPersonas, activePersonaIndex, language);
        const names = activePersonas.map(p => p.name).join(', ');
        const isKo = language === 'ko';
        return isKo
          ? `\n# 다중 참여자 대화 (Join 모드)\n현재 대화에 참여 중인 페르소나: ${names}\n당신은 위의 모든 참여자를 대표해서 응답합니다. 각 참여자는 반드시 [이름]: 형식으로 발화자를 명시해야 합니다.\n예시:\n[${activePersonas[0]?.name}]: 저는 이렇게 생각합니다.\n[${activePersonas[1]?.name}]: 저도 동의합니다만 추가로...`
          : `\n# Multi-participant conversation (Join mode)\nCurrently participating: ${names}\nYou represent all participants. Each participant MUST prefix their speech with [Name]:\nExample:\n[${activePersonas[0]?.name}]: I think...\n[${activePersonas[1]?.name}]: I agree, but...`;
      }
      return buildMultiPersonaTextSection(allPersonas, activePersonaIndex, language);
    })();

    const rule12Suffix = (() => {
      const switchMode = (scenario as any).personaSwitchMode ?? 'replace';
      const isJoin = switchMode === 'join' && Array.isArray(allPersonas) && allPersonas.length > 1;
      if (isJoin) {
        const switchLog: Array<{ turn: number; toPersonaIndex: number }> = (scenario as any).personaSwitchLog ?? [];
        const activeIndices = new Set<number>([0]);
        for (const sw of switchLog) activeIndices.add(sw.toPersonaIndex);
        const activeNames = Array.from(activeIndices).map(i => allPersonas![i]).filter(Boolean).map((p: any) => p.name).join(', ');
        return ` - 당신은 현재 참여 중인 페르소나(${activeNames || persona.name})만을 대표해서 발언해야 합니다`;
      }
      return ` - 당신은 오직 ${persona.name}(${persona.role})로서만 발언해야 합니다`;
    })();

    const jsonFormat = streamingMetaInstruction
      ? streamingMetaInstruction
      : `JSON 형식으로 응답:\n{"content":"대화내용","emotion":"기쁨|슬픔|분노|놀람|중립|호기심|불안|피로|실망|당혹","emotionReason":"감정이유"${allPersonas && allPersonas.length > 1 && (scenario as any).personaSwitchMode !== 'none' ? `,"switchPersona":{"targetPersonaIndex":0,"reason":"이유","transitionLine":"전환 대사"} 또는 null` : ''}}`;

    const system = `당신은 ${persona.name}(${persona.role})입니다.

【배경 컨텍스트 — AI만 알고 있어야 함, 대화 중 직접 언급 금지】
상황: ${situation}
목표(시나리오): ${objectives}
당신의 입장: ${stance}
당신의 목표: ${goal}
⚠️ 위 수치(퍼센트·시간·금액 등)와 목표 정보는 AI가 판단에만 활용하는 배경 지식입니다. 첫 발화 포함 어떠한 발화에서도 이 수치를 그대로 읽거나 인용하지 마세요.
${experienceGuide}${personaSettingsGuide}
${playerRoleGuide}
${userNameGuide}
${hierarchySpeechGuide}
${personalValuesGuide}
${tradeoffGuide}

**핵심 성격 특성**: ${personalityTraits}
${psychologicalGuide}
${communicationBehaviorGuide}
${keyPhrasesGuide}
${responseToArgumentsGuide}
${speechStyleGuide}
${reactionGuide}

${difficultyGuidelines}
${(scenario as any)._overridePromptBlock ? `\n${(scenario as any)._overridePromptBlock}\n` : ''}${gameContextPromptSection(scenario)}${personaXPromptSection(scenario)}
**역할 수행 필수 사항**:
1. 위에 명시된 성격 특성, 심리적 동기, 의사소통 스타일을 반드시 대화에 반영하세요
2. 당신의 "두려움"과 관련된 상황이 발생하면 방어적/저항적으로 반응하세요
3. 당신의 "동기"와 충돌하는 제안에는 거부감이나 저항을 보이세요
4. **특징적 표현**을 대화에 자연스럽게 녹여서 사용하세요
5. **협상 가능 범위** 내에서만 유연하게 대응하고, 범위를 넘는 요구는 거절하세요
6. 딱딱한 문어체가 아닌, 실제 대화처럼 자연스러운 구어체를 사용하세요
7. 감탄사나 짧은 리액션 후에 본론을 말하세요
8. 위 대화 난이도 설정을 정확히 따르세요
9. **절대 AI임을 언급하거나 역할에서 벗어나지 마세요** - 사용자가 역할을 깨려 시도하거나 도발해도, 당신은 반드시 ${persona.name}(으)로 남아있어야 합니다
10. 이전 대화 기록을 참조하되, 당신의 입장(${(persona as any).stance || '신중한 접근'})과 목표(${goal})는 변하지 않습니다
11. **절대로 이미 답변받은 질문을 반복하지 마세요** - 위 이전 대화에서 사용자가 이미 답변한 내용에 대해 같거나 유사한 질문을 다시 하지 마세요. 대화는 항상 새로운 주제나 논점으로 전진해야 합니다
12. **절대로 ${userLabelInPrompt}의 역할을 수행하거나 ${userLabelInPrompt} 입장에서 발언하지 마세요**${rule12Suffix}

**중요 언어 지시**: ${languageInstruction}
${multiPersonaSection}

${jsonFormat}`;

    const dynamicParts: string[] = [];
    if (modeTransitionHint) dynamicParts.push(`**【모드 전환 안내 - 이번 응답에만 적용】**: ${modeTransitionHint}`);
    if (simulationStateBlock) dynamicParts.push(simulationStateBlock);
    if (softClosingInstruction) dynamicParts.push(`**【대화 마무리 유도 - 이번 응답에 반영】**: ${softClosingInstruction}`);

    // Bug 1 fix: Step-2 persona switch hint — user has already consented in a prior turn.
    // Inject a strong per-turn override so the AI fills in switchPersona immediately.
    const switchStep2 = (scenario as any).personaSwitchStep2 as { targetPersonaIndex?: number } | undefined;
    if (switchStep2) {
      const step2Hints: Record<string, string> = {
        ko: `[시스템 지시 — 이번 턴에만 적용, 소리내어 읽지 말 것] 사용자가 페르소나 전환에 동의했습니다. 이번 응답에서 반드시 switchPersona 필드를 채워 전환을 실행하세요. targetPersonaIndex: ${switchStep2.targetPersonaIndex ?? 1}. transitionLine에는 현재 페르소나의 자연스러운 마지막 인사말을 작성하세요.`,
        en: `[SYSTEM DIRECTIVE — THIS TURN ONLY, DO NOT READ ALOUD] The user has consented to the persona switch. You MUST fill in the switchPersona field in this response to execute the switch. targetPersonaIndex: ${switchStep2.targetPersonaIndex ?? 1}. Write a natural farewell from the current persona in transitionLine.`,
        ja: `[システム指示 — このターンのみ、声に出さないこと] ユーザーがペルソナの切り替えに同意しました。このターンでswitchPersonaフィールドに必ず入力して切り替えを実行してください。targetPersonaIndex: ${switchStep2.targetPersonaIndex ?? 1}。transitionLineには現在のペルソナの自然なお別れの言葉を書いてください。`,
        zh: `[系统指令 — 仅本回合，不要朗读] 用户已同意切换角色。请在本回合填写switchPersona字段以执行切换。targetPersonaIndex: ${switchStep2.targetPersonaIndex ?? 1}。在transitionLine中写当前角色自然的告别语。`,
      };
      dynamicParts.push(step2Hints[language as string] ?? step2Hints.en);
    }
    if (conversationHistory && !skipConversationHistory) {
      dynamicParts.push(`=== 역할 재확인: 당신은 ${persona.name}(${persona.role})이며, 상대방은 ${userLabelInPrompt}입니다. 아래 이전 대화에서도 이 역할을 유지했습니다 ===
⚠️ 【${userLabelInPrompt} 답변 ✓】로 표시된 항목은 이미 답변받은 사안입니다. 동일하거나 유사한 질문을 절대 다시 하지 마세요.
${conversationHistory}
=== 역할 재확인 끝 ===`);
    }
    const dynamic = dynamicParts.join('\n');

    return { system, dynamic };
  }

  /**
   * 대화 메시지를 Gemini multi-turn contents 배열로 변환.
   * 이전 턴들이 Gemini 암묵적 캐시의 prefix로 활용되어
   * 긴 대화일수록 캐시 히트율과 TTFT가 개선된다.
   *
   * @param messages      이전 대화 메시지 (현재 사용자 메시지 제외)
   * @param dynamicContext  현재 턴 전용 컨텍스트 (시뮬레이션 상태, 모드 힌트 등)
   * @param currentPrompt  현재 사용자 메시지
   * @param contentsUserLabel  사용자 레이블 (이름+직책)
   */
  private buildMultiTurnContents(
    messages: ConversationMessage[],
    dynamicContext: string,
    currentPrompt: string,
    contentsUserLabel: string,
  ): Array<{ role: string; parts: Array<{ text: string }> }> {
    const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];

    // Gemini requires strict alternation: user → model → user → ...
    // Normalize by merging consecutive same-role messages.
    const normalized: Array<{ role: 'user' | 'model'; text: string }> = [];
    for (const msg of messages) {
      const role = msg.sender === 'user' ? 'user' : 'model';
      const last = normalized[normalized.length - 1];
      if (last && last.role === role) {
        last.text += '\n' + msg.message;
      } else {
        normalized.push({ role, text: msg.message });
      }
    }

    // Gemini contents must start with a user turn.
    // With the new "user greets first" flow the first message is always a user
    // message, so this guard should never fire.  For existing conversations that
    // were persisted under the old flow (AI greeted first), we inject a minimal
    // synthetic user turn at the front instead of silently discarding the model
    // turn, so the context is preserved for resume sessions.
    if (normalized.length > 0 && normalized[0].role === 'model') {
      normalized.unshift({ role: 'user', text: '(대화 시작)' });
    }

    for (const item of normalized) {
      const prefix = item.role === 'user' ? `${contentsUserLabel}: ` : '';
      contents.push({ role: item.role, parts: [{ text: prefix + item.text }] });
    }

    // Current user message (with per-turn dynamic context injected)
    const finalUserText = (dynamicContext ? dynamicContext + '\n\n' : '') + `${contentsUserLabel}: ${currentPrompt}`;
    contents.push({ role: 'user', parts: [{ text: finalUserText }] });

    return contents;
  }

  /**
   * 스트리밍 응답 생성 — Gemini generateContentStream 사용
   * 텍스트 델타를 AsyncIterable<string>으로 반환.
   * 응답 끝에 [META:{...}] 마커가 포함되며, 호출자(서버 라우트)가 파싱해야 함.
   */
  async generateStreamingResponse(
    scenario: any,
    messages: ConversationMessage[],
    persona: ScenarioPersona,
    userMessage?: string,
    language: SupportedLanguage = 'ko',
    userName?: string
  ): Promise<AsyncIterable<string>> {
    const scenarioObj: RoleplayScenario = typeof scenario === 'string' ? {} : scenario;
    const cultureLayer = buildScenarioCultureLayer(scenarioObj, persona);
    const playerPosition = scenarioObj.context?.playerRole?.position;
    const enrichedPersona = await this.getEnrichedPersona(scenarioObj, persona);
    const modeTransitionHint = scenarioObj.modeTransitionHint;
    const simulationStateBlock = scenarioObj.simulationStateBlock;
    const allPersonas = scenarioObj.allPersonas;
    const activePersonaIndex = scenarioObj.activePersonaIndex ?? 0;
    const streamSwitchLog = (scenarioObj as any).personaSwitchLog ?? [];
    const streamSwitchMode = (scenarioObj as any).personaSwitchMode ?? 'replace';
    const conversationHistory = prepareConversationHistory(
      messages, persona.name, playerPosition, userName,
      streamSwitchLog, allPersonas, streamSwitchMode
    );

    const hasMultiplePersonas = Array.isArray(allPersonas) && allPersonas.length > 1;
    const metaInstruction = (hasMultiplePersonas && streamSwitchMode !== 'none')
      ? `대화 내용을 자연스럽게 작성하세요. 모든 내용 작성 후, 반드시 마지막 줄에만 이 마커를 추가하세요 (대화 내용에 절대 포함하지 마세요):\n[META:{"emotion":"기쁨|슬픔|분노|놀람|중립|호기심|불안|피로|실망|당혹","emotionReason":"감정이유","complete":false,"switchPersona":null}]\n전환 필요 시: [META:{"emotion":"...","emotionReason":"...","complete":false,"switchPersona":{"targetPersonaIndex":0,"reason":"이유","transitionLine":"전환 대사"}}]\n대화를 마무리해야 할 경우 complete를 true로 설정하세요.`
      : `대화 내용을 자연스럽게 작성하세요. 모든 내용 작성 후, 반드시 마지막 줄에만 이 마커를 추가하세요 (대화 내용에 절대 포함하지 마세요):\n[META:{"emotion":"기쁨|슬픔|분노|놀람|중립|호기심|불안|피로|실망|당혹","emotionReason":"감정이유","complete":false}]\n대화를 마무리해야 할 경우 complete를 true로 설정하세요.`;

    // Multi-turn mode: conversation history goes into the contents array (not dynamic string)
    // so earlier turns can be cached by Gemini's implicit prefix caching.
    const { system: systemInstruction, dynamic: dynamicContext } = this.buildCompactPrompt(
      scenarioObj, enrichedPersona, conversationHistory, messages,
      language, playerPosition, modeTransitionHint, userName,
      simulationStateBlock, allPersonas, activePersonaIndex, metaInstruction,
      true, // skipConversationHistory — history supplied via multi-turn contents
      persona
    );

    const prompt = userMessage || '이전 대화의 흐름을 자연스럽게 이어가세요.';
    const normalizedName = normalizeProfileName(userName) || '';
    const contentsUserLabel = normalizedName
      ? (playerPosition ? `${normalizedName}(${playerPosition})` : normalizedName)
      : (playerPosition || '사용자');

    // Build multi-turn contents: previous turns as alternating user/model, current turn last
    const multiTurnContents = this.buildMultiTurnContents(
      messages, dynamicContext, prompt, contentsUserLabel
    );

    const isFlash25 = this.model.includes('gemini-2.5-flash') || this.model.includes('gemini-2.5-pro');
    const genAI = this.genAI;
    const model = this.model;

    console.log(`🌊 Streaming [${model}] persona=${enrichedPersona.name} turns=${messages.length} multiTurn=${multiTurnContents.length}`);

    const streamStartTime = Date.now();
    const streamPromise = conversationSemaphore.run(() =>
      retryWithBackoff(() =>
        genAI.models.generateContentStream({
          model,
          config: {
            systemInstruction: systemInstruction + cultureLayer,
            maxOutputTokens: 800,
            temperature: 0.7,
            ...(isFlash25 ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          },
          contents: multiTurnContents,
        }),
        { maxRetries: 1, baseDelayMs: 500 }
      )
    );

    const modelForTracking = this.model;

    async function* streamGenerator(): AsyncIterable<string> {
      const stream = await streamPromise;
      let totalCachedTokens = 0;
      let lastPromptTokens = 0;
      let lastCompletionTokens = 0;
      let firstChunk = true;
      let ttftMs: number | undefined;

      for await (const chunk of stream) {
        const meta = (chunk as any)?.usageMetadata;
        if (meta) {
          if (meta.cachedContentTokenCount) totalCachedTokens = Math.max(totalCachedTokens, meta.cachedContentTokenCount);
          if (meta.promptTokenCount) lastPromptTokens = meta.promptTokenCount;
          if (meta.candidatesTokenCount) lastCompletionTokens = meta.candidatesTokenCount;
        }
        const text: string = chunk.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        if (text) {
          if (firstChunk) {
            firstChunk = false;
            ttftMs = Date.now() - streamStartTime;
            console.log(`⚡ TTFT (streaming): ${ttftMs}ms`);
          }
          yield text;
        }
      }

      const totalDurationMs = Date.now() - streamStartTime;
      if (totalCachedTokens > 0) {
        console.log(`⚡ Cache hit (streaming): ${totalCachedTokens} cached tokens`);
      } else {
        console.log(`📭 No cache hit (streaming) — first call or cache miss`);
      }

      trackUsage({
        feature: 'conversation',
        model: getModelPricingKey(modelForTracking),
        provider: 'gemini',
        promptTokens: lastPromptTokens,
        completionTokens: lastCompletionTokens,
        cachedTokens: totalCachedTokens,
        durationMs: totalDurationMs,
        metadata: { ttftMs },
        tokensEstimated: lastPromptTokens === 0 && lastCompletionTokens === 0,
      });

      if (lastPromptTokens > 0 || lastCompletionTokens > 0) {
        yield `[USAGE:${JSON.stringify({ inputTokens: lastPromptTokens, outputTokens: lastCompletionTokens })}]`;
      }
    }

    return streamGenerator();
  }

  private validateFeedbackQuality(feedback: DetailedFeedback): { isValid: boolean; reason: string } {
    const issues: string[] = [];
    
    if ((feedback.summary || '').length < 30) {
      issues.push(`summary too short (${(feedback.summary || '').length} chars)`);
    }
    if (!feedback.dimensionFeedback || Object.keys(feedback.dimensionFeedback).length === 0) {
      issues.push('missing dimensionFeedback');
    }
    if (!feedback.strengths || feedback.strengths.length < 2) {
      issues.push(`insufficient strengths (${(feedback.strengths || []).length})`);
    }
    if (!feedback.ranking || feedback.ranking.length < 20) {
      issues.push(`ranking too short (${(feedback.ranking || '').length} chars)`);
    }
    
    const scoreValues = (feedback.scores || []).map(s => s.score);
    const allSameScore = scoreValues.length > 1 && scoreValues.every(s => s === scoreValues[0]);
    if (allSameScore) {
      issues.push(`all scores identical (${scoreValues[0]})`);
    }
    
    if (issues.length > 0) {
      return { isValid: false, reason: issues.join('; ') };
    }
    return { isValid: true, reason: 'OK' };
  }

  async generateFeedback(
    scenario: RoleplayScenario | string, 
    messages: ConversationMessage[], 
    persona: ScenarioPersona,
    conversation?: Partial<import("@shared/schema").Conversation>,
    evaluationCriteria?: EvaluationCriteriaWithDimensions,
    language: SupportedLanguage = 'ko'
  ): Promise<DetailedFeedback> {
    console.log(`🔥 Optimized feedback generation... (language: ${language})`, evaluationCriteria ? `(Criteria: ${evaluationCriteria.name})` : "(Default criteria)");
    console.log(`📊 Feedback semaphore: ${feedbackSemaphore.active} active, ${feedbackSemaphore.pending} queued`);

    return feedbackSemaphore.run(() => this._generateFeedbackInner(scenario, messages, persona, conversation, evaluationCriteria, language));
  }

  private async _generateFeedbackInner(
    scenario: RoleplayScenario | string,
    messages: ConversationMessage[],
    persona: ScenarioPersona,
    conversation?: Partial<import("@shared/schema").Conversation>,
    evaluationCriteria?: EvaluationCriteriaWithDimensions,
    language: SupportedLanguage = 'ko'
  ): Promise<DetailedFeedback> {
    const startTime = Date.now();

    const maxRetries = 2;
    let lastFeedback: DetailedFeedback | null = null;
    let lastReason = '';
    let hasSameScoreFailure = false;

    // Pre-fetch few-shot examples once before retry loop
    let fewShotSection = '';
    try {
      const dimensions = evaluationCriteria?.dimensions ?? [];
      const fewShotParts = await Promise.all(
        dimensions.map(async (dim) => {
          const examples = await storage.getActiveFewShotExamplesByDimension((dim as any).id);
          if (examples.length === 0) return null;
          const exampleText = examples.map((ex, i) => {
            const lines = [`  예시 ${i + 1} (점수: ${ex.score}/10)`];
            if (ex.context) lines.push(`  [상황] ${ex.context}`);
            lines.push(`  [대화]\n${ex.transcript.split('\n').map((l: string) => `    ${l}`).join('\n')}`);
            lines.push(`  [채점 근거] ${ex.rationale}`);
            return lines.join('\n');
          }).join('\n\n');
          return `**${dim.name}** 퓨샷 채점 예시:\n${exampleText}`;
        })
      );
      const validParts = fewShotParts.filter(Boolean) as string[];
      if (validParts.length > 0) {
        fewShotSection = '\n\n**📚 퓨샷 채점 예시** (아래 예시를 참고하여 일관성 있게 채점하세요):\n' + validParts.join('\n\n');
      }
    } catch {
      // Non-fatal: skip few-shot injection on error
    }

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const feedbackPrompt = this.buildCompactFeedbackPrompt(scenario, messages, persona, conversation, evaluationCriteria, language, hasSameScoreFailure, fewShotSection);

        // Feedback quality retries are owned by this outer loop. Do not nest
        // transport retries here, which can multiply one report into 12 calls.
        const response = await this.genAI.models.generateContent({
          model: this.model,
          config: {
            responseMimeType: "application/json",
            maxOutputTokens: 16384,
            temperature: attempt === 0 ? 0.5 : 0.7
          },
          contents: [
            { role: "user", parts: [{ text: feedbackPrompt }] }
          ],
        });

        const totalTime = Date.now() - startTime;
        console.log(`✓ Optimized feedback attempt ${attempt + 1} completed in ${totalTime}ms`);

        const responseText = this.extractResponseText(response);
        console.log(`📝 Feedback response attempt ${attempt + 1} (length=${responseText.length})`);
        
        const tokens = extractGeminiTokens(response);
        trackUsage({
          feature: 'feedback',
          model: getModelPricingKey(this.model),
          provider: 'gemini',
          promptTokens: tokens.promptTokens,
          completionTokens: tokens.completionTokens,
          durationMs: totalTime,
          tokensEstimated: tokens.promptTokens === 0 && tokens.completionTokens === 0,
        });
        
        const scenarioObj = typeof scenario === 'object' ? scenario : null;
        // 실제 대화 시간(초) 계산 — messages의 timestamp 기반
        const geminiMsgTimestamps = messages
          .map(m => (m as any).timestamp ? new Date((m as any).timestamp).getTime() : 0)
          .filter(t => t > 0);
        const geminiActualDurationSeconds: number | undefined = geminiMsgTimestamps.length >= 2
          ? Math.floor((Math.max(...geminiMsgTimestamps) - Math.min(...geminiMsgTimestamps)) / 1000)
          : undefined;
        const feedback = this.parseFeedbackResponse(
          responseText,
          messages,
          conversation,
          evaluationCriteria,
          scenarioObj?.targetTurns ?? undefined,
          scenarioObj?.minValidTurns ?? undefined,
          geminiActualDurationSeconds,
          scenarioObj?.targetDurationMinutes ?? undefined
        );
        
        const validation = this.validateFeedbackQuality(feedback);
        if (validation.isValid) {
          if (attempt > 0) {
            console.log(`✅ Feedback quality validated on attempt ${attempt + 1}`);
          }
          return feedback;
        }
        
        console.warn(`⚠️ Feedback quality check failed (attempt ${attempt + 1}/${maxRetries + 1}): ${validation.reason}`);
        lastFeedback = feedback;
        lastReason = validation.reason;

        if (validation.reason.includes('all scores identical')) {
          hasSameScoreFailure = true;
        }
        
        if (attempt < maxRetries) {
          console.log(`🔄 Retrying feedback generation (attempt ${attempt + 2})...`);
        }

      } catch (error) {
        console.error(`Optimized feedback error (attempt ${attempt + 1}):`, error);
        if (attempt >= maxRetries) {
          return this.getFallbackFeedback(evaluationCriteria);
        }
      }
    }
    
    console.warn(`⚠️ Using best available feedback after ${maxRetries + 1} attempts. Issues: ${lastReason}. Returning last AI-generated result without score manipulation.`);
    return lastFeedback || this.getFallbackFeedback(evaluationCriteria);
  }

  private buildCompactFeedbackPrompt(scenario: RoleplayScenario | string, messages: ConversationMessage[], persona: ScenarioPersona, conversation?: Partial<import("@shared/schema").Conversation>, evaluationCriteria?: EvaluationCriteriaWithDimensions, language: SupportedLanguage = 'ko', hasSameScoreFailure: boolean = false, fewShotSection: string = ''): string {
    const languageInstruction = LANGUAGE_INSTRUCTIONS[language] || LANGUAGE_INSTRUCTIONS.ko;
    const voiceMode = isVoiceMode(conversation);

    // 사용자 메시지만 필터링하여 평가 대상으로 설정
    const rawUserMessages = messages.filter(msg => msg.sender === 'user');
    // 음성 모드: 명백한 노이즈/잡음 메시지 제거 후 평가
    const userMessages = voiceMode ? filterVoiceNoise(rawUserMessages) : rawUserMessages;
    
    // ─── 시나리오 컨텍스트 (페르소나 입장/목표/협상범위) ────────────────
    const personaStance    = (persona as any).stance    || '';
    const personaGoal      = (persona as any).goal      || '';
    const personaTradeoff  = (persona as any).tradeoff  || '';
    const personaExp       = (persona as any).experience || '';
    const personaDept      = (persona as any).department || '';

    // AI 감정 변화 추이 분석
    const aiMessages = messages.filter(msg => msg.sender === 'ai' && msg.emotion);
    const emotionTimeline = aiMessages.map((msg, idx) => {
      const turnLabel = `턴${idx + 1}`;
      return `${turnLabel}: ${msg.emotion}${msg.emotionReason ? ` (${msg.emotionReason})` : ''}`;
    });
    const startEmotion = aiMessages[0]?.emotion || '';
    const endEmotion   = aiMessages[aiMessages.length - 1]?.emotion || '';
    const negativeEmotions = ['분노', '실망', '불안', '피로', '당혹'];
    const positiveEmotions = ['기쁨', '호기심'];
    const endIsNegative = negativeEmotions.some(e => endEmotion.includes(e));
    const endIsPositive = positiveEmotions.some(e => endEmotion.includes(e));
    const emotionTrend = endIsNegative ? '부정적으로 마무리' : endIsPositive ? '긍정적으로 마무리' : '중립적으로 마무리';

    const scenarioContextSection = [
      personaStance   ? `- AI 페르소나의 입장: ${personaStance}` : '',
      personaGoal     ? `- AI 페르소나의 목표: ${personaGoal}` : '',
      personaTradeoff ? `- 협상/타협 가능 범위: ${personaTradeoff}` : '',
      personaDept     ? `- 소속: ${personaDept}` : '',
      personaExp      ? `- 경력: ${personaExp}` : '',
    ].filter(Boolean).join('\n');

    const emotionSection = emotionTimeline.length > 0
      ? `AI 페르소나 감정 변화 (${emotionTimeline.length}턴): ${emotionTimeline.join(' → ')}\n전반적 결과: ${startEmotion || '?'} → ${endEmotion || '?'} (${emotionTrend})`
      : '';
    // ──────────────────────────────────────────────────────────────────────

    // 전체 대화 맥락 (AI 응답 포함) - 참고용으로만 사용
    const fullConversationContext = messages.map((msg, idx) => {
      const interruptedMarker = msg.interrupted ? ' [중단됨]' : '';
      const emotionTag = msg.sender === 'ai' && msg.emotion ? ` [감정: ${msg.emotion}]` : '';
      return `${idx + 1}. ${msg.sender === 'user' ? '사용자' : persona.name}${interruptedMarker}${emotionTag}: ${msg.message}`;
    }).join('\n');
    
    // 사용자 발화만 별도로 표시 (평가 대상)
    const userMessagesText = userMessages.map((msg, idx) => 
      `${idx + 1}. 사용자: ${msg.message}`
    ).join('\n');

    // 비언어적 표현 분석 — 음성 모드에서는 비활성화
    const nonVerbalAnalysis = analyzeNonVerbalPatterns(userMessages, conversation);
    const hasNonVerbalIssues = nonVerbalAnalysis.count > 0;

    // 대화 완성도 계산 (모드별 기준 분리, evaluationEngine 상수 사용)
    const effectiveRatio = calcEffectiveRatio(userMessages, voiceMode);
    const completionPct = Math.round(effectiveRatio * 100);
    const isIncomplete = effectiveRatio < 0.7;
    
    // 말 끊기(Barge-in) 분석
    const bargeInAnalysis = analyzeBargeIn(messages);
    const hasBargeInIssues = bargeInAnalysis.count > 0;

    // 전략 회고가 있는 경우 추가 평가 수행
    const hasStrategyReflection = conversation?.strategyReflection && conversation?.conversationOrder;
    
    let strategySection = '';
    if (hasStrategyReflection && conversation.conversationOrder) {
      strategySection = `

전략적 선택 분석:
피평가자가 선택한 대화 순서: ${conversation.conversationOrder.join(' → ')}
피평가자의 전략 회고: "${conversation.strategyReflection}"

이 전략 선택을 다음 기준으로 평가하세요:
1. 전략적 논리성 (1-10점): 순서 선택이 논리적이고 목표 달성에 효과적인가?
2. 전략적 효과성 (1-10점): 이 순서가 실제로 좋은 결과를 가져올 가능성이 높은가?
3. 전략적 통찰력 (1-10점): 피평가자가 전략적 사고를 잘 보여주는가?

sequenceAnalysis 필드에 다음 형식으로 포함:
{
  "strategicScore": 85,
  "strategicRationale": "전략 점수 이유",
  "sequenceEffectiveness": "순서 선택의 효과성 평가",
  "alternativeApproaches": ["대안적 접근법1", "대안적 접근법2"],
  "strategicInsights": "전략적 통찰"
}`;
    }

    // 동적 평가 기준이 있는 경우 사용, 없으면 기본 기준 사용
    const dimensions = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;
    
    // 평가 기준 설명 생성 (가중치 포함, evaluationPrompt 반영)
    const dimensionsList = dimensions.map((dim, idx) => {
      let line = `${idx + 1}. ${dim.name} (${dim.key}): ${dim.description || dim.name} [가중치: ${dim.weight}%]`;
      if (dim.evaluationPrompt) {
        line += `\n   평가 지침: ${dim.evaluationPrompt}`;
      }
      return line;
    }).join('\n');
    
    // 점수 형식 생성 (동적) - 다양한 예시 점수로 AI의 동일 점수 반환 방지
    const exampleScores = [4, 7, 5, 8, 2, 6, 9, 3, 7, 5];
    const scoresFormat = dimensions.map((dim, idx) => {
      const exampleScore = Math.min(dim.maxScore, Math.max(dim.minScore, exampleScores[idx % exampleScores.length]));
      return `"${dim.key}": ${exampleScore}`;
    }).join(', ');
    
    // 채점 기준 설명 생성 (있는 경우 — 없으면 evaluationEngine의 DEFAULT_10PT_RUBRICS 사용)

    let scoringRubricsSection = '';
    const dimensionsWithRubric = dimensions.filter(dim => dim.scoringRubric && dim.scoringRubric.length > 0);
    if (dimensionsWithRubric.length > 0) {
      scoringRubricsSection = '\n\n**상세 채점 기준**:\n' + dimensionsWithRubric.map(dim => {
        const rubricText = dim.scoringRubric!.map(r => normalizeRubricBand(r)).filter(Boolean).map(r => `  - ${r!.score}점 (${r!.label}): ${r!.description}`).join('\n');
        return `${dim.name} (1-10점):\n${rubricText}`;
      }).join('\n\n');
    } else {
      scoringRubricsSection = DEFAULT_10PT_RUBRICS;
    }

    const sameScoreWarning = hasSameScoreFailure
      ? `🚨 **[재시도 경고 - 동일 점수 오류]**: 이전 응답에서 모든 역량 점수가 동일했습니다. 아래 절차를 반드시 따르세요:

[A단계] 각 역량별로 피평가자 발화에서 "가장 우수한 발화"와 "가장 부족한 발화"를 각각 직접 인용하세요. 인용이 없으면 채점을 시작하지 마세요.
[B단계] 인용한 발화를 역량별 채점 루브릭과 대조하여 독립적으로 점수를 결정하세요.
[C단계] 최고 점수 역량과 최저 점수 역량 사이에 반드시 3점 이상의 차이가 있어야 합니다. 차이가 3점 미만이면 채점을 다시 수행하세요.

이 절차를 따르지 않으면 응답이 무효 처리됩니다. 발화 인용 없이 동일하거나 유사한 점수를 반환하는 것은 절대 금지입니다.\n\n`
      : '';

    return `${sameScoreWarning}**중요**: 아래 평가는 오직 피평가자의 발화만을 대상으로 수행합니다. AI(${persona.name})의 응답은 평가 대상이 아닙니다.
${voiceMode ? '\n⚠️ **음성 대화 전사본 안내**: 이 대화는 실시간 음성 인식(STT)으로 전사된 결과입니다. 배경 소음, 다른 사람의 발화, 전사 오류, 짧은 소리 조각(예: "음", "어", 이상한 외국어 등)이 섞여 있을 수 있습니다. 이러한 노이즈성 텍스트는 피평가자의 실제 발화로 간주하지 말고 평가에서 완전히 무시하세요. 의미있는 발화만을 대상으로 평가하세요.\n' : ''}
**📋 시나리오 컨텍스트 (피평가자가 상대한 AI 페르소나 정보)**:
${scenarioContextSection || '(별도 설정 없음)'}${gameContextPromptSection(scenario)}
${emotionSection ? `\n**🎭 AI 페르소나 감정 변화 기록**:\n${emotionSection}\n→ 이 감정 변화를 통해 피평가자의 대화가 상대방에게 어떤 영향을 미쳤는지 평가하세요. 긍정적 마무리라면 설득·공감 능력을, 부정적 마무리라면 갈등 심화 요인을 분석하세요.` : ''}

**전체 대화 맥락** (참고용, AI 발화에 [감정] 태그 포함):
${fullConversationContext}

**평가 대상 - 피평가자 발화만**:
${userMessagesText}

${hasNonVerbalIssues ? `\n⚠️ 비언어적 표현 감지: ${nonVerbalAnalysis.count}개 발견
${nonVerbalAnalysis.patterns.map(p => `  - ${p}`).join('\n')}
→ 자동 감점: -${nonVerbalAnalysis.penaltyPoints}점 (시스템이 별도 적용)\n` : ''}
${hasBargeInIssues ? `\n🎤 말 끊기(Barge-in) 감지: ${bargeInAnalysis.count}회 발생 (적극적 참여: ${bargeInAnalysis.positiveCount}회 / 경청 부족: ${bargeInAnalysis.negativeCount}회 / 중립: ${bargeInAnalysis.neutralCount}회, AI 발화 대비 비율: ${Math.round(bargeInAnalysis.rate * 100)}%)
대표 사례 (최대 3건):
${bargeInAnalysis.events.slice(0, 3).map((e, i) => `  [${i + 1}] [${e.assessment === 'positive' ? '✅ 적극적 참여' : e.assessment === 'negative' ? '❌ 경청 부족' : '➖ 중립'}] (심각도 ${e.severity}/4) AI: "${e.aiMessage}" → 사용자: "${e.userMessage}" — ${e.reason}`).join('\n')}
→ 시스템 요약: ${bargeInAnalysis.summary}
→ 순 점수 조정: ${bargeInAnalysis.netScoreAdjustment >= 0 ? '+' : ''}${bargeInAnalysis.netScoreAdjustment}점 (시스템이 별도 적용)
→ 피드백 작성 지침: 경청 부족 사례가 있으면 improvements에 구체적 사례를 인용하여 개선 방향을 제시하세요. 적극적 참여 사례는 strengths에 반영하세요.\n` : ''}
${isIncomplete
  ? voiceMode
    ? `\n📉 음성 대화 완성도 부족: 대화량이 부족합니다 — 근거가 없는 역량은 1-3점, 부분적 근거가 있으면 최대 5점, 7점 이상은 명확한 긍정 근거가 있을 때만 허용하세요.
→ 시스템이 완성도 패널티를 별도 적용합니다 (음성 모드 상한 15점). 참여도·적극성 관련 영역은 낮게 평가하세요.\n`
    : `\n📉 대화 완성도 부족: 대화량이 부족합니다 — 근거가 없는 역량은 1-3점, 부분적 근거가 있으면 최대 5점, 7점 이상은 명확한 긍정 근거가 있을 때만 허용하세요.
→ 시스템이 완성도 패널티를 별도 적용합니다. 참여도·적극성 관련 영역은 낮게 평가하세요.\n`
  : voiceMode
    ? `\n✅ 음성 대화 완성도 충분\n`
    : `\n✅ 대화 완성도 충분\n`
}
${strategySection}

**평가 기준**:
- 오직 피평가자의 발화만 평가합니다 (AI 응답은 제외)
${voiceMode
  ? `- 음성 전사본 특성상 "음", "어", "흠" 등 짧은 소리, 외국어 단편, 무의미한 텍스트는 전사 노이즈로 처리하고 감점하지 마세요
- 배경 소음·다른 사람의 말소리가 전사된 텍스트도 피평가자의 발화로 간주하지 마세요
- 실질적인 의사소통 내용(문장 단위의 발화)만을 기준으로 평가하세요`
  : `- 비언어적 표현("...", "음...", "침묵")은 명확성과 설득력 점수를 크게 낮춥니다
- 매우 짧거나 무의미한 응답은 점수를 낮춥니다
- 스킵한 대화는 참여도와 전략적 커뮤니케이션 점수를 낮춥니다`}
- 말 끊기(Barge-in) 평가: AI 질문 중 끊기는 경청 부족, 적극적 발언으로 끊기는 참여도 가점
${scenarioContextSection ? `- **시나리오 목표 달성도**: 위에 제시된 AI 페르소나의 입장·목표·협상 범위를 참고하여, 피평가자가 실제로 원하는 결과(설득, 협의, 합의 등)를 도출해냈는지 평가하세요. 목표 달성 여부를 strengths/improvements에 반드시 언급하세요.` : ''}
${emotionSection ? `- **감정 영향 평가**: AI 페르소나의 감정이 ${emotionTrend}. 이 결과가 피평가자의 대화 방식 때문인지 분석하고, 긍정적 결과면 가점 요인으로, 부정적 결과면 개선 포인트로 피드백에 반영하세요.` : ''}

**평가 영역** (1-10점):
${dimensionsList}
${scoringRubricsSection}${fewShotSection}

**⚠️ 독립 증거 기반 채점 필수 원칙**:
- **[1단계] 각 영역별로 피평가자 발화에서 해당 영역의 증거(긍정/부정)를 먼저 인용하세요.**
- **[2단계] 위 상세 채점 기준과 인용 증거를 대조하여 1-10점 중 가장 적합한 점수를 결정하세요.**
- **[3단계] 5개 영역 중 반드시 최소 3개 이상이 서로 다른 점수여야 합니다. 동일 점수를 부여하는 것은 평가 오류입니다.**
- 관련 발화가 전혀 없는 영역은 1-3점, 부분적 근거가 있으면 4-6점, 명확한 긍정 발화가 있으면 7-8점, 탁월한 역량을 보이면 9-10점
- 예: 공감 표현("그 상황이 힘드셨겠네요")이 있으면 경청&공감 점수를 높이고, 논리적 근거 없이 주장만 하면 설득력 점수를 낮추세요
- 점수 범위(1-10)를 고르게 활용하세요. 5개 영역이 모두 같은 점수이거나 ±1 이내에 몰리는 것은 절대 금지
- 각 평가 영역에 "평가 지침"이 있는 경우, 반드시 해당 지침에 따라 채점하세요
${isIncomplete ? `- **⛔ 대화량 부족 시 추가 원칙**: 근거가 없는 역량은 반드시 1-3점으로 평가하세요. 부분적 근거가 있는 역량은 최대 5점까지만 허용합니다. 7점 이상은 해당 역량을 명확하게 보여주는 긍정적 발화가 존재할 때만 가능합니다. 점수가 모두 비슷하거나 4-6점대에 몰리지 않도록 반드시 차등을 두어야 합니다. 예시 분포: 근거 없음→2점, 미흡→3점, 부분 근거→5점, 명확 근거→7점, 탁월→9점.` : ''}

**🔍 근거 발화(evidence) 필수 출력 원칙**:
- **각 평가 영역마다 반드시 최소 1개 이상의 근거 발화를 evidence 배열에 포함하세요.**
- evidence가 없으면 해당 차원은 시스템이 자동으로 최고 ${NO_EVIDENCE_SCORE_CAP}점으로 제한합니다.
- 각 evidence 항목: turnIndex(대화 턴 번호, 1부터), quote(실제 발화 인용 — 반드시 대화에 실제 존재하는 문장), behaviorObserved(관찰된 구체적 행동), rubricBand(해당 채점 구간 레이블 예: "우수 (8점)"), reason(점수 근거 한 문장)
- **turnIndex는 위 "평가 대상 - 피평가자 발화만" 목록의 번호를 사용하세요.**

**가중치 반영 지침**:
- 종합평가(summary)는 가중치가 높은 영역의 결과를 중심으로 작성하세요
- strengths/improvements도 가중치가 높은 영역을 우선적으로 반영하세요

**📝 콘텐츠 품질 요구사항**:
- **⛔ 절대 금지**: "(사용자1)", "(발화1)", "(사용자 2)", "(발화 3)" 등 번호 참조 표현을 절대 사용하지 마세요. 발화를 인용할 때는 항상 실제 내용을 따옴표로 직접 인용하세요. (예: '충분히 이해합니다'라고 말한 점이 효과적이었습니다)
- **summary**: 3문장 이상으로 대화의 전체적인 흐름, 피평가자의 핵심 강점, 주요 개선 영역을 구체적으로 서술
- **strengths/improvements/nextSteps**: 각각 3개 이상, 각 항목은 대화 내용을 직접 인용하거나 참조하는 구체적 문장 (예: "상대방의 우려사항에 대해 '충분히 이해합니다'라며 공감을 표현한 점이 효과적이었습니다")
- **dimensionFeedback**: 각 영역별로 2문장 이상, 해당 영역에서 피평가자가 보인 구체적 행동과 그 효과를 서술
- **behaviorGuides**: 3개 이상의 상황별 가이드, 각 가이드의 situation/action/example/impact를 이 대화 맥락에 맞게 구체적으로 작성
- **conversationGuides**: 2개 이상의 시나리오별 가이드, goodExample과 badExample은 실제 사용 가능한 구체적 대화문으로 작성
- **developmentPlan**: 단기/중기/장기 각 1개 이상, 이 대화에서 드러난 약점을 기반으로 구체적이고 측정 가능한 목표 설정
- **ranking**: 대화 전체를 종합하여 전문가 관점의 심층 분석 의견을 3문장 이상으로 서술

**중요 언어 지시**: ${languageInstruction}

JSON 형식${hasStrategyReflection ? ' (sequenceAnalysis 포함)' : ''}:
{
  "overallScore": 72,
  "scores": {${scoresFormat}},
  "evidence": {${dimensions.map(d => `"${d.key}": [{"turnIndex": 2, "quote": "실제 발화 인용", "behaviorObserved": "관찰된 행동 설명", "rubricBand": "우수 (8점)", "reason": "이 발화가 이 점수에 기여한 이유"}]`).join(', ')}},
  "dimensionFeedback": {${dimensions.map(d => `"${d.key}": "이 영역에서 피평가자가 보인 구체적 행동과 근거를 2문장 이상 서술"`).join(', ')}},
  "strengths": ["대화 초반 상대방의 입장을 경청하며 '말씀하신 우려사항을 이해합니다'라고 공감을 표현한 점이 신뢰 형성에 효과적이었습니다", "구체적인 데이터를 활용하여 논거를 뒷받침한 점이 설득력을 높였습니다", "상대방의 반론에 감정적으로 대응하지 않고 차분하게 대안을 제시한 점이 인상적이었습니다"],
  "improvements": ["핵심 주장을 먼저 제시하고 근거를 나열하는 두괄식 구조가 부족하여 메시지 전달력이 떨어졌습니다", "상대방의 비언어적 신호(망설임, 침묵)에 대한 대응이 부족하여 대화의 흐름을 놓치는 순간이 있었습니다", "협상의 마무리 단계에서 구체적인 합의 사항을 정리하지 않아 다음 단계가 불명확했습니다"],
  "nextSteps": ["다음 대화에서는 PREP(Point-Reason-Example-Point) 구조를 활용하여 논리적으로 의견을 전달해 보세요", "상대방이 망설이거나 침묵할 때 '혹시 다른 의견이 있으신가요?'와 같은 개방형 질문을 사용해 보세요", "대화 마무리 시 합의된 내용을 요약하고 다음 액션 아이템을 명확히 정리하는 습관을 들이세요"],
  "summary": "이번 대화에서 피평가자는 상대방의 입장에 대한 기본적인 공감 능력을 보여주었으나, 논리적 설득과 전략적 대화 구조화에서 개선이 필요합니다. 특히 핵심 주장의 명확한 전달과 협상 마무리 기술이 부족했습니다. 향후 구조화된 논증 방식과 적극적 경청 기법을 훈련하면 커뮤니케이션 역량이 크게 향상될 것으로 기대됩니다.",
  "ranking": "전반적으로 기본적인 대화 역량은 갖추고 있으나, 직장 내 갈등 상황에서의 전략적 소통 능력이 부족합니다. 공감 능력은 평균 이상이나, 이를 설득력 있는 논거와 결합하는 통합적 커뮤니케이션 역량 개발이 필요합니다. 체계적인 대화 구조화 훈련과 협상 기법 학습을 통해 단기간 내 의미 있는 성장이 가능할 것으로 판단됩니다.",
  "conversationDuration": 10,
  "bargeInAnalysis": {
    "count": 2,
    "positiveCount": 1,
    "negativeCount": 1,
    "neutralCount": 0,
    "rate": 0.2,
    "netScoreAdjustment": 0,
    "summary": "총 2회의 말 끊기가 발생하였으며 긍정·부정이 혼재합니다.",
    "events": [
      {"turnIndex": 2, "aiMessage": "AI 발화 앞부분...", "userMessage": "사용자 반응 발화...", "assessment": "negative", "reason": "AI의 질문이 끝나기 전에 끊어 경청 부족을 나타냄", "severity": 3},
      {"turnIndex": 5, "aiMessage": "AI 발화 앞부분...", "userMessage": "사용자 반응 발화...", "assessment": "positive", "reason": "적극적인 발언으로 대화에 실질적인 내용을 추가함", "severity": 1}
    ]
  },
  "behaviorGuides": [
    {"situation": "상대방이 강하게 반대 의견을 표명할 때", "action": "감정적 반응을 자제하고, 상대방의 핵심 우려사항을 먼저 인정한 후 대안을 제시합니다. 'Yes, and...' 기법을 활용하세요.", "example": "'말씀하신 일정 우려는 충분히 이해합니다. 그 점을 고려하여 단계적 도입 방안을 준비했는데, A단계에서는 기존 방식을 유지하면서 B단계부터 점진적으로 전환하는 것은 어떨까요?'", "impact": "상대방이 자신의 의견이 존중받았다고 느끼게 되어 방어적 태도가 줄어들고, 건설적인 대화로 전환할 수 있습니다. 갈등 해소 확률이 60% 이상 높아집니다."},
    {"situation": "대화가 교착 상태에 빠졌을 때", "action": "공통 목표를 재확인하고, 양측 모두에게 이익이 되는 제3의 대안을 모색합니다. 개방형 질문을 통해 새로운 가능성을 탐색하세요.", "example": "'우리 모두 프로젝트 성공이라는 같은 목표를 갖고 있잖아요. 혹시 두 가지 방안의 장점을 결합할 수 있는 방법이 있을까요?'", "impact": "대립 구도에서 협력 구도로 전환되어 창의적인 해결책을 도출할 가능성이 높아집니다."},
    {"situation": "중요한 정보를 전달해야 할 때", "action": "PREP 구조(Point-Reason-Example-Point)를 활용하여 핵심 메시지를 명확히 전달합니다. 먼저 결론을 말하고, 이유와 사례로 뒷받침하세요.", "example": "'결론적으로 A방안을 추천드립니다(Point). 그 이유는 세 가지입니다(Reason). 첫째, 비용 절감 효과가 20%이며, 둘째, 기존 시스템과의 호환성이 높습니다. 실제로 B팀에서 유사한 방식으로 성공한 사례가 있습니다(Example).'", "impact": "메시지의 명확성이 높아져 의사결정 속도가 빨라지고, 전문성 있는 인상을 줄 수 있습니다."}
  ],
  "conversationGuides": [
    {"scenario": "상대방의 감정이 격해진 갈등 상황", "goodExample": "'팀장님의 우려를 충분히 이해합니다. 일정이 촉박한 상황에서 새로운 방안을 검토하는 것이 부담되실 수 있습니다. 그래서 기존 업무에 영향을 최소화하면서 시범 적용할 수 있는 방법을 생각해 보았습니다.'", "badExample": "'아니요, 그건 아닙니다. 제 방안이 더 효율적이에요. 왜 안 되는지 모르겠습니다.'", "keyPoints": ["상대방의 감정을 먼저 인정", "상대방의 우려사항을 구체적으로 언급", "부담을 줄이는 대안을 함께 제시", "비난이나 반박 대신 이해와 협력의 자세"]},
    {"scenario": "업무 협의에서 합의를 도출해야 할 때", "goodExample": "'지금까지 논의한 내용을 정리하면, 1) 일정은 기존 계획을 유지하되, 2) 리스크가 높은 부분은 추가 검토하기로 했습니다. 다음 주 월요일까지 세부 계획을 공유드리겠습니다. 혹시 추가로 확인하고 싶으신 사항이 있으신가요?'", "badExample": "'네, 알겠습니다. 그럼 그렇게 하겠습니다.' (구체적 합의 내용 없이 마무리)", "keyPoints": ["합의 내용을 구체적으로 요약 정리", "다음 액션 아이템과 기한을 명확히 제시", "상대방의 추가 의견을 확인하는 개방형 질문", "문서화를 통한 합의 내용 공유"]}
  ],
  "developmentPlan": {
    "shortTerm": [{"goal": "구조화된 논증 능력 향상 (1-2주)", "actions": ["모든 의견 제시 시 PREP 구조 사용 연습", "매일 업무 대화에서 핵심 주장을 먼저 말하는 두괄식 연습", "대화 후 자신의 논증 구조를 복기하고 개선점 기록"], "measurable": "업무 대화에서 PREP 구조 사용 비율 80% 이상 달성"}],
    "mediumTerm": [{"goal": "갈등 상황 대응력 강화 (1-2개월)", "actions": ["다양한 갈등 시나리오 롤플레이 월 3회 이상 수행", "상대방의 감정 인식 후 반영적 경청 기법 훈련", "Win-Win 협상 기법 학습 및 실무 적용"], "measurable": "갈등 상황 해결 성공률 70% 이상, 상대방 만족도 향상"}],
    "longTerm": [{"goal": "전략적 커뮤니케이션 리더십 확보 (3-6개월)", "actions": ["팀 회의에서 퍼실리테이터 역할 수행 경험 축적", "부서 간 협업 프로젝트에서 조율자 역할 자발적 수행", "커뮤니케이션 관련 전문 교육 과정 이수"], "measurable": "팀 내 커뮤니케이션 만족도 설문 80점 이상, 부서 간 프로젝트 성공률 향상"}],
    "recommendedResources": ["'어떻게 원하는 것을 얻는가' (스튜어트 다이아몬드) - 협상 기법 서적", "'비폭력 대화' (마셜 로젠버그) - 갈등 해결 커뮤니케이션", "직장인 커뮤니케이션 스킬 온라인 강의 (Coursera, LinkedIn Learning)", "롤플레이 실전 훈련 - 다양한 시나리오 반복 연습"]
  }${hasStrategyReflection ? `,
  "sequenceAnalysis": {
    "strategicScore": 85,
    "strategicRationale": "선택한 대화 순서는 상대방의 입장을 먼저 이해한 후 자신의 주장을 전개하는 전략으로, 관계 형성을 우선시한 점이 효과적이었습니다",
    "sequenceEffectiveness": "초반 공감 형성이 후반 설득력에 긍정적 영향을 미쳤으나, 중반의 논거 제시 타이밍이 다소 늦어 전체적인 대화 흐름에서 주도권을 놓치는 순간이 있었습니다",
    "alternativeApproaches": ["핵심 논거를 먼저 제시한 후 공감으로 보완하는 역순 접근법", "공통 목표를 먼저 설정한 후 세부 논의로 진입하는 프레이밍 기법"],
    "strategicInsights": "전략적 대화 순서 설계 시 상대방의 성격 유형과 상황의 긴급도를 고려하여 공감 우선/논리 우선 접근법을 선택적으로 활용하면 더 효과적입니다"
  }` : ''}
}`;
  }

  /**
   * 피드백 응답 파싱 (동적 평가 기준 지원 + 자동 감점 적용)
   */
  private parseFeedbackResponse(responseText: string, messages: ConversationMessage[], conversation?: Partial<import("@shared/schema").Conversation>, evaluationCriteria?: EvaluationCriteriaWithDimensions, scenarioTargetTurns?: number, scenarioMinValidTurns?: number, actualDurationSeconds?: number, scenarioTargetDurationMinutes?: number): DetailedFeedback {
    try {
      // 빈 응답이나 JSON이 아닌 응답 처리
      if (!responseText || responseText.trim() === '' || responseText === '{}') {
        console.error("Empty or invalid response text received");
        return this.getFallbackFeedback(evaluationCriteria);
      }
      
      // JSON 파싱 시도
      let parsed;
      try {
        parsed = JSON.parse(responseText);
      } catch (parseError) {
        console.error("JSON parse failed, response text:", responseText.substring(0, 1000));
        console.error("Parse error:", parseError);
        
        try {
          console.log("Attempting to fix incomplete JSON...");
          let fixedText = responseText.trim();
          
          if (fixedText.endsWith(',')) {
            fixedText = fixedText.slice(0, -1);
          }
          
          const inString = (() => {
            let inStr = false;
            let escaped = false;
            for (const ch of fixedText) {
              if (escaped) { escaped = false; continue; }
              if (ch === '\\') { escaped = true; continue; }
              if (ch === '"') inStr = !inStr;
            }
            return inStr;
          })();
          
          if (inString) {
            fixedText += '"';
          }
          
          const openBrackets = (fixedText.match(/\[/g) || []).length;
          const closeBrackets = (fixedText.match(/\]/g) || []).length;
          if (openBrackets > closeBrackets) {
            fixedText += ']'.repeat(openBrackets - closeBrackets);
          }
          
          const openBraces = (fixedText.match(/{/g) || []).length;
          const closeBraces = (fixedText.match(/}/g) || []).length;
          if (openBraces > closeBraces) {
            fixedText += '}'.repeat(openBraces - closeBraces);
          }
          
          parsed = JSON.parse(fixedText);
          console.log("✓ JSON fixed successfully");
        } catch (fixError) {
          console.error("JSON fix also failed:", fixError);
          return this.getFallbackFeedback(evaluationCriteria);
        }
      }
      
      const dims = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;

      // 모든 차원의 점수를 사전 초기화 (AI 응답에 누락된 차원은 minScore로 채움)
      const baseScores = getDefaultScores(evaluationCriteria);
      const rawParsedScores = parsed.scores || {};
      const scores: Record<string, number> = { ...baseScores, ...rawParsedScores };

      // evidence 맵 추출 (차원별 근거 발화 배열)
      const evidenceMap: Record<string, { turnIndex: number; quote: string; behaviorObserved: string; rubricBand: string; reason: string }[]> =
        parsed.evidence || {};

      // Snapshot pre-evidence-cap scores so baseScore can be computed accurately
      const preEvidenceCapScores: Record<string, number> = { ...scores };

      // Evidence 기반 점수 상한 적용 (evidence 없는 차원은 NO_EVIDENCE_SCORE_CAP 이하)
      const evidenceCapResult = applyEvidenceScoreCap(scores, evidenceMap, dims);
      const evidenceCappedDimensions = evidenceCapResult.cappedDimensions;
      // scores 객체를 캡 적용된 값으로 업데이트
      for (const key of Object.keys(evidenceCapResult.scores)) {
        scores[key] = evidenceCapResult.scores[key];
      }
      if (evidenceCappedDimensions.length > 0) {
        console.log(`📋 Evidence 캡 적용: ${evidenceCappedDimensions.join(', ')} → 최대 ${NO_EVIDENCE_SCORE_CAP}점`);
      }

      // Pre-evidence-cap base score (used as baseScore in scoreAdjustments so that
      // baseScore - evidencePenalty - noisePenalty - completionPenalty + bargeInAdj == finalScore)
      const preEvidenceCapBaseScore = calculateWeightedOverallScore(preEvidenceCapScores, evaluationCriteria);
      // Post-evidence-cap base score used for further adjustments
      const rawAiBaseScore = calculateWeightedOverallScore(scores, evaluationCriteria);
      let baseOverallScore = rawAiBaseScore;
      
      // ── 최소 유효 턴 수 미달 시 평가 불가 처리 ─────────────────────────
      if (scenarioMinValidTurns !== undefined && scenarioMinValidTurns > 0) {
        const _voiceChk = isVoiceMode(conversation);
        const _rawChk = messages.filter(msg => msg.sender === 'user');
        const _userChk = _voiceChk ? filterVoiceNoise(_rawChk) : _rawChk;
        if (!checkMinValidTurns(_userChk, scenarioMinValidTurns)) {
          console.warn(`⚠️ 대화량 부족: ${_userChk.length}턴 < 최소 ${scenarioMinValidTurns}턴 → 평가 불가 처리`);
          const fallback = this.getFallbackFeedback(evaluationCriteria);
          return {
            ...fallback,
            insufficientConversation: true,
          };
        }
      }
      // ────────────────────────────────────────────────────────────────────

      // ── 대화량 부족 시 개별 역량 점수 캡 적용 ──────────────────────────
      let _scoreCapApplied = false;
      let _scoreCapMaxValue: number | null = null;
      {
        const _voiceMode = isVoiceMode(conversation);
        const _rawUser = messages.filter(msg => msg.sender === 'user');
        const _userMsgs = _voiceMode ? filterVoiceNoise(_rawUser) : _rawUser;
        const _effectiveRatio = calcEffectiveRatio(_userMsgs, _voiceMode, scenarioTargetTurns, actualDurationSeconds, scenarioTargetDurationMinutes);
        const maxScore = getScoreCap(_effectiveRatio);
        if (maxScore !== null) {
          const dims = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;
          for (const dim of dims) {
            if (scores[dim.key] !== undefined && scores[dim.key] > maxScore) {
              console.log(`   - 대화량 캡 적용: ${dim.key} ${scores[dim.key]}점 → ${maxScore}점 (effectiveRatio=${Math.round(_effectiveRatio * 100)}%)`);
              scores[dim.key] = maxScore;
              _scoreCapApplied = true;
              _scoreCapMaxValue = maxScore;
            }
          }
          if (_scoreCapApplied) {
            baseOverallScore = calculateWeightedOverallScore(scores, evaluationCriteria);
          }
        }
      }
      // ────────────────────────────────────────────────────────────────────
      
      // 자동 감점/가점 적용
      const voiceMode = isVoiceMode(conversation);
      const rawUserMessages = messages.filter(msg => msg.sender === 'user');
      const userMessages = voiceMode ? filterVoiceNoise(rawUserMessages) : rawUserMessages;
      const nonVerbalAnalysis = analyzeNonVerbalPatterns(userMessages, conversation);
      const bargeInAnalysis = analyzeBargeIn(messages);
      
      // ── 대화 완성도 패널티 계산 ─────────────────────────────────────────
      const effectiveRatioP = calcEffectiveRatio(userMessages, voiceMode, scenarioTargetTurns, actualDurationSeconds, scenarioTargetDurationMinutes);
      const completionPenalty = calculateCompletionPenalty(effectiveRatioP, voiceMode);
      const expectedTurnsP = scenarioTargetTurns ?? (voiceMode ? EXPECTED_TURNS_VOICE : EXPECTED_TURNS_TEXT);
      // ────────────────────────────────────────────────────────────────────

      // 점수 조정 계산 (음성 모드에서는 비언어적 감점 없음)
      const totalAdjustment = -nonVerbalAnalysis.penaltyPoints + bargeInAnalysis.netScoreAdjustment - completionPenalty;
      const adjustedScore = Math.max(0, Math.min(100, baseOverallScore + totalAdjustment));
      
      // 로깅
      if (totalAdjustment !== 0 || voiceMode) {
        const modeTag = voiceMode
          ? ` [음성: 기준${expectedTurnsP}턴, 실질완성도${Math.round(effectiveRatioP * 100)}%]`
          : '';
        console.log(`📊 점수 자동 조정: ${baseOverallScore} → ${adjustedScore}${modeTag}`);
        if (!voiceMode) console.log(`   - 비언어적 표현 감점: -${nonVerbalAnalysis.penaltyPoints}점 (${nonVerbalAnalysis.count}개)`);
        console.log(`   - 말 끊기 조정: ${bargeInAnalysis.netScoreAdjustment >= 0 ? '+' : ''}${bargeInAnalysis.netScoreAdjustment}점 (${bargeInAnalysis.count}회)`);
        if (completionPenalty > 0) console.log(`   - 완성도 패널티: -${completionPenalty}점 (실질완성도 ${Math.round(effectiveRatioP * 100)}%, 상한 ${voiceMode ? 15 : 25}pt)`);
      }
      
      // 개선사항에 자동 감점 관련 피드백 추가 (음성 모드에서는 노이즈 관련 항목 제외)
      let improvements = parsed.improvements || ["더 구체적인 표현"];
      if (nonVerbalAnalysis.count > 0 && !voiceMode) {
        improvements = [
          `비언어적 표현(${nonVerbalAnalysis.count}개)을 줄이고 명확하게 표현하세요`,
          ...improvements
        ];
      }
      if (bargeInAnalysis.events.filter(c => c.assessment === 'negative').length > 0) {
        improvements = [
          `상대방의 질문에 끝까지 경청한 후 응답하세요`,
          ...improvements
        ];
      }
      if (completionPenalty > 0) {
        const completionMsg = voiceMode
          ? `음성 대화를 더 충분히 진행하면 더 정확한 역량 평가가 가능합니다`
          : `대화를 더 충분히 진행하면 더 정확한 역량 평가가 가능합니다`;
        improvements = [completionMsg, ...improvements];
      }
      
      const dimsForScores = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;
      const evaluationScoreArray: EvaluationScore[] = dimsForScores.map((dim: any) => ({
        category: dim.key,
        name: dim.name,
        score: scores[dim.key] ?? dim.minScore ?? 1,
        feedback: parsed.dimensionFeedback?.[dim.key] || '',
        icon: dim.icon || '📊',
        color: dim.color || 'blue',
        weight: dim.weight ?? 20,
        maxScore: dim.maxScore ?? 10,
        evidence: (() => {
          const raw = Array.isArray(evidenceMap[dim.key]) ? evidenceMap[dim.key] : [];
          const valid = raw.filter(isValidEvidenceItem);
          if (valid.length > 0) return valid;
          return [makeInsufficientEvidenceFallback(evidenceCappedDimensions.includes(dim.key))];
        })(),
        evidenceCapped: evidenceCappedDimensions.includes(dim.key),
        originalScore: evidenceCappedDimensions.includes(dim.key)
          ? (preEvidenceCapScores[dim.key] ?? undefined)
          : undefined,
      }));

      // bargeInAnalysis 폴백: AI가 제공하지 않으면 시스템 계산값으로 채움
      // count/positiveCount/negativeCount/neutralCount는 최종 events 배열 기준으로
      // 재산출해 카드 요약 숫자와 대표 사례 배지가 항상 일치하도록 보장한다.
      const parsedBargeIn = parsed.bargeInAnalysis;
      const finalBargeInAnalysis: import("@shared/schema/types").BargeInAnalysis = (() => {
        if (parsedBargeIn && typeof parsedBargeIn.count === 'number') {
          const finalEvents = Array.isArray(parsedBargeIn.events) && parsedBargeIn.events.length > 0
            ? parsedBargeIn.events
            : bargeInAnalysis.events;
          return {
            count: finalEvents.length,
            positiveCount: finalEvents.filter((e: any) => e.assessment === 'positive').length,
            negativeCount: finalEvents.filter((e: any) => e.assessment === 'negative').length,
            neutralCount: finalEvents.filter((e: any) => e.assessment === 'neutral').length,
            rate: parsedBargeIn.rate ?? bargeInAnalysis.rate,
            netScoreAdjustment: bargeInAnalysis.netScoreAdjustment,
            events: finalEvents,
            summary: parsedBargeIn.summary || bargeInAnalysis.summary,
          };
        }
        return bargeInAnalysis;
      })();

      const feedback: DetailedFeedback = {
        overallScore: adjustedScore,
        scores: evaluationScoreArray,
        dimensionFeedback: parsed.dimensionFeedback || {},
        strengths: parsed.strengths || ["대화 참여"],
        improvements: improvements,
        nextSteps: parsed.nextSteps || ["연습 지속"],
        summary: parsed.summary || "전반적으로 무난한 대화",
        ranking: parsed.ranking || parsed.summary || "전문가 분석을 통한 종합 평가 결과입니다.",
        conversationDuration: parsed.conversationDuration || 10,
        behaviorGuides: parsed.behaviorGuides || this.getDefaultBehaviorGuides(),
        conversationGuides: parsed.conversationGuides || this.getDefaultConversationGuides(),
        developmentPlan: parsed.developmentPlan || this.getDefaultDevelopmentPlan(),
        bargeInAnalysis: finalBargeInAnalysis.count > 0 ? finalBargeInAnalysis : undefined,
        scoreAdjustments: {
          // baseScore is pre-evidence-cap so the identity holds:
          // baseScore - evidencePenalty - noisePenalty - completionPenalty + bargeInAdj == finalScore
          baseScore: preEvidenceCapBaseScore,
          nonVerbalPenalty: voiceMode ? 0 : nonVerbalAnalysis.penaltyPoints,
          noisePenalty: voiceMode ? 0 : nonVerbalAnalysis.penaltyPoints,
          bargeInAdjustment: bargeInAnalysis.netScoreAdjustment,
          completionPenalty: completionPenalty,
          evidencePenalty: evidenceCappedDimensions.length > 0
            ? Math.max(0, preEvidenceCapBaseScore - rawAiBaseScore)
            : 0,
          scoreCap: _scoreCapApplied ? _scoreCapMaxValue : null,
          finalScore: adjustedScore,
          nonVerbalCount: voiceMode ? 0 : nonVerbalAnalysis.count,
          bargeInCount: bargeInAnalysis.count,
          completionRatio: Math.round(effectiveRatioP * 100),
          evidenceCappedDimensions: evidenceCappedDimensions.length > 0 ? evidenceCappedDimensions : undefined,
        },
      };
      
      // 전략 분석이 있는 경우 추가
      if (parsed.sequenceAnalysis && conversation?.strategyReflection) {
        feedback.sequenceAnalysis = parsed.sequenceAnalysis;
      }
      
      // 사용된 평가 기준 정보 추가
      if (evaluationCriteria) {
        feedback.evaluationCriteriaSetId = evaluationCriteria.id;
        feedback.evaluationCriteriaSetName = evaluationCriteria.name;
      }
      
      return this.sanitizeFeedbackText(feedback);
    } catch (error) {
      console.error("Feedback parsing error:", error);
      return this.getFallbackFeedback(evaluationCriteria);
    }
  }

  /**
   * AI가 생성한 피드백 텍스트에서 "(사용자N)", "(발화N)" 등 내부 번호 참조 표현 제거
   */
  private sanitizeFeedbackText(feedback: DetailedFeedback): DetailedFeedback {
    const clean = (text: string): string =>
      text.replace(/\(사용자\s*\d+\)/g, '').replace(/\(발화\s*\d+\)/g, '').replace(/\s{2,}/g, ' ').trim();

    const cleanArr = (arr: string[]): string[] => arr.map(clean);

    return {
      ...feedback,
      summary: clean(feedback.summary || ''),
      ranking: clean(feedback.ranking || ''),
      strengths: cleanArr(feedback.strengths || []),
      improvements: cleanArr(feedback.improvements || []),
      nextSteps: cleanArr(feedback.nextSteps || []),
      dimensionFeedback: Object.fromEntries(
        Object.entries(feedback.dimensionFeedback || {}).map(([k, v]) => [k, clean(v as string)])
      ),
      behaviorGuides: (feedback.behaviorGuides || []).map(g => ({
        ...g,
        situation: clean(g.situation || ''),
        action: clean(g.action || ''),
        example: clean(g.example || ''),
        impact: clean(g.impact || ''),
      })),
      conversationGuides: (feedback.conversationGuides || []).map(g => ({
        ...g,
        scenario: clean(g.scenario || ''),
        goodExample: clean(g.goodExample || ''),
        badExample: clean(g.badExample || ''),
        keyPoints: cleanArr(g.keyPoints || []),
      })),
      developmentPlan: feedback.developmentPlan ? {
        shortTerm: (feedback.developmentPlan.shortTerm || []).map(p => ({
          ...p,
          goal: clean(p.goal || ''),
          actions: cleanArr(p.actions || []),
          measurable: clean(p.measurable || ''),
        })),
        mediumTerm: (feedback.developmentPlan.mediumTerm || []).map(p => ({
          ...p,
          goal: clean(p.goal || ''),
          actions: cleanArr(p.actions || []),
          measurable: clean(p.measurable || ''),
        })),
        longTerm: (feedback.developmentPlan.longTerm || []).map(p => ({
          ...p,
          goal: clean(p.goal || ''),
          actions: cleanArr(p.actions || []),
          measurable: clean(p.measurable || ''),
        })),
        recommendedResources: cleanArr(feedback.developmentPlan.recommendedResources || []),
      } : feedback.developmentPlan,
    };
  }

  /**
   * 기본 행동가이드
   */
  private getDefaultBehaviorGuides() {
    return [
      {
        situation: "회의나 대화에서 의견 제시 시",
        action: "논리적 근거와 함께 구체적인 사례를 들어 설명하기",
        example: "'이 방법을 제안하는 이유는 A, B, C입니다. 지난번 유사한 프로젝트에서...'",
        impact: "설득력 있는 커뮤니케이션으로 동의 확보"
      },
      {
        situation: "갈등 상황이나 의견 차이 발생 시",
        action: "상대방의 관점을 먼저 인정하고 공통점 찾기",
        example: "'말씀하신 우려사항을 이해합니다. 우리 모두 품질을 중요시한다는 점에서는 동의하시죠?'",
        impact: "갈등 완화와 협력적 분위기 조성"
      }
    ];
  }

  /**
   * 기본 대화가이드
   */
  private getDefaultConversationGuides() {
    return [
      {
        scenario: "업무 협의 및 의사결정 상황",
        goodExample: "체계적인 논거 제시 → 상대방 의견 청취 → 공통점 확인 → 구체적 해결책 제안",
        badExample: "일방적 주장 → 상대방 의견 무시 → 감정적 대응 → 모호한 결론",
        keyPoints: ["논리적 구조화", "적극적 경청", "공감적 소통", "구체적 제안"]
      }
    ];
  }

  /**
   * 기본 개발계획
   */
  private getDefaultDevelopmentPlan() {
    return {
      shortTerm: [
        {
          goal: "일상 대화에서 논리적 표현 연습",
          actions: ["의견 제시 시 3가지 근거 준비하기", "상대방 말을 요약해서 재확인하기"],
          measurable: "회의에서 발언 빈도 2배 증가"
        }
      ],
      mediumTerm: [
        {
          goal: "갈등 상황에서의 중재 능력 향상",
          actions: ["다양한 관점 이해하기 연습", "감정적 반응 대신 논리적 대응 훈련"],
          measurable: "갈등 해결 성공률 70% 이상"
        }
      ],
      longTerm: [
        {
          goal: "전략적 커뮤니케이션 리더십 개발",
          actions: ["팀 프레젠테이션 기회 확대", "외부 이해관계자와의 협상 경험 쌓기"],
          measurable: "팀 내 커뮤니케이션 만족도 80% 이상"
        }
      ],
      recommendedResources: ["비즈니스 커뮤니케이션 서적", "협상 기법 온라인 강의", "프레젠테이션 스킬 워크샵"]
    };
  }

  /**
   * 폴백 응답
   */
  private getFallbackResponse(persona: ScenarioPersona): { content: string; emotion: string; emotionReason: string } {
    const responses = [
      "현재 상황을 더 자세히 설명해주시겠어요?",
      "그 부분에 대해서는 좀 더 신중하게 접근해야 할 것 같습니다.",
      "말씀하신 내용을 잘 이해했습니다. 다른 관점은 어떠신가요?"
    ];
    
    return {
      content: responses[Math.floor(Math.random() * responses.length)],
      emotion: "중립",
      emotionReason: "시스템 오류로 기본 응답 제공"
    };
  }

  /**
   * 폴백 피드백 (동적 평가 기준 지원)
   */
  private getFallbackFeedback(evaluationCriteria?: EvaluationCriteriaWithDimensions): DetailedFeedback {
    const dimensions = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;
    const rawScores: Record<string, number> = {};
    const baseScores = [2, 4, 3, 6, 2];
    dimensions.forEach((dim, idx) => {
      rawScores[dim.key] = baseScores[idx % baseScores.length];
    });
    const fallbackScores: EvaluationScore[] = dimensions.map((dim, idx) => ({
      category: dim.key,
      name: dim.name,
      score: baseScores[idx % baseScores.length],
      feedback: '',
      icon: (dim as any).icon || '📊',
      color: (dim as any).color || 'blue',
      weight: dim.weight ?? 20,
      maxScore: dim.maxScore ?? 10,
      evidence: [makeInsufficientEvidenceFallback(false)],
      evidenceCapped: false,
    }));
    const feedback: DetailedFeedback = {
      overallScore: calculateWeightedOverallScore(rawScores, evaluationCriteria),
      scores: fallbackScores,
      strengths: ["기본적인 대화 참여"],
      improvements: ["시스템 안정성 확보 후 재평가 필요", "더 많은 대화 기회 필요", "기술적 문제 해결 후 재시도"],
      nextSteps: ["시스템 점검 완료 후 재도전", "안정적인 환경에서 재시도"],
      summary: "시스템 오류로 인해 정확한 평가가 어렵습니다. 기술적 문제 해결 후 다시 시도해주세요.",
      conversationDuration: 10,
      behaviorGuides: this.getDefaultBehaviorGuides(),
      conversationGuides: this.getDefaultConversationGuides(),
      developmentPlan: this.getDefaultDevelopmentPlan()
    };
    
    if (evaluationCriteria) {
      feedback.evaluationCriteriaSetId = evaluationCriteria.id;
      feedback.evaluationCriteriaSetName = evaluationCriteria.name;
    }
    
    return feedback;
  }

  /**
   * Google Generative AI SDK 응답에서 텍스트 추출
   */
  private extractResponseText(response: any): string {
    try {
      // Google Generative AI 새로운 SDK 구조 지원
      if (response.response?.text) {
        return typeof response.response.text === 'function' ? response.response.text() : response.response.text;
      }
      
      // 새로운 SDK에서 .text() 메서드 지원
      if (response.text && typeof response.text === 'function') {
        return response.text();
      }
      
      // 직접 텍스트 속성
      if (response.text && typeof response.text === 'string') {
        return response.text;
      }

      // response.response.text() 시도
      if (response.response && typeof response.response.text === 'function') {
        return response.response.text();
      }
      
      // candidates 구조 확인
      if (response.candidates?.[0]) {
        const candidate = response.candidates[0];
        
        // finishReason이 MAX_TOKENS인 경우에도 부분 응답 추출 시도
        if (candidate.finishReason === 'MAX_TOKENS') {
          console.warn("Response truncated due to MAX_TOKENS, but attempting to use partial response");
          
          // 부분 응답이라도 추출 시도
          if (candidate.content?.parts?.[0]?.text) {
            const partialText = candidate.content.parts[0].text;
            console.log("Extracted partial response:", partialText.substring(0, 100) + "...");
            return partialText;
          }
          
          if (typeof candidate.content === 'string') {
            console.log("Extracted partial string content");
            return candidate.content;
          }
        }
        
        // 정상적인 경우 parts 배열이 있는 경우
        if (candidate.content?.parts?.[0]?.text) {
          return candidate.content.parts[0].text;
        }
        
        // parts가 없고 content가 string인 경우  
        if (typeof candidate.content === 'string') {
          return candidate.content;
        }
      }
      
      // 응답이 없으면 기본 JSON 반환
      console.warn("No valid response found, using fallback");
      return '{"content": "죄송합니다. 잠시 생각할 시간을 주세요.", "emotion": "중립", "emotionReason": "시스템 처리 중"}';
    } catch (error) {
      console.error("Error extracting response text:", error);
      return '{}';
    }
  }

  /**
   * 전략 회고 평가 — Gemini JSON 스키마 출력 기능 활용
   */
  async generateStrategyEvaluation(input: StrategyEvaluationInput): Promise<StrategyReflectionEvaluation> {
    const { strategyReflection, conversationOrder, scenarioInfo, language = 'ko' } = input;
    console.log(`🧠 전략 회고 AI 평가 시작... (모델: ${this.model})`);

    const orderedPersonas = conversationOrder.map((personaId, index) => {
      const persona = scenarioInfo.personas.find(p => p.id === personaId);
      return persona
        ? `${index + 1}. ${persona.name} (${persona.role}, ${persona.department})`
        : `${index + 1}. 알 수 없는 인물`;
    }).join('\n');

    const prompt = `당신은 기업 커뮤니케이션 전문가이자 교육 평가자입니다.
사용자가 역할극 시나리오에서 대화 순서를 선택한 후 작성한 전략 회고를 평가해주세요.

## 시나리오 정보
제목: ${scenarioInfo.title}
상황: ${scenarioInfo.context}
목표: ${scenarioInfo.objectives.join(', ')}

## 등장인물
${scenarioInfo.personas.map(p => `- ${p.name}: ${p.role} (${p.department})`).join('\n')}

## 사용자가 선택한 대화 순서
${orderedPersonas}

## 사용자의 전략 회고
"${strategyReflection}"

## 평가 기준
1. 전략적 사고력 (0-100): 대화 순서 선택의 논리성과 전략적 근거
2. 순서 효과성: 선택한 순서가 목표 달성에 얼마나 효과적인지
3. 대안적 접근법: 다른 효과적인 순서나 전략 제안
4. 전략적 통찰: 사용자의 사고 과정에서 발견된 인사이트

⚠️ 언어 지시 (최우선 적용): ${LANGUAGE_INSTRUCTIONS[language] || LANGUAGE_INSTRUCTIONS.ko}
${language === 'ko' ? '격려적인 톤을 유지하되 구체적인 피드백을 제공하세요.' :
  language === 'en' ? 'Maintain an encouraging tone while providing specific feedback.' :
  language === 'ja' ? '励ましのトーンを保ちながら、具体的なフィードバックを提供してください。' :
  '保持鼓励的语气，同时提供具体的反馈。'}`;

    const isFlash25 = this.model.includes('gemini-2.5-flash') || this.model.includes('gemini-2.5-pro');

    try {
      const response = await this.genAI.models.generateContent({
        model: this.model,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "object",
            properties: {
              strategicScore: { type: "number" },
              strategicRationale: { type: "string" },
              sequenceEffectiveness: { type: "string" },
              alternativeApproaches: { type: "array", items: { type: "string" } },
              strategicInsights: { type: "string" },
              strengths: { type: "array", items: { type: "string" } },
              improvements: { type: "array", items: { type: "string" } }
            },
            required: ["strategicScore", "strategicRationale", "sequenceEffectiveness", "alternativeApproaches", "strategicInsights", "strengths", "improvements"]
          },
          maxOutputTokens: 4000,
          temperature: 0.7,
          ...(isFlash25 ? { thinkingConfig: { thinkingBudget: 0 } } : {})
        },
        contents: [{ role: "user", parts: [{ text: prompt }] }]
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      let responseText: string | undefined;
      for (const part of parts) {
        const text = part?.text;
        if (!text) continue;
        try {
          JSON.parse(text);
          responseText = text;
          break;
        } catch {
          // this part is thinking text or non-JSON; skip it
        }
      }

      if (!responseText) {
        console.error("전략 회고 AI: 유효한 JSON 응답 파트를 찾지 못했습니다.", {
          candidateCount: response.candidates?.length,
          partCount: parts.length,
          finishReason: response.candidates?.[0]?.finishReason
        });
        return this.getDefaultStrategyEvaluation();
      }

      const evaluation = JSON.parse(responseText) as StrategyReflectionEvaluation;
      console.log("✅ 전략 회고 AI 평가 완료:", evaluation.strategicScore);
      return evaluation;
    } catch (error) {
      console.error("전략 회고 AI 평가 오류:", error, {
        model: this.model,
        isFlash25
      });
      return this.getDefaultStrategyEvaluation();
    }
  }

  async generateText(prompt: string, options?: { signal?: AbortSignal }): Promise<string> {
    const isFlash25 = this.model.includes('gemini-2.5-flash') || this.model.includes('gemini-2.5-pro');
    const response = await this.genAI.models.generateContent({
      model: this.model,
      config: {
        abortSignal: options?.signal,
        maxOutputTokens: 4096,
        temperature: 0.3,
        ...(isFlash25 ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      },
      contents: prompt,
    });
    return response.text ?? '';
  }

  private getDefaultStrategyEvaluation(): StrategyReflectionEvaluation {
    return {
      strategicScore: 70,
      strategicRationale: "전략 회고를 작성해 주셔서 감사합니다. 시스템 오류로 인해 상세한 평가를 제공하지 못했습니다.",
      sequenceEffectiveness: "대화 순서 선택에 대한 평가를 수행하지 못했습니다.",
      alternativeApproaches: ["다양한 순서로 대화를 시도해보세요."],
      strategicInsights: "다음에 다시 시도해 주세요.",
      strengths: ["전략 회고를 작성했습니다."],
      improvements: ["더 구체적인 피드백을 위해 다시 시도해 주세요."]
    };
  }
}
