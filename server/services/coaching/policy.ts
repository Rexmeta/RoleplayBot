import type { Observation, Skill } from "../../../shared/skillsCoach";
import type {
  EvaluationScore,
  ConversationMessage,
} from "../../../shared/schema/types";

const templates = {
  explore: [
    "원인 탐색",
    "해결책을 제시하기 전에 구체적인 원인이나 영향을 질문해 보세요.",
    "어떤 요청이 일정에 가장 큰 영향을 줬나요?",
  ],
  confirm: [
    "관점 확인",
    "상대의 주장을 내 말로 요약한 뒤 제대로 이해했는지 확인하세요.",
    "요청이 겹쳐 우선순위를 잡기 어려웠다는 말씀이 맞나요?",
  ],
  agree: [
    "실행 합의",
    "담당자와 기한을 정하고 상대방의 동의를 확인하세요.",
    "제가 금요일까지 일정을 정리하면 월요일에 같이 확인할 수 있을까요?",
  ],
};
export function library(
  config: string | undefined,
  org: string,
  scenario: string,
): Skill[] {
  if (!config || !org || !scenario) return [];
  try {
    const rows = JSON.parse(config);
    if (!Array.isArray(rows)) return [];
    const found = rows.filter((r) => r?.org === org && r.scenario === scenario);
    const keys = new Set<string>();
    return found.map((r) => {
      const key = r.key;
      if (
        typeof key !== "string" ||
        !key.trim() ||
        keys.has(key) ||
        !Object.hasOwn(templates, r.skill) ||
        !(Number.isFinite(r.target) && r.target > 0 && r.target <= 100) ||
        !(Number.isFinite(r.weight) && r.weight > 0)
      )
        throw Error("invalid skill mapping");
      keys.add(key);
      const [name, goal, example] =
        templates[r.skill as keyof typeof templates];
      return { key, name, goal, example, target: r.target, weight: r.weight };
    });
  } catch {
    return [];
  }
}
type Turn = Pick<ConversationMessage, "sender" | "message" | "timestamp">;
export function matchesSource(
  snapshot: Turn[],
  live: {
    sender: string;
    message: string;
    voiceTurnId?: string | null;
    interrupted?: boolean | null;
    ledger?: ConversationMessage["ledger"];
  }[],
  ledger: boolean,
) {
  return (
    snapshot.length > 0 &&
    snapshot.length === live.length &&
    live.every(
      (m, i) =>
        !m.interrupted &&
        !m.voiceTurnId &&
        (m.sender === "ai" || m.sender === "user") &&
        m.sender === snapshot[i]?.sender &&
        m.message === snapshot[i]?.message &&
        !!m.message.trim() &&
        (!ledger ||
          (m.ledger?.mode === "text" &&
            m.ledger.canonicalText === m.message &&
            m.ledger.captureState !== "gap")),
    )
  );
}
export function observe(
  skills: Skill[],
  scores: EvaluationScore[],
  details: EvaluationScore[],
  turns: Turn[],
) {
  const result: Observation[] = [];
  for (const skill of skills) {
    const score = scores.find((s) => s.category === skill.key);
    const detail = details.find((s) => s.category === skill.key);
    if (
      !score ||
      !detail ||
      detail.score !== score.score ||
      !Number.isFinite(score.score) ||
      !score.maxScore ||
      !Number.isFinite(score.maxScore) ||
      score.score < 0 ||
      score.score > score.maxScore
    )
      continue;
    const item: Observation = {
      ...skill,
      score: score.score,
      max: score.maxScore,
      advice: typeof detail.feedback === "string" ? detail.feedback : "",
    };
    const evidence = detail.evidence;
    if (Array.isArray(evidence))
      for (const e of evidence) {
        if (
          e?.isSystemFallback ||
          !Number.isInteger(e?.turnIndex) ||
          e.turnIndex < 0 ||
          typeof e?.quote !== "string" ||
          e.quote.trim().length < 4
        )
          continue;
        const quote = e.quote.trim();
        const hits = turns
          .map((t, i) =>
            t.sender === "user" && t.message.includes(quote) ? i : -1,
          )
          .filter((i) => i >= 0);
        const i = hits[0];
        if (hits.length !== 1 || !i || turns[i - 1].sender !== "ai") continue;
        item.scene = {
          index: i,
          cue: turns[i - 1].message,
          original: turns[i].message,
          quote,
        };
        break;
      }
    result.push(item);
  }
  const priority = (s: Observation) =>
    (s.weight * Math.max(0, s.target - (100 * s.score) / s.max)) / s.target;
  return result.sort((a, b) => priority(b) - priority(a));
}
export function branch(turns: Turn[], index: number, answer: string): Turn[] {
  if (
    !Number.isInteger(index) ||
    index < 1 ||
    turns[index]?.sender !== "user" ||
    turns[index - 1]?.sender !== "ai" ||
    !answer.trim() ||
    answer.length > 1200
  )
    throw Error("Invalid replay");
  return [
    ...turns
      .slice(0, index)
      .map(({ sender, message, timestamp }) => ({
        sender,
        message,
        timestamp,
      })),
    {
      sender: "user",
      message: answer.trim(),
      timestamp: new Date().toISOString(),
    },
  ];
}
