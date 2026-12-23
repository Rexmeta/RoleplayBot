import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { brief, type Axis, type Impact, type Cell } from "@shared/hrdImpact";
import { authFetchRaw } from "@/lib/authFetch";

const axes: Record<Axis, string> = {
  all: "조직",
  department: "부서",
  grade: "직급",
  job: "직무",
};
const url = "/api/analytics/hr/impact";
type Data = {
  source?: "lms";
  choices: { id: string; title: string; start?: string }[];
  report: Impact | null;
};
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
function download(p: Impact) {
  const text = [
    brief(p),
    "",
    "세부 비교",
    ...p.cells.map((c) =>
      [
        axes[c.axis],
        c.label,
        c.name,
        c.n + "명",
        "사전 " + c.before,
        "사후 " + c.after,
        "변화 " + signed(c.change),
        "향상자 " + c.improved + "%",
        "목표 " + (c.target ?? "미설정"),
      ].join(" · "),
    ),
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff", text], { type: "text/plain;charset=utf-8" }),
  );
  a.download = "HRD-impact-" + p.start.slice(0, 10) + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function HeatCell({ cell: c }: { cell?: Cell }) {
  if (!c) return <td className="p-3 text-center text-slate-500">—</td>;
  const style =
    c.gap === null
      ? "bg-slate-100 text-slate-800"
      : c.gap <= 0
        ? "bg-teal-100 text-teal-950"
        : c.gap >= 10
          ? "bg-orange-200 text-orange-950"
          : "bg-amber-50 text-amber-950";
  return (
    <td className={"rounded-lg p-3 " + style}>
      <div className="flex items-baseline justify-between gap-4">
        <strong className="text-lg">
          {c.before} → {c.after}
        </strong>
        <span>{signed(c.change)}점</span>
      </div>
      <p>
        {c.gap === null
          ? "목표 미설정"
          : "목표 " +
            c.target +
            " · " +
            (c.gap > 0 ? c.gap + "점 부족" : "달성")}
      </p>
      <p className="text-xs">
        {c.n}명 중 {c.improved}% 향상
      </p>
    </td>
  );
}
function Grid({ p }: { p: Impact }) {
  const [axis, setAxis] = useState<Axis>("all");
  const rows = p.cells.filter((x) => x.axis === axis);
  const groups = Array.from(new Set(rows.map((x) => x.label))).sort();
  const skills = Array.from(
    new Map(
      p.cells.filter((x) => x.axis === "all").map((x) => [x.key, x.name]),
    ),
  );
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(axes) as Axis[]).map((a) => (
          <button
            key={a}
            aria-pressed={a === axis}
            className={
              "rounded-full border px-4 py-1.5 " +
              (a === axis ? "bg-teal-800 text-white" : "")
            }
            onClick={() => setAxis(a)}
          >
            {axes[a]}
          </button>
        ))}
      </div>
      {!groups.length ? (
        <p>해당 구분에 공개 가능한 전후 비교 자료가 없습니다.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-2 whitespace-nowrap text-left">
            <caption className="sr-only">
              {axes[axis]}별 역량 점수와 목표 격차
            </caption>
            <thead>
              <tr>
                <th>{axes[axis]}</th>
                {skills.map(([k, n]) => (
                  <th scope="col" key={k}>
                    {n}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g}>
                  <th scope="row">{g}</th>
                  {skills.map(([k]) => (
                    <HeatCell
                      key={k}
                      cell={rows.find((r) => r.label === g && r.key === k)}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        사전 → 사후 · 만점 대비 100점 환산 · 목표 달성은 청록색, 10점 이상
        부족은 주황색입니다. {p.minimum}명 미만 집단과 역산 방지를 위한 일부
        집단은 표시하지 않습니다.
      </p>
      <details>
        <summary className="cursor-pointer font-semibold">
          경영진 요약 보고서
        </summary>
        <p className="my-3 whitespace-pre-line leading-7">{brief(p)}</p>
        <button
          disabled={!p.cells.length}
          className="rounded border px-3 py-2 disabled:opacity-50"
          onClick={() => download(p)}
        >
          집계 보고서 다운로드 (.txt)
        </button>
      </details>
    </>
  );
}

export function ImpactPanel({ reviewer }: { reviewer: string }) {
  const [program, setProgram] = useState("");
  const { data, isError, refetch } = useQuery<Data | null>({
    queryKey: [url, reviewer, program],
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const r = await authFetchRaw(
        program ? url + "?program=" + encodeURIComponent(program) : url,
      );
      if ([403, 404].includes(r.status)) return null;
      if (!r.ok) throw Error();
      return r.json();
    },
  });
  if (isError)
    return <button onClick={() => refetch()}>교육 효과 다시 조회</button>;
  if (!data) return null;
  const p = data.report;
  return (
    <section className="mb-5 space-y-4 rounded-xl border bg-background p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">교육 전후 역량 변화</h3>
        <select
          className="max-w-full rounded border bg-background p-2"
          aria-label="교육 과정"
          value={p?.id ?? ""}
          onChange={(e) => setProgram(e.target.value)}
        >
          {!p && <option value="">과정 선택</option>}
          {data.choices.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
              {x.start && " · " + x.start.slice(0, 10)}
            </option>
          ))}
        </select>
      </div>
      {data.source === "lms" && (
        <p className="text-xs text-muted-foreground">
          LMS 이수 기록 기준 · 이수 정보 정정은 LMS에서 진행하세요.
        </p>
      )}
      {p ? (
        <>
          <p>
            교육 기간 {p.start.slice(0, 10)} ~ {p.end.slice(0, 10)} (UTC) · 이수
            당시 소속 기준 · 권한이 있는 과정 전체
          </p>
          <Grid key={p.id} p={p} />
        </>
      ) : (
        <p>배정된 평가와 연결된 교육 과정이 없습니다.</p>
      )}
    </section>
  );
}
