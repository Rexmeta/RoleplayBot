import OpenAI from "openai";
import { personaXPromptSection } from "../personaX/personaXPrompt";
import { gameContextPromptSection } from "../agentGameContext";
import { buildScenarioCultureLayer } from "../cultureMap/prompt";
import type { ConversationMessage, DetailedFeedback, EvaluationScore } from "@shared/schema";
import type { AIServiceInterface, ScenarioPersona, EvaluationCriteriaWithDimensions, SupportedLanguage, RoleplayScenario } from "../aiService";
import { LANGUAGE_INSTRUCTIONS } from "../aiService";
import { trackUsage, extractOpenAITokens, getModelPricingKey } from "../aiUsageTracker";
import { retryWithBackoff, conversationSemaphore, feedbackSemaphore } from "../../utils/concurrency";
import { DEFAULT_DIMENSIONS, calculateWeightedOverallScore, checkMinValidTurns, filterVoiceNoise, calcEffectiveRatio, isVoiceMode, getScoreCap, calculateCompletionPenalty, applyEvidenceScoreCap, NO_EVIDENCE_SCORE_CAP, makeInsufficientEvidenceFallback, isValidEvidenceItem, analyzeBargeIn } from "../evaluationEngine";
import { getSoftClosingInstruction } from "../conversationDifficultyPolicy";
import {
  detectRoleHierarchy,
  buildHierarchySpeechGuide,
  buildDifficultyGuidelines,
  normalizeProfileName,
} from "../conversationContextBuilder";

export class OpenAIProvider implements AIServiceInterface {
  protected client: OpenAI;
  protected model: string;
  protected readonly usageProvider: 'openai' | 'openrouter';
  protected readonly throwOnError: boolean;

  constructor(apiKey: string, model: string = 'gpt-4', options: {
    baseUrl?: string;
    headers?: Record<string, string>;
    usageProvider?: 'openai' | 'openrouter';
    throwOnError?: boolean;
  } = {}) {
    this.client = new OpenAI({ apiKey, ...(options.baseUrl ? { baseURL: options.baseUrl } : {}), defaultHeaders: options.headers });
    this.model = model;
    this.usageProvider = options.usageProvider || 'openai';
    this.throwOnError = options.throwOnError ?? false;
  }

  getModel(): string {
    return this.model;
  }

  setModel(model: string): void {
    if (model?.trim()) this.model = model;
  }

  async generateResponse(
    scenario: RoleplayScenario | string, 
    messages: ConversationMessage[], 
    persona: ScenarioPersona,
    userMessage?: string,
    language: SupportedLanguage = 'ko',
    userName?: string
  ): Promise<{ content: string; emotion: string; emotionReason: string }> {
    buildScenarioCultureLayer(scenario, persona); // Validate before generic API fallbacks.
    const startTime = Date.now();
    const languageInstruction = LANGUAGE_INSTRUCTIONS[language] || LANGUAGE_INSTRUCTIONS.ko;
    
    try {
      const scenarioObj: RoleplayScenario = typeof scenario === 'string' ? {} : scenario;
      const playerRole = scenarioObj.context?.playerRole;
      const playerPosition = playerRole?.position || '';
      const normalizedUserName = normalizeProfileName(userName) || '';
      const userLabel = normalizedUserName
        ? (playerPosition ? `${normalizedUserName}(${playerPosition})` : normalizedUserName)
        : (playerPosition || '사용자');

      const conversationHistory = messages.map(msg => ({
        role: msg.sender === 'user' ? 'user' as const : 'assistant' as const,
        content: `${msg.sender === 'user' ? userLabel : persona.name}: ${msg.message}`
      }));

      const playerRoleSection = playerPosition ? `
상대방(사용자) 역할:
- 당신의 대화 상대방(사용자)은 [${playerPosition}]입니다
- 당신은 ${persona.role}이며, 상대방은 ${playerPosition}입니다. 이 역할 구분은 절대 변하지 않습니다
- 절대로 ${playerPosition}의 역할을 수행하거나 그 입장에서 발언하지 마세요` : '';

      const userNameSection = normalizedUserName ? `
상대방 실명 호칭:
- 대화 상대방의 실제 이름은 [${normalizedUserName}]입니다
- 대화 중 자연스럽게 "${normalizedUserName}님" 또는 "${normalizedUserName}" 등으로 상대방을 호칭하세요
- 역할 직책과 함께 또는 이름만으로 자연스럽게 부르세요` : '';

      // 직위 위계 말투 지시 (conversationContextBuilder 공유 로직)
      const hierarchySpeechGuide = (() => {
        if (!playerPosition || !persona.role) return '';
        const hierarchy = detectRoleHierarchy(persona.role, playerPosition);
        return buildHierarchySpeechGuide(persona.role, playerPosition, hierarchy);
      })();

      // 난이도 지침 (conversationContextBuilder 공유 로직)
      const difficultyGuidelines = buildDifficultyGuidelines(scenarioObj.difficulty, language);

      // 모드 전환 힌트 (음성→텍스트 전환 시)
      const modeTransitionHint = scenarioObj.modeTransitionHint;
      const modeTransitionSection = modeTransitionHint
        ? `\n**【모드 전환 안내 - 이번 응답에만 적용】**: ${modeTransitionHint}\n`
        : '';

      // 소프트 마감 지시: 목표 턴의 80% 도달 시 자연스러운 마무리 유도
      const userTurns = messages.filter(m => m.sender === 'user').length;
      const softClose = scenarioObj.targetTurns
        ? getSoftClosingInstruction(userTurns, scenarioObj.targetTurns, language)
        : null;

      const overridePromptBlock = (scenarioObj as any)._overridePromptBlock || '';
      const systemMessage = {
        role: 'system' as const,
        content: `당신은 ${persona.name}(${persona.role})입니다.${softClose ? `\n\n${softClose}` : ''}

페르소나 설정:
- 성격: ${persona.personality}
- 응답 스타일: ${persona.responseStyle}
- 배경: ${persona.background}
- 목표: ${persona.goals.join(', ')}
${playerRoleSection}
${userNameSection}
${hierarchySpeechGuide}
${modeTransitionSection}
${difficultyGuidelines}
${overridePromptBlock ? `\n${overridePromptBlock}\n` : ''}${gameContextPromptSection(scenarioObj)}${personaXPromptSection(scenarioObj)}
대화 규칙:
1. 주어진 페르소나를 정확히 구현하세요
2. 자연스럽고 현실적인 대화를 유지하세요
3. ${languageInstruction}
4. 50-100단어 내외로 간결하게 응답하세요
5. 상황에 맞는 감정을 표현하세요
6. **절대로 ${userLabel}의 역할을 수행하거나 ${userLabel} 입장에서 발언하지 마세요** - 당신은 오직 ${persona.name}(${persona.role})로서만 발언해야 합니다`
      };

      // 건너뛰기 시 자연스럽게 대화 이어가기
      systemMessage.content += buildScenarioCultureLayer(scenarioObj, persona);
      const userMessageContent = userMessage ? userMessage : "앞서 이야기를 자연스럽게 이어가거나 새로운 주제를 제시해주세요.";

      const response = await conversationSemaphore.run(() =>
        retryWithBackoff(() =>
          this.client.chat.completions.create({
            model: this.model,
            messages: [
              systemMessage,
              ...conversationHistory,
              { role: 'user', content: userMessageContent }
            ],
            max_tokens: 200,
            temperature: 0.8
          }),
          { maxRetries: 2, baseDelayMs: 1000 }
        )
      );

      const totalTime = Date.now() - startTime;
      
      // Track usage asynchronously (fire and forget)
      const tokens = extractOpenAITokens(response);
      trackUsage({
        feature: 'conversation',
        model: getModelPricingKey(this.model),
        provider: this.usageProvider,
        promptTokens: tokens.promptTokens,
        completionTokens: tokens.completionTokens,
        durationMs: totalTime,
        tokensEstimated: tokens.promptTokens === 0 && tokens.completionTokens === 0,
      });

      const content = response.choices[0]?.message?.content || "죄송합니다. 응답을 생성할 수 없습니다.";

      // 감정 분석
      let emotion = "중립";
      let emotionReason = "일반적인 대화 상황";

      if (userMessage) {
        const emotionAnalysis = await this.analyzeEmotion(content, persona, userMessage);
        emotion = emotionAnalysis.emotion;
        emotionReason = emotionAnalysis.reason;
      }

      return { content, emotion, emotionReason };
    } catch (error) {
      console.error("OpenAI API error:", error);
      if (this.throwOnError) {
        throw new Error(`AI provider request failed: ${this.safeErrorMessage(error)}`);
      }
      const fallbackContent = this.getFallbackResponse(persona);
      return { 
        content: fallbackContent, 
        emotion: "중립", 
        emotionReason: "시스템 오류로 기본 응답 제공" 
      };
    }
  }

  async generateStreamingResponse(
    scenario: RoleplayScenario | string,
    messages: ConversationMessage[],
    persona: ScenarioPersona,
    userMessage?: string,
    language: SupportedLanguage = 'ko',
    userName?: string
  ): Promise<AsyncIterable<string>> {
    const startTime = Date.now();
    const languageInstruction = LANGUAGE_INSTRUCTIONS[language] || LANGUAGE_INSTRUCTIONS.ko;
    const scenarioObj: RoleplayScenario = typeof scenario === 'string' ? {} : scenario;
    const playerRole = scenarioObj.context?.playerRole;
    const playerPosition = playerRole?.position || '';
    const normalizedUserName = normalizeProfileName(userName) || '';
    const userLabel = normalizedUserName
      ? (playerPosition ? `${normalizedUserName}(${playerPosition})` : normalizedUserName)
      : (playerPosition || '사용자');

    const conversationHistory = messages.map(msg => ({
      role: msg.sender === 'user' ? 'user' as const : 'assistant' as const,
      content: `${msg.sender === 'user' ? userLabel : persona.name}: ${msg.message}`
    }));

    const userTurns = messages.filter(m => m.sender === 'user').length;
    const softClose = scenarioObj.targetTurns
      ? getSoftClosingInstruction(userTurns, scenarioObj.targetTurns, language)
      : null;
    const difficultyGuidelines = buildDifficultyGuidelines(scenarioObj.difficulty, language);

    const metaInstruction = `대화 내용을 자연스럽게 작성하세요. 모든 내용 작성 후, 반드시 마지막 줄에만 이 마커를 추가하세요 (대화 내용에 절대 포함하지 마세요):\n[META:{"emotion":"기쁨|슬픔|분노|놀람|중립|호기심|불안|피로|실망|당혹","emotionReason":"감정이유","complete":false}]\n대화를 마무리해야 할 경우 complete를 true로 설정하세요.`;

    const systemContent = `당신은 ${persona.name}(${persona.role})입니다.${softClose ? `\n\n${softClose}` : ''}

페르소나 설정:
- 성격: ${persona.personality}
- 응답 스타일: ${persona.responseStyle}
- 배경: ${persona.background}
- 목표: ${persona.goals.join(', ')}
${difficultyGuidelines}

대화 규칙:
1. 주어진 페르소나를 정확히 구현하세요
2. 자연스럽고 현실적인 대화를 유지하세요
3. ${languageInstruction}
4. 50-100단어 내외로 간결하게 응답하세요
5. 상황에 맞는 감정을 표현하세요
6. **절대로 ${userLabel}의 역할을 수행하거나 ${userLabel} 입장에서 발언하지 마세요**

${(scenarioObj as any)._overridePromptBlock || ''}${gameContextPromptSection(scenarioObj)}${personaXPromptSection(scenarioObj)}
${metaInstruction}`;

    const userMessageContent = userMessage || '앞서 이야기를 자연스럽게 이어가거나 새로운 주제를 제시해주세요.';

    let stream: any;
    try {
      stream = await conversationSemaphore.run(() =>
        retryWithBackoff(() =>
          this.client.chat.completions.create({
            model: this.model,
            messages: [
              { role: 'system', content: systemContent + buildScenarioCultureLayer(scenarioObj, persona) },
              ...conversationHistory,
              { role: 'user', content: userMessageContent }
            ],
            max_tokens: 300,
            temperature: 0.8,
            stream: true,
            stream_options: { include_usage: true },
          }),
          { maxRetries: 2, baseDelayMs: 1000 }
        )
      );
    } catch (error) {
      if (this.throwOnError) throw new Error(`AI provider streaming request failed: ${this.safeErrorMessage(error)}`);
      throw error;
    }
    const usageModel = getModelPricingKey(this.model);
    const usageProvider = this.usageProvider;

    async function* generate(): AsyncGenerator<string> {
      let inputTokens = 0;
      let outputTokens = 0;
      for await (const chunk of stream) {
        const text = chunk.choices[0]?.delta?.content;
        if (text) yield text;
        if ((chunk as any).usage) {
          inputTokens = (chunk as any).usage.prompt_tokens ?? 0;
          outputTokens = (chunk as any).usage.completion_tokens ?? 0;
        }
      }
      if (inputTokens > 0 || outputTokens > 0) {
        trackUsage({
          feature: 'conversation',
          model: usageModel,
          provider: usageProvider,
          promptTokens: inputTokens,
          completionTokens: outputTokens,
          durationMs: Date.now() - startTime,
          tokensEstimated: false,
        });
        yield `[USAGE:${JSON.stringify({ inputTokens, outputTokens })}]`;
      }
    }
    return generate();
  }

  private async analyzeEmotion(
    response: string, 
    persona: ScenarioPersona, 
    userMessage: string
  ): Promise<{ emotion: string; reason: string }> {
    try {
      const emotionPrompt = `다음 대화에서 ${persona.name}의 감정 상태를 분석하세요.

${persona.name}의 성격: ${persona.personality}
사용자 메시지: "${userMessage}"
${persona.name}의 응답: "${response}"

다음 중 하나의 감정으로 분류하고 이유를 설명하세요:
- 기쁨: 만족, 즐거움, 긍정적 반응
- 슬픔: 실망, 우울, 부정적 감정
- 분노: 화남, 짜증, 불만
- 놀람: 의외, 당황, 예상치 못한 반응
- 중립: 평상심, 차분함, 일반적 상태

JSON 형식으로 응답하세요: {"emotion": "감정", "reason": "감정을 느끼는 이유"}`;

      const emotionResponse = await this.client.chat.completions.create({
        model: this.model,
        messages: [{ role: 'user', content: emotionPrompt }],
        response_format: { type: "json_object" },
        temperature: 0.3
      });

      const emotionData = JSON.parse(emotionResponse.choices[0]?.message?.content || '{"emotion": "중립", "reason": "분석 불가"}');
      return {
        emotion: emotionData.emotion || "중립",
        reason: emotionData.reason || "감정 분석 실패"
      };
    } catch (error) {
      console.error("Emotion analysis error:", error);
      return { emotion: "중립", reason: "감정 분석 오류" };
    }
  }

  private validateFeedbackQuality(feedback: DetailedFeedback): { isValid: boolean; reason: string } {
    const issues: string[] = [];
    if ((feedback.summary || '').length < 30) issues.push(`summary too short`);
    if (!feedback.dimensionFeedback || Object.keys(feedback.dimensionFeedback).length === 0) issues.push('missing dimensionFeedback');
    if (!feedback.strengths || feedback.strengths.length < 2) issues.push('insufficient strengths');
    if (!feedback.ranking || feedback.ranking.length < 20) issues.push('ranking too short');
    const scoreValues = (feedback.scores || []).map(s => s.score);
    if (scoreValues.length > 1 && scoreValues.every(s => s === scoreValues[0])) issues.push('all scores identical');
    return issues.length > 0 ? { isValid: false, reason: issues.join('; ') } : { isValid: true, reason: 'OK' };
  }

  async generateFeedback(
    scenario: RoleplayScenario | string, 
    messages: ConversationMessage[], 
    persona: ScenarioPersona,
    conversation?: any,
    evaluationCriteria?: EvaluationCriteriaWithDimensions,
    language: SupportedLanguage = 'ko'
  ): Promise<DetailedFeedback> {
    console.log(`📊 Feedback semaphore: ${feedbackSemaphore.active} active, ${feedbackSemaphore.pending} queued`);

    return feedbackSemaphore.run(() => this._generateFeedbackInner(scenario, messages, persona, conversation, evaluationCriteria, language));
  }

  private async _generateFeedbackInner(
    scenario: RoleplayScenario | string,
    messages: ConversationMessage[],
    persona: ScenarioPersona,
    conversation?: any,
    evaluationCriteria?: EvaluationCriteriaWithDimensions,
    language: SupportedLanguage = 'ko'
  ): Promise<DetailedFeedback> {
    const startTime = Date.now();
    const maxRetries = 2;
    let lastFeedback: DetailedFeedback | null = null;
    let lastReason = '';

    // 시나리오별 목표 설정 추출
    const scenarioObj = typeof scenario === 'string' ? ({} as RoleplayScenario) : scenario;
    const scenarioTargetTurns: number | undefined = typeof scenarioObj.targetTurns === 'number' ? scenarioObj.targetTurns : undefined;
    const scenarioTargetDurationMinutes: number | undefined = typeof scenarioObj.targetDurationMinutes === 'number' ? scenarioObj.targetDurationMinutes : undefined;
    const scenarioMinValidTurns: number | undefined = typeof scenarioObj.minValidTurns === 'number' ? scenarioObj.minValidTurns : undefined;

    // 실제 대화 시간(초) 계산 — messages의 timestamp 기반
    const msgTimestamps = messages
      .map(m => (m as any).timestamp ? new Date((m as any).timestamp).getTime() : 0)
      .filter(t => t > 0);
    const actualDurationSeconds: number | undefined = msgTimestamps.length >= 2
      ? Math.floor((Math.max(...msgTimestamps) - Math.min(...msgTimestamps)) / 1000)
      : undefined;

    // 최소 유효 턴 수 확인 — 미달 시 평가 불가 반환
    const voiceMode = isVoiceMode(conversation);
    const userMessages = voiceMode
      ? filterVoiceNoise(messages.filter(m => m.sender === 'user'))
      : messages.filter(m => m.sender === 'user');
    const minValid = scenarioMinValidTurns ?? 4;
    if (!checkMinValidTurns(userMessages, minValid)) {
      const insufficient: DetailedFeedback = {
        overallScore: 0,
        scores: [],
        strengths: [],
        improvements: [],
        nextSteps: [],
        summary: '',
        ranking: '',
        behaviorGuides: [],
        conversationGuides: [],
        developmentPlan: { shortTerm: [], mediumTerm: [], longTerm: [], recommendedResources: [] },
        insufficientConversation: true,
      };
      return insufficient;
    }

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const conversationText = messages.map(msg => {
          const emotionTag = msg.sender === 'ai' && msg.emotion ? ` [감정: ${msg.emotion}]` : '';
          return `${msg.sender === 'user' ? '사용자' : persona.name}${emotionTag}: ${msg.message}`;
        }).join('\n');

        const bargeInAnalysis = analyzeBargeIn(messages);
        const bargeInSummaryText = bargeInAnalysis.count > 0
          ? `${bargeInAnalysis.count}회 발생 (적극적 참여: ${bargeInAnalysis.positiveCount}회 / 경청 부족: ${bargeInAnalysis.negativeCount}회 / 중립: ${bargeInAnalysis.neutralCount}회, AI 발화 대비 비율: ${Math.round(bargeInAnalysis.rate * 100)}%)\n${bargeInAnalysis.events.slice(0, 3).map((e, i) => `  [${i + 1}] [${e.assessment === 'positive' ? '✅ 적극적 참여' : e.assessment === 'negative' ? '❌ 경청 부족' : '➖ 중립'}] AI: "${e.aiMessage}" → 사용자: "${e.userMessage}" — ${e.reason}`).join('\n')}\n→ 시스템 요약: ${bargeInAnalysis.summary}\n→ 순 점수 조정: ${bargeInAnalysis.netScoreAdjustment >= 0 ? '+' : ''}${bargeInAnalysis.netScoreAdjustment}점 (시스템이 별도 적용)`
          : undefined;

        const feedbackPrompt = this.buildFeedbackPrompt(conversationText, messages, persona, evaluationCriteria, language, bargeInSummaryText, scenarioObj);

        // Feedback quality retries are owned by this outer loop. Keeping
        // transport retries out of it prevents multiplicative provider calls.
        const response = await this.client.chat.completions.create({
          model: this.model,
          messages: [{ role: 'user', content: feedbackPrompt }],
          response_format: { type: "json_object" },
          temperature: attempt === 0 ? 0.3 : 0.5 + (attempt * 0.1),
          max_tokens: 16384
        });

        const totalTime = Date.now() - startTime;
        
        const tokens = extractOpenAITokens(response);
        trackUsage({
          feature: 'feedback',
          model: getModelPricingKey(this.model),
          provider: this.usageProvider,
          promptTokens: tokens.promptTokens,
          completionTokens: tokens.completionTokens,
          durationMs: totalTime,
          tokensEstimated: tokens.promptTokens === 0 && tokens.completionTokens === 0,
        });

        const feedbackData = JSON.parse(response.choices[0]?.message?.content || '{}');
        const feedback = this.parseFeedbackResponse(feedbackData, evaluationCriteria, userMessages, voiceMode, scenarioTargetTurns, actualDurationSeconds, scenarioTargetDurationMinutes, messages);
        
        const validation = this.validateFeedbackQuality(feedback);
        if (validation.isValid) {
          if (attempt > 0) console.log(`✅ OpenAI feedback quality validated on attempt ${attempt + 1}`);
          return feedback;
        }
        
        console.warn(`⚠️ OpenAI feedback quality check failed (attempt ${attempt + 1}): ${validation.reason}`);
        lastFeedback = feedback;
        lastReason = validation.reason;
      } catch (error) {
        console.error(`OpenAI feedback error (attempt ${attempt + 1}):`, error);
        if (this.throwOnError && attempt >= maxRetries) {
          throw new Error(`AI provider feedback request failed: ${this.safeErrorMessage(error)}`);
        }
        if (attempt >= maxRetries) return this.getFallbackFeedback(evaluationCriteria);
      }
    }
    
    console.warn(`⚠️ Using best available OpenAI feedback. Issues: ${lastReason}`);
    return lastFeedback || this.getFallbackFeedback(evaluationCriteria);
  }

  private buildFeedbackPrompt(conversationText: string, messages: ConversationMessage[], persona: ScenarioPersona, evaluationCriteria?: EvaluationCriteriaWithDimensions, language: SupportedLanguage = 'ko', bargeInSummary?: string, scenarioObj?: unknown): string {
    const dimensions = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;
    const criteriaName = evaluationCriteria?.name || '기본 평가 기준';
    const languageInstruction = LANGUAGE_INSTRUCTIONS[language] || LANGUAGE_INSTRUCTIONS.ko;

    // ─── 시나리오 컨텍스트 (페르소나 입장/목표/협상범위) ────────────────
    const personaStance   = (persona as any).stance    || '';
    const personaGoal     = (persona as any).goal      || '';
    const personaTradeoff = (persona as any).tradeoff  || '';
    const personaDept     = (persona as any).department || '';
    const personaExp      = (persona as any).experience || '';

    const scenarioContextLines = [
      personaStance   ? `- AI 페르소나의 입장: ${personaStance}` : '',
      personaGoal     ? `- AI 페르소나의 목표: ${personaGoal}` : '',
      personaTradeoff ? `- 협상/타협 가능 범위: ${personaTradeoff}` : '',
      personaDept     ? `- 소속: ${personaDept}` : '',
      personaExp      ? `- 경력: ${personaExp}` : '',
    ].filter(Boolean).join('\n');

    // AI 감정 변화 추이
    const aiMsgs = messages.filter(msg => msg.sender === 'ai' && msg.emotion);
    const emotionTimeline = aiMsgs.map((msg, idx) => `턴${idx + 1}: ${msg.emotion}`).join(' → ');
    const startEmotion = aiMsgs[0]?.emotion || '';
    const endEmotion   = aiMsgs[aiMsgs.length - 1]?.emotion || '';
    const negativeEmotions = ['분노', '실망', '불안', '피로', '당혹'];
    const positiveEmotions = ['기쁨', '호기심'];
    const endIsNegative = negativeEmotions.some(e => endEmotion.includes(e));
    const endIsPositive = positiveEmotions.some(e => endEmotion.includes(e));
    const emotionTrend = endIsNegative ? '부정적으로 마무리' : endIsPositive ? '긍정적으로 마무리' : '중립적으로 마무리';
    const emotionSection = emotionTimeline
      ? `AI 감정 변화: ${emotionTimeline}\n결과: ${startEmotion} → ${endEmotion} (${emotionTrend})`
      : '';
    // ──────────────────────────────────────────────────────────────────────
    
    // 동적 평가 차원 목록 생성 (가중치 포함)
    const dimensionsList = dimensions.map((dim, idx) => {
      let line = `${idx + 1}. ${dim.name} (${dim.key}): ${dim.description} [${dim.minScore}-${dim.maxScore}점, 가중치: ${dim.weight}%]`;
      if (dim.evaluationPrompt) {
        line += `\n   평가 지침: ${dim.evaluationPrompt}`;
      }
      return line;
    }).join('\n');

    // 동적 scores 구조 생성 - 다양한 예시 점수로 AI의 동일 점수 반환 방지
    const exampleScores = [2, 4, 3, 5, 1, 3, 4, 2, 5, 3];
    const scoresStructure = dimensions.map((dim, idx) => {
      const exampleScore = Math.min(dim.maxScore, Math.max(dim.minScore, exampleScores[idx % exampleScores.length]));
      return `"${dim.key}": ${exampleScore}`;
    }).join(',\n    ');

    const dimensionFeedbackFormat = dimensions.map(d => `"${d.key}": "이 영역에서 피평가자가 보인 구체적 행동과 근거를 2문장 이상 서술"`).join(', ');

    return `당신은 커뮤니케이션 평가 전문가입니다. 아래 대화를 분석하여 상세한 피드백 리포트를 JSON 형식으로 작성해주세요.

## 평가 기준 세트: ${criteriaName}

## 📋 시나리오 컨텍스트 (피평가자가 상대한 AI 페르소나 정보):
${scenarioContextLines || '(별도 설정 없음)'}${gameContextPromptSection(scenarioObj)}
${emotionSection ? `\n## 🎭 AI 페르소나 감정 변화 기록:\n${emotionSection}\n→ 이 감정 변화를 바탕으로 피평가자의 대화가 상대방에게 어떤 영향을 미쳤는지 평가하세요.` : ''}
${bargeInSummary ? `\n## 🎤 말 끊기(Barge-in) 분석:\n${bargeInSummary}\n→ 이 말 끊기 패턴이 경청·공감 역량 평가에 미치는 영향을 반영하세요.` : ''}

## 대화 내용 (AI 발화에 [감정] 태그 포함):
${conversationText}

## 페르소나 정보:
- 이름: ${persona.name}
- 역할: ${persona.role}
- 평가 목표: ${persona.goals.join(', ')}

## 평가 차원 (${dimensions.length}개):
${dimensionsList}

## ⚠️ 독립 평가 필수 원칙:
- **각 평가 차원은 반드시 독립적으로 평가하세요. 모든 차원에 동일한 점수를 부여하는 것은 절대 금지합니다.**
- **반드시 dimensionFeedback에서 각 영역별 구체적 근거(실제 발화 인용)를 먼저 작성한 후, 그 근거를 바탕으로 점수를 결정하세요**
- 피평가자의 각 발화를 분석하여 어떤 차원과 관련되는지 매핑하세요
- 예: 공감 표현이 있으면 경청&공감 점수를 높이고, 논리적 근거 없이 주장만 하면 설득력 점수를 낮추세요
- 점수 범위(1-10)를 고르게 활용하세요. 1점(매우 부족)~10점(탁월)까지 대화 내용에 따라 차등 부여
- 각 평가 차원에 "평가 지침"이 있는 경우, 반드시 해당 지침에 따라 채점하세요

## 🔍 근거 발화(evidence) 필수 출력:
- **각 평가 차원마다 반드시 최소 1개 이상의 근거 발화를 evidence 배열에 포함하세요.**
- evidence가 없으면 해당 차원은 시스템이 자동으로 최고 ${NO_EVIDENCE_SCORE_CAP}점으로 제한합니다.
- 각 항목: turnIndex(발화 번호), quote(실제 발화 인용), behaviorObserved(관찰된 행동), rubricBand(채점 구간 레이블), reason(점수 근거)
${scenarioContextLines ? `- **시나리오 목표 달성도**: 위에 제시된 AI 페르소나의 입장·목표·협상 범위를 참고하여, 피평가자가 실제로 원하는 결과(설득, 협의, 합의 등)를 도출해냈는지 평가하고 strengths/improvements에 반드시 언급하세요.` : ''}
${emotionSection ? `- **감정 영향 평가**: AI 페르소나 감정이 ${emotionTrend}. 이 결과가 피평가자의 대화 방식 때문인지 분석하고, 긍정적 결과면 가점 요인으로, 부정적 결과면 개선 포인트로 피드백에 반영하세요.` : ''}

## 📝 콘텐츠 품질 요구사항:
- **summary**: 3문장 이상으로 대화의 전체적인 흐름, 피평가자의 핵심 강점, 주요 개선 영역을 구체적으로 서술
- **strengths/improvements/nextSteps**: 각각 3개 이상, 각 항목은 대화 내용을 직접 인용하거나 참조하는 구체적 문장
- **dimensionFeedback**: 각 차원별로 2문장 이상, 해당 차원에서 피평가자가 보인 구체적 행동과 그 효과를 서술
- **behaviorGuides**: 3개 이상의 상황별 행동 가이드, 이 대화 맥락에 맞게 구체적으로 작성
- **conversationGuides**: 2개 이상, goodExample과 badExample은 실제 사용 가능한 구체적 대화문으로 작성
- **developmentPlan**: 단기/중기/장기 각 1개 이상, 이 대화에서 드러난 약점을 기반으로 구체적이고 측정 가능한 목표 설정
- **ranking**: 전문가 관점의 심층 분석 의견을 3문장 이상으로 서술

## 가중치 반영 지침:
- 종합평가(summary)는 가중치가 높은 차원의 결과를 중심으로 작성하세요
- strengths/improvements도 가중치가 높은 차원을 우선적으로 반영하세요

**중요**: ${languageInstruction}

JSON 형식으로 응답:
{
  "overallScore": 72,
  "scores": {
    ${scoresStructure}
  },
  "evidence": {${dimensions.map(d => `"${d.key}": [{"turnIndex": 1, "quote": "실제 발화 인용", "behaviorObserved": "관찰된 행동", "rubricBand": "보통 (6점)", "reason": "이 점수에 기여한 이유"}]`).join(', ')}},
  "dimensionFeedback": {${dimensionFeedbackFormat}},
  "strengths": ["대화 초반 상대방의 입장을 경청하며 공감을 표현한 점이 신뢰 형성에 효과적이었습니다", "구체적인 데이터를 활용하여 논거를 뒷받침한 점이 설득력을 높였습니다", "상대방의 반론에 감정적으로 대응하지 않고 차분하게 대안을 제시한 점이 인상적이었습니다"],
  "improvements": ["핵심 주장을 먼저 제시하는 두괄식 구조가 부족하여 메시지 전달력이 떨어졌습니다", "상대방의 비언어적 신호에 대한 대응이 부족하여 대화의 흐름을 놓치는 순간이 있었습니다", "대화 마무리 단계에서 구체적인 합의 사항을 정리하지 않아 다음 단계가 불명확했습니다"],
  "nextSteps": ["PREP 구조를 활용하여 논리적으로 의견을 전달하는 연습을 해보세요", "상대방이 망설일 때 개방형 질문을 사용하는 습관을 들이세요", "대화 마무리 시 합의 내용을 요약하고 다음 액션 아이템을 정리하세요"],
  "summary": "이번 대화에서 피평가자는 기본적인 공감 능력을 보여주었으나, 논리적 설득과 전략적 대화 구조화에서 개선이 필요합니다. 특히 핵심 주장의 명확한 전달과 협상 마무리 기술이 부족했습니다. 구조화된 논증 방식과 적극적 경청 기법을 훈련하면 커뮤니케이션 역량이 크게 향상될 것으로 기대됩니다.",
  "ranking": "전반적으로 기본적인 대화 역량은 갖추고 있으나, 전략적 소통 능력이 부족합니다. 공감 능력은 평균 이상이나, 이를 설득력 있는 논거와 결합하는 통합적 커뮤니케이션 역량 개발이 필요합니다. 체계적인 훈련을 통해 단기간 내 의미 있는 성장이 가능할 것으로 판단됩니다.",
  "behaviorGuides": [
    {"situation": "상대방이 강하게 반대 의견을 표명할 때", "action": "감정적 반응을 자제하고, 상대방의 핵심 우려사항을 먼저 인정한 후 대안을 제시합니다", "example": "'말씀하신 우려는 충분히 이해합니다. 그 점을 고려하여 단계적 도입 방안을 준비했는데 검토해 주시겠습니까?'", "impact": "상대방이 자신의 의견이 존중받았다고 느끼게 되어 방어적 태도가 줄어듭니다"},
    {"situation": "대화가 교착 상태에 빠졌을 때", "action": "공통 목표를 재확인하고 개방형 질문으로 새로운 가능성을 탐색합니다", "example": "'우리 모두 프로젝트 성공이라는 같은 목표를 갖고 있잖아요. 두 가지 방안의 장점을 결합할 수 있을까요?'", "impact": "대립에서 협력 구도로 전환되어 창의적 해결책 도출 가능성이 높아집니다"},
    {"situation": "중요한 정보를 전달해야 할 때", "action": "PREP 구조로 핵심 메시지를 명확히 전달합니다", "example": "'결론적으로 A방안을 추천합니다. 이유는 비용 절감 20%, 호환성 확보이며, B팀에서 성공한 사례가 있습니다.'", "impact": "의사결정 속도가 빨라지고 전문성 있는 인상을 줍니다"}
  ],
  "conversationGuides": [
    {"scenario": "갈등 상황에서의 대화", "goodExample": "'팀장님의 우려를 충분히 이해합니다. 기존 업무에 영향을 최소화하면서 시범 적용할 수 있는 방법을 생각해 보았습니다.'", "badExample": "'아니요, 그건 아닙니다. 제 방안이 더 효율적이에요.'", "keyPoints": ["상대방 감정 인정", "우려사항 구체적 언급", "부담 줄이는 대안 제시", "비난 대신 협력의 자세"]},
    {"scenario": "합의 도출이 필요한 상황", "goodExample": "'지금까지 논의를 정리하면, 1) 일정 유지, 2) 리스크 부분 추가 검토입니다. 다음 주까지 세부 계획을 공유드리겠습니다.'", "badExample": "'네, 알겠습니다. 그럼 그렇게 하죠.' (합의 내용 없이 마무리)", "keyPoints": ["합의 내용 구체적 요약", "액션 아이템과 기한 명시", "추가 의견 확인", "문서화"]}
  ],
  "developmentPlan": {
    "shortTerm": [{"goal": "구조화된 논증 능력 향상 (1-2주)", "actions": ["PREP 구조 사용 연습", "두괄식 의견 전달 훈련", "대화 후 복기 및 개선점 기록"], "measurable": "PREP 구조 사용 비율 80% 이상"}],
    "mediumTerm": [{"goal": "갈등 대응력 강화 (1-2개월)", "actions": ["갈등 시나리오 롤플레이 월 3회", "반영적 경청 기법 훈련", "Win-Win 협상 기법 학습"], "measurable": "갈등 해결 성공률 70% 이상"}],
    "longTerm": [{"goal": "전략적 커뮤니케이션 리더십 (3-6개월)", "actions": ["퍼실리테이터 역할 수행", "부서 간 조율자 역할", "전문 교육 이수"], "measurable": "팀 커뮤니케이션 만족도 80점 이상"}],
    "recommendedResources": ["'어떻게 원하는 것을 얻는가' - 협상 기법 서적", "'비폭력 대화' - 갈등 해결 커뮤니케이션", "커뮤니케이션 스킬 온라인 강의", "롤플레이 실전 훈련 과정"]
  }
}`;
  }

  private parseFeedbackResponse(
    feedbackData: any,
    evaluationCriteria?: EvaluationCriteriaWithDimensions,
    userMessages?: ConversationMessage[],
    voiceMode?: boolean,
    scenarioTargetTurns?: number,
    actualDurationSeconds?: number,
    scenarioTargetDurationMinutes?: number,
    allMessages?: ConversationMessage[]
  ): DetailedFeedback {
    const dimensions = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;

    // 완성도(effectiveRatio) 계산 — 시나리오 목표 기반 정규화 (턴 수 + 내용량 + 시간 비율의 최댓값)
    const effectiveRatio = userMessages && userMessages.length > 0
      ? calcEffectiveRatio(userMessages, voiceMode ?? false, scenarioTargetTurns, actualDurationSeconds, scenarioTargetDurationMinutes)
      : 1.0;

    // 공용 함수로 점수 캡 및 패널티 계산
    const scoreCap = getScoreCap(effectiveRatio);
    const completionPenalty = calculateCompletionPenalty(effectiveRatio, voiceMode ?? false);

    const rawScores: Record<string, number> = {};
    for (const dim of dimensions) {
      const rawScore = feedbackData.scores?.[dim.key];
      const maxAllowed = scoreCap !== null ? Math.min(scoreCap, dim.maxScore) : dim.maxScore;
      rawScores[dim.key] = Math.min(maxAllowed, Math.max(dim.minScore, rawScore || dim.minScore));
    }

    // evidence 맵 추출 및 캡 적용
    const evidenceMap: Record<string, { turnIndex: number; quote: string; behaviorObserved: string; rubricBand: string; reason: string }[]> =
      feedbackData.evidence || {};
    const preEvidenceCapScores = { ...rawScores }; // snapshot before evidence cap
    const evidenceCapResult = applyEvidenceScoreCap(rawScores, evidenceMap, dimensions);
    for (const key of Object.keys(evidenceCapResult.scores)) {
      rawScores[key] = evidenceCapResult.scores[key];
    }
    if (evidenceCapResult.cappedDimensions.length > 0) {
      console.log(`📋 OpenAI Evidence 캡 적용: ${evidenceCapResult.cappedDimensions.join(', ')} → 최대 ${NO_EVIDENCE_SCORE_CAP}점`);
    }

    const evaluationScoreArray: EvaluationScore[] = dimensions.map((dim: any) => ({
      category: dim.key,
      name: dim.name,
      score: rawScores[dim.key] ?? dim.minScore ?? 1,
      feedback: feedbackData.dimensionFeedback?.[dim.key] || '',
      icon: dim.icon || '📊',
      color: dim.color || 'blue',
      weight: dim.weight ?? 20,
      maxScore: dim.maxScore ?? 10,
      evidence: (() => {
        const raw = Array.isArray(evidenceMap[dim.key]) ? evidenceMap[dim.key] : [];
        const valid = raw.filter(isValidEvidenceItem);
        if (valid.length > 0) return valid;
        return [makeInsufficientEvidenceFallback(evidenceCapResult.cappedDimensions.includes(dim.key))];
      })(),
      evidenceCapped: evidenceCapResult.cappedDimensions.includes(dim.key),
      originalScore: evidenceCapResult.cappedDimensions.includes(dim.key)
        ? (preEvidenceCapScores[dim.key] ?? undefined)
        : undefined,
    }));

    // 말 끊기(Barge-in) 분석 — 전체 메시지 목록이 있을 때만 수행
    const bargeInAnalysis = analyzeBargeIn(allMessages ?? []);

    const preEvidenceCapBaseScore = calculateWeightedOverallScore(preEvidenceCapScores, evaluationCriteria);
    const baseOverall = calculateWeightedOverallScore(rawScores, evaluationCriteria); // post-evidence-cap
    const overallScore = Math.max(0, baseOverall - completionPenalty + bargeInAnalysis.netScoreAdjustment);

    if (bargeInAnalysis.count > 0) {
      console.log(`🎤 OpenAI 말 끊기 분석: ${bargeInAnalysis.count}회 (긍정 ${bargeInAnalysis.positiveCount} / 부정 ${bargeInAnalysis.negativeCount} / 중립 ${bargeInAnalysis.neutralCount}), 점수 조정: ${bargeInAnalysis.netScoreAdjustment >= 0 ? '+' : ''}${bargeInAnalysis.netScoreAdjustment}점`);
    }

    let improvements: string[] = feedbackData.improvements || ["더 구체적인 표현", "감정 교감 증진", "논리적 구조화"];
    if (completionPenalty > 0) {
      improvements = ["대화를 더 충분히 진행하면 더 정확한 역량 평가가 가능합니다", ...improvements];
    }
    if (bargeInAnalysis.events.filter(e => e.assessment === 'negative').length > 0) {
      improvements = ["상대방의 발화가 끝날 때까지 기다리는 경청 습관을 기르세요", ...improvements];
    }

    return {
      overallScore,
      scores: evaluationScoreArray,
      dimensionFeedback: feedbackData.dimensionFeedback || {},
      strengths: feedbackData.strengths || ["기본적인 대화 능력", "적절한 언어 사용", "상황 이해도"],
      improvements,
      nextSteps: feedbackData.nextSteps || ["추가 연습 필요", "전문가 피드백 받기", "실무 경험 쌓기"],
      summary: feedbackData.summary || "전반적으로 무난한 대화였습니다. 지속적인 연습을 통해 발전할 수 있습니다.",
      ranking: feedbackData.ranking || feedbackData.summary || "전문가 분석을 통한 종합 평가 결과입니다.",
      behaviorGuides: feedbackData.behaviorGuides || this.generateBehaviorGuides(),
      conversationGuides: feedbackData.conversationGuides || this.generateConversationGuides(),
      developmentPlan: feedbackData.developmentPlan || this.generateDevelopmentPlan(feedbackData.overallScore || 60),
      evaluationCriteriaSetName: evaluationCriteria?.name,
      bargeInAnalysis: (() => {
        if (bargeInAnalysis.count === 0) return undefined;
        // events 배열 기준으로 count/positiveCount/negativeCount/neutralCount를
        // 재산출해 카드 요약 숫자와 대표 사례 배지가 항상 일치하도록 보장한다.
        const evts = bargeInAnalysis.events;
        return {
          ...bargeInAnalysis,
          count: evts.length,
          positiveCount: evts.filter(e => e.assessment === 'positive').length,
          negativeCount: evts.filter(e => e.assessment === 'negative').length,
          neutralCount: evts.filter(e => e.assessment === 'neutral').length,
        };
      })(),
      scoreAdjustments: {
        // baseScore is the pre-evidence-cap weighted score so that:
        // baseScore - evidencePenalty - completionPenalty + bargeInAdj = finalScore
        baseScore: preEvidenceCapBaseScore,
        nonVerbalPenalty: 0,
        noisePenalty: 0,
        bargeInAdjustment: bargeInAnalysis.netScoreAdjustment,
        completionPenalty,
        evidencePenalty: evidenceCapResult.cappedDimensions.length > 0
          ? Math.max(0, preEvidenceCapBaseScore - baseOverall)
          : 0,
        scoreCap: scoreCap,
        finalScore: overallScore,
        nonVerbalCount: 0,
        bargeInCount: bargeInAnalysis.count,
        completionRatio: Math.round(effectiveRatio * 100),
        evidenceCappedDimensions: evidenceCapResult.cappedDimensions.length > 0 ? evidenceCapResult.cappedDimensions : undefined,
      },
    };
  }

  private getFallbackResponse(persona: ScenarioPersona): string {
    const fallbacks = {
      communication: "안녕하세요. 김태훈입니다. 현재 시스템에 문제가 있어 정상적인 응답이 어렵습니다. 잠시 후 다시 시도해주세요.",
      empathy: "죄송해요... 지금 시스템 상태가 좋지 않아서 제대로 대화하기 어려울 것 같아요. 조금 기다려주실 수 있을까요?",
      negotiation: "시스템 연결에 문제가 있습니다. 중요한 협상이니만큼 안정적인 환경에서 다시 진행하는 것이 좋겠습니다.",
      presentation: "기술적인 문제로 인해 현재 정상적인 응답이 어렵습니다. 시스템 복구 후 다시 시도해주세요.",
      feedback: "아... 죄송합니다. 시스템 오류로 제대로 응답드리기 어려운 상황입니다. 잠시 후 다시 말씀해주세요.",
      crisis: "긴급 상황인데 시스템에 문제가 발생했습니다. 빠른 복구를 위해 기술팀에 연락하겠습니다."
    };
    
    return fallbacks[persona.id as keyof typeof fallbacks] || "시스템 오류가 발생했습니다. 잠시 후 다시 시도해주세요.";
  }

  private getFallbackFeedback(evaluationCriteria?: EvaluationCriteriaWithDimensions): DetailedFeedback {
    const dimensions = evaluationCriteria?.dimensions || DEFAULT_DIMENSIONS;
    const rawScores: Record<string, number> = {};
    const baseScores = [2, 4, 3, 6, 2];
    dimensions.forEach((dim, idx) => {
      rawScores[dim.key] = baseScores[idx % baseScores.length];
    });
    const fallbackScores: EvaluationScore[] = dimensions.map((dim: any, idx: number) => ({
      category: dim.key,
      name: dim.name,
      score: baseScores[idx % baseScores.length],
      feedback: '',
      icon: dim.icon || '📊',
      color: dim.color || 'blue',
      weight: dim.weight ?? 20,
      maxScore: dim.maxScore ?? 10,
      evidence: [makeInsufficientEvidenceFallback(false)],
      evidenceCapped: false,
    }));

    return {
      overallScore: calculateWeightedOverallScore(rawScores, evaluationCriteria),
      scores: fallbackScores,
      strengths: ["기본적인 대화 참여"],
      improvements: ["시스템 안정성 확보 후 재평가 필요", "더 많은 대화 기회 필요", "기술적 문제 해결 후 재시도"],
      nextSteps: ["시스템 점검 완료 후 재도전", "안정적인 환경에서 재시도", "기술 지원팀 문의"],
      summary: "시스템 오류로 인해 정확한 평가가 어렵습니다. 기술적 문제 해결 후 다시 시도해주세요.",
      ranking: "시스템 오류로 인해 정확한 평가가 어렵습니다.",
      behaviorGuides: [],
      conversationGuides: [],
      developmentPlan: {
        shortTerm: [],
        mediumTerm: [],
        longTerm: [],
        recommendedResources: []
      },
      evaluationCriteriaSetName: evaluationCriteria?.name
    };
  }

  private generateBehaviorGuides() {
    return [{
      situation: "전문적 대화 상황",
      action: "명확하고 논리적인 의사소통을 지향하세요",
      example: "구체적인 사례와 데이터를 바탕으로 설명드리겠습니다",
      impact: "신뢰성 향상 및 효과적인 의사결정 지원"
    }];
  }

  private generateConversationGuides() {
    return [{
      scenario: "업무 협의 상황",
      goodExample: "사실에 기반한 논리적 설명과 상대방 입장 고려",
      badExample: "일방적 주장이나 감정적 대응",
      keyPoints: ["명확한 의사표현", "상호 존중", "건설적 피드백"]
    }];
  }

  private generateDevelopmentPlan(score: number) {
    return {
      shortTerm: [{
        goal: "커뮤니케이션 기본기 강화",
        actions: ["매일 대화 연습", "피드백 분석", "개선점 실천"],
        measurable: "주 5회 연습, 점수 15% 향상"
      }],
      mediumTerm: [{
        goal: "상황별 대응력 개발",
        actions: ["다양한 시나리오 경험", "전문가 조언", "동료 피드백"],
        measurable: "월 3회 새 시나리오, 성공률 80% 달성"
      }],
      longTerm: [{
        goal: "고급 커뮤니케이션 역량 확보",
        actions: ["전문 교육 이수", "멘토 활동", "리더십 개발"],
        measurable: "6개월 내 전문가 수준 도달"
      }],
      recommendedResources: [
        "커뮤니케이션 심화 과정",
        "비즈니스 대화법 도서",
        "실전 시나리오 훈련",
        "전문가 멘토링"
      ]
    };
  }

  async generateText(prompt: string, options?: { signal?: AbortSignal }): Promise<string> {
    const startTime = Date.now();
    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 4096,
      temperature: 0.3,
    }, { signal: options?.signal });
    const tokens = extractOpenAITokens(response);
    trackUsage({
      feature: 'other',
      model: getModelPricingKey(this.model),
      provider: this.usageProvider,
      promptTokens: tokens.promptTokens,
      completionTokens: tokens.completionTokens,
      durationMs: Date.now() - startTime,
      tokensEstimated: tokens.promptTokens === 0 && tokens.completionTokens === 0,
    });
    return response.choices[0]?.message?.content ?? '';
  }

  protected safeErrorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return message.replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  }
}