/**
 * 외부 연결(Agent API) 전용 간이 평가.
 * 전체 리포트(역량별 채점·구간별·행동 가이드·전략 분석) 없이
 * 종합 점수와 종합 코멘트만 AI 호출 한 번으로 만든다.
 */
import { GoogleGenAI } from "@google/genai";
import { getModelForFeature } from "./aiServiceFactory";

export interface QuickFeedbackResult { overallScore: number; summary: string; model: string }

type Lang = "ko" | "en" | "ja" | "zh";

const LANG_NAME: Record<Lang, string> = { ko: "한국어", en: "English", ja: "日本語", zh: "中文" };

export function parseQuickFeedback(text: string): { overallScore: number; summary: string } {
  const cleaned = text.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("quick_feedback_unparseable");
  const data = JSON.parse(match[0]);
  const score = typeof data.overallScore === "number" ? data.overallScore : parseFloat(data.overallScore);
  const summary = typeof data.summary === "string" ? data.summary.trim() : "";
  if (!Number.isFinite(score) || !summary) throw new Error("quick_feedback_invalid");
  return { overallScore: Math.max(0, Math.min(100, Math.round(score))), summary: summary.slice(0, 600) };
}

export async function generateQuickFeedback(args: {
  scenario: any;
  messages: Array<{ sender: string; message: string }>;
  persona: any;
  language: Lang;
  rubricName?: string | null;
  dimensionNames?: string[];
}): Promise<QuickFeedbackResult> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("quick_feedback_provider_not_configured");
  const model = await getModelForFeature("feedback");
  const transcript = args.messages
    .map((m) => `${m.sender === "user" ? "USER" : (args.persona?.name ?? "NPC")}: ${String(m.message).slice(0, 600)}`)
    .join("\n")
    .slice(-8000);
  const criteria = args.dimensionNames?.length
    ? `평가 관점: ${args.dimensionNames.join(", ")}${args.rubricName ? ` (${args.rubricName})` : ""}`
    : "평가 관점: 명확성, 경청·공감, 상황 대응, 설득력, 목표 달성";
  const objectives = Array.isArray(args.scenario?.objectives) ? args.scenario.objectives.slice(0, 5).join(" / ") : "";
  const prompt = `당신은 커뮤니케이션 코치입니다. 아래 롤플레이 대화에서 USER의 대화 능력을 평가하세요.
시나리오: ${args.scenario?.title ?? ""}
목표: ${objectives || "(없음)"}
${criteria}

대화:
${transcript}

JSON만 출력하세요(다른 텍스트 금지):
{"overallScore": 0~100 정수, "summary": "종합 평가 코멘트 2~3문장, 잘한 점과 아쉬운 점 포함"}
summary는 ${LANG_NAME[args.language] ?? LANG_NAME.ko}로 작성하세요.`;
  const ai = new GoogleGenAI({ apiKey });
  const result = await ai.models.generateContent({
    model,
    contents: prompt,
    config: { maxOutputTokens: 600, temperature: 0.2 },
  });
  return { ...parseQuickFeedback(result.text || ""), model };
}
