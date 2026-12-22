import { randomUUID } from "node:crypto";
import {
  CULTURE_EXPERIMENT_NOTICE, cultureExperimentSituations,
  type CultureExperimentRequest, type CultureExperimentResult, type ExperimentVariant,
} from "../../../shared/cultureExperiment";
import type { AIModelPolicy, AIServiceInterface, RoleplayScenario, ScenarioPersona } from "../aiService";
import { buildActorCultureLayer } from "./prompt";

export interface ExperimentDependencies {
  signal?: AbortSignal;
  assertActive?: () => Promise<void>;
  policy: AIModelPolicy;
  service?: Pick<AIServiceInterface, "generateStreamingResponse">;
  estimateCost: (model: string, input: number, output: number) => number | null;
}

/** Everything this module itself puts into the model input or a case's response area. */
const RUN_TEXT = {
  ko: {
    responseStyle: "상대방을 존중하며 자연스러운 업무 대화를 한다.",
    goal: "필수 품질과 안전을 지키며 실행 가능한 다음 단계를 제안한다.",
    situationHeading: "[고정 업무 상황]", messageHeading: "[상대방의 발언]", learner: "학습자",
    mock: "[MOCK · 제공자 미호출] 배선/결과 표시 확인용 고정 응답입니다. 문화 행동 차이의 증거가 아닙니다.",
    rateLimited: "제공자 요청 한도 초과. 자동 대체 응답을 사용하지 않았습니다.",
    accessDenied: "제공자 접근 권한 오류.",
    failed: "제공자 호출/스트림 실패. 부분 응답이 있을 수 있으며 과금 여부는 확인이 필요합니다.",
    empty: "제공자가 유효한 대화 본문을 반환하지 않았습니다.",
  },
  en: {
    responseStyle: "Holds a natural work conversation while respecting the other person.",
    goal: "Proposes actionable next steps while protecting essential quality and safety.",
    situationHeading: "[Fixed work situation]", messageHeading: "[What the other person says]", learner: "Learner",
    mock: "[MOCK · provider not called] Fixed response for checking wiring and result display. It is not evidence of cultural behavior differences.",
    rateLimited: "Provider rate limit exceeded. No automatic substitute response was used.",
    accessDenied: "Provider access permission error.",
    failed: "The provider call or stream failed. A partial response may exist; check whether it was charged.",
    empty: "The provider returned no usable dialogue.",
  },
  ja: {
    responseStyle: "相手を尊重し、自然な業務会話をする。",
    goal: "必須の品質と安全を守りながら、実行可能な次の一歩を提案する。",
    situationHeading: "[固定の業務状況]", messageHeading: "[相手の発言]", learner: "学習者",
    mock: "[MOCK · プロバイダー未呼び出し] 接続と結果表示を確認するための固定応答です。文化による行動の違いの証拠ではありません。",
    rateLimited: "プロバイダーのリクエスト上限を超えました。自動の代替応答は使用していません。",
    accessDenied: "プロバイダーのアクセス権限エラーです。",
    failed: "プロバイダーの呼び出しまたはストリームに失敗しました。部分的な応答がある場合があります。課金の有無を確認してください。",
    empty: "プロバイダーが有効な会話本文を返しませんでした。",
  },
  zh: {
    responseStyle: "尊重对方，进行自然的工作对话。",
    goal: "在保证必要质量和安全的前提下，提出可执行的下一步。",
    situationHeading: "[固定工作情境]", messageHeading: "[对方的发言]", learner: "学习者",
    mock: "[MOCK · 未调用提供商] 用于检查连接和结果显示的固定回复，不能作为文化行为差异的证据。",
    rateLimited: "超出提供商请求限额。未使用自动替代回复。",
    accessDenied: "提供商访问权限错误。",
    failed: "提供商调用或流式传输失败。可能存在部分回复，请确认是否已计费。",
    empty: "提供商未返回有效的对话内容。",
  },
};

/** No session creation, simulation scores, evaluator, or feedback/report writes.
 * Uses the same text streaming provider and bound Actor layer as normal chat.
 */
export async function runCultureExperiment(
  request: CultureExperimentRequest,
  variants: ExperimentVariant[],
  deps: ExperimentDependencies,
): Promise<CultureExperimentResult> {
  const startedAt = new Date().toISOString();
  if (request.mode === "provider" && (!request.confirmPaidRun || !deps.service?.generateStreamingResponse))
    throw new Error("Explicit paid-run confirmation and streaming provider are required");
  // Fail before any paid call if ANY bound snapshot is invalid.
  variants.forEach(variant => buildActorCultureLayer({ id: "controlled-actor", culture: variant.culture }));
  const text = RUN_TEXT[request.language];
  const persona: ScenarioPersona = {
    id: "controlled-actor", name: request.fixed.name, role: request.fixed.role,
    personality: request.fixed.personality, responseStyle: text.responseStyle,
    goals: [text.goal],
    background: request.fixed.organization,
  };
  const cases: CultureExperimentResult["cases"] = [];
  for (const situation of cultureExperimentSituations(request.language)) {
    for (let repetition = 1; repetition <= request.repetitions; repetition++) {
      // Rotate order to avoid always sampling OFF first on repeated trials.
      const order = [...variants.slice((repetition - 1) % variants.length), ...variants.slice(0, (repetition - 1) % variants.length)];
      for (const variant of order) {
        deps.signal?.throwIfAborted();
        // Outside the provider-error catch: lease failure stops the entire batch.
        await deps.assertActive?.();
        deps.signal?.throwIfAborted();
        const start = Date.now();
        let raw = "";
        let failure: string | undefined;
        if (request.mode === "mock") {
          raw = text.mock;
        } else {
          const scenario: RoleplayScenario = {
            id: "culture-controlled-comparison", difficulty: 2,
            context: {
              situation: situation.situation,
              playerRole: { position: request.fixed.playerRole, department: request.fixed.organization },
            },
            personas: [Object.assign({}, persona, { culture: variant.culture })],
            personaSwitchMode: "none",
            includePersonaSettings: true,
          };
          try {
            const stream = await deps.service!.generateStreamingResponse!(
              scenario, [], structuredClone(persona),
              `${text.situationHeading}\n${situation.situation}\n${text.messageHeading}\n${situation.userMessage}`,
              request.language, text.learner,
            );
            for await (const chunk of stream) {
              deps.signal?.throwIfAborted();
              raw += chunk;
            }
          } catch (error: any) {
            // Never expose arbitrary SDK messages (which can contain URLs/credentials).
            const status = Number(error?.status);
            failure = status === 429 ? text.rateLimited
              : status === 401 || status === 403 ? text.accessDenied
              : text.failed;
          }
        }
        deps.signal?.throwIfAborted();
        const usageMatches = Array.from(raw.matchAll(/\[USAGE:(\{[^\r\n]*?\})\]/g));
        let usage: { inputTokens: number; outputTokens: number } | null = null;
        try {
          const value = JSON.parse(usageMatches.at(-1)?.[1] ?? "null");
          if (value && [value.inputTokens, value.outputTokens].every(n => Number.isSafeInteger(n) && n >= 0))
            usage = { inputTokens: value.inputTokens, outputTokens: value.outputTokens };
        } catch { /* Usage not reported reliably: keep cost unknown, never zero. */ }
        const content = raw.replace(/\[(?:META|USAGE):\{[^\r\n]*\}\]/g, "").trim();
        if (!content && !failure) failure = text.empty;
        cases.push({
          situationId: situation.id, variantId: variant.id, repetition,
          status: failure ? "failed" : "completed", content,
          ...(failure ? { error: failure } : {}), durationMs: Date.now() - start,
          usage,
          estimatedCostUsd: request.mode === "mock" ? 0
            : usage ? deps.estimateCost(deps.policy.model, usage.inputTokens, usage.outputTokens) : null,
        });
      }
    }
  }
  return {
    id: randomUUID(), startedAt, finishedAt: new Date().toISOString(),
    mode: request.mode, language: request.language, fixed: structuredClone(request.fixed),
    policy: request.mode === "mock" ? { provider: "mock", model: "mock-no-provider" } : { provider: deps.policy.provider, model: deps.policy.model },
    repetitions: request.repetitions, variants: structuredClone(variants), cases,
    notice: CULTURE_EXPERIMENT_NOTICE,
    costNotice: "표시 비용은 보고된 토큰과 로컬 단가표로 계산한 추정치이며 청구액/지출 상한이 아닙니다. 캐시 할인·내부 재시도·실패한 호출 비용은 누락될 수 있습니다. 미보고 사용량/미등록 단가는 알 수 없음으로 표시합니다.",
    knownEstimatedCostUsd: cases.reduce((sum, item) => sum + (item.estimatedCostUsd ?? 0), 0),
    unknownCostCases: cases.filter(item => item.estimatedCostUsd === null).length,
  };
}
