import type { SkillHistory } from "./skillsCoach";
export type Axis = "all" | "department" | "grade" | "job";
export type Cell = {
  axis: Axis;
  label: string;
  key: string;
  name: string;
  n: number;
  before: number;
  after: number;
  change: number;
  target: number | null;
  gap: number | null;
  improved: number;
};
export type Impact = {
  id: string;
  title: string;
  start: string;
  end: string;
  beforeFrom: string;
  afterUntil: string;
  cells: Cell[];
  minimum: number;
  finance: null | { cost: number; benefit: number; roi: number };
};

export function developmentSteps(skills: SkillHistory[]) {
  return skills
    .flatMap((s) => {
      const last = s.observations[0];
      if (
        !last ||
        !(last.max > 0) ||
        last.score < 0 ||
        last.score > last.max ||
        !(s.target > 0 && s.weight > 0)
      )
        return [];
      const gap = s.target - (100 * last.score) / last.max;
      if (!(gap > 0)) return [];
      return [
        {
          name: s.name,
          goal: s.goal,
          example: s.example,
          title: s.title,
          runId: last.runId,
          target: s.target,
          gap: Math.ceil(gap * 10) / 10,
          priority: (s.weight * gap) / s.target,
        },
      ];
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3);
}
export function brief(p: Impact) {
  const all = p.cells.filter((c) => c.axis === "all");
  const ranked = all
    .filter((c) => c.gap !== null && c.gap > 0)
    .sort((a, b) => b.gap! - a.gap!);
  const top = ranked[0];
  return [
    p.title + " · 교육 전후 역량 분석",
    "교육 기간 " + p.start + " ~ " + p.end + " (UTC)",
    "비교 기간 " +
      p.beforeFrom +
      " ~ 교육 시작 전 / 교육 종료 후 ~ " +
      p.afterUntil +
      " 미만 (UTC)",
    all.length
      ? "비교 가능 항목 " +
        all.length +
        "개 중 " +
        all.filter((c) => c.change > 0).length +
        "개에서 평균 점수가 상승했습니다."
      : "공개 기준을 충족하는 비교 자료가 없습니다.",
    ...(top
      ? [
          "우선 보완 항목은 " +
            top.name +
            "입니다. 목표까지 " +
            top.gap +
            "점 남았습니다.",
        ]
      : []),
    ...all.map(
      (c) =>
        c.name +
        " · " +
        c.n +
        "명 · " +
        c.before +
        " → " +
        c.after +
        "점 · 목표 " +
        (c.target ?? "미설정"),
    ),
    p.finance
      ? "입력한 과정 전체 비용 " +
        p.finance.cost.toLocaleString("ko-KR") +
        "원 · 추정 편익 " +
        p.finance.benefit.toLocaleString("ko-KR") +
        "원 · 예상 ROI " +
        p.finance.roi +
        "%"
      : "비용 또는 편익 미입력으로 ROI 산출 보류",
    "권한 범위의 이수자 중 동일 조건에서 전후 평가를 마친 사례만 집계했습니다. 점수 변화만으로 교육의 인과효과를 판단할 수 없습니다.",
  ].join("\n");
}
