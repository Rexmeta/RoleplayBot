import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { authFetchRaw } from "@/lib/authFetch";
type Metric = {
  group: string;
  title: string;
  key: string;
  dimension: string;
  version: number | string;
  model: string;
  n: number;
  ccc: number | null;
  mae: number;
  bias: number;
  paired: number;
  humanGap: number | null;
  exact: number | null;
  repeated: number;
  repeatGap: number | null;
};
type Index = {
  items: { id: string; title: string; submitted: boolean }[];
  excluded: number;
  metrics: Metric[];
};
type Review = {
  id: string;
  revision: string;
  title: string;
  dims: {
    key: string;
    name: string;
    minScore: number;
    maxScore: number;
    scoringRubric?:
      | {
          score: number;
          label: string;
          description: string;
          behaviorAnchor?: string;
        }[]
      | null;
  }[];
  turns: { sender: string; message: string }[];
  comparison: null | {
    mine: { score: number; turn: number }[];
    model: string;
    ai: number[];
    aiEvidence: (number | null)[];
    humanCount: number;
    humanMeans: number[];
    repeatScores: number[][];
    remaining: number;
  };
};
const base = "/api/calibration";
const btn = "rounded-md border px-3 py-2 text-sm disabled:opacity-50";
const fmt = (n: number | null) =>
  n == null ? "—" : String(Number(n.toFixed(2)));
async function load<T>(path: string) {
  const response = await authFetchRaw(path);
  if (!response.ok) throw Error();
  return response.json() as Promise<T>;
}
function Summary({ rows }: { rows: Metric[] }) {
  return (
    <div className="space-y-2">
      <h4 className="font-semibold">제출한 사례의 채점 비교</h4>
      <p>
        시나리오·채점 기준·모델별 집계입니다. 차이는 항목별 점수 범위를 100으로
        환산합니다. 평균 편차가 양수면 AI가 전문가 평균보다 높게 채점했습니다.
      </p>
      {!rows.length ? (
        <p>채점을 제출하면 비교 결과가 표시됩니다.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right">
            <thead>
              <tr>
                {[
                  "시나리오 / 기준",
                  "모델",
                  "항목",
                  "사례 수",
                  "AI·전문가 CCC",
                  "평균 절대오차",
                  "평균 편차",
                  "복수 채점 수",
                  "전문가 일치율",
                  "전문가 간 차이",
                  "반복 사례 수",
                  "AI 반복 차이",
                ].map((h) => (
                  <th className="p-2" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.group + r.key} className="border-t">
                  <td className="p-2 text-left">
                    {r.title} · v{r.version} · {r.group.slice(0, 6)}
                  </td>
                  <td>{r.model}</td>
                  <td>{r.dimension}</td>
                  <td>{r.n}</td>
                  <td>{r.ccc == null ? "—" : r.ccc.toFixed(3)}</td>
                  <td>{fmt(r.mae)}</td>
                  <td>{fmt(r.bias)}</td>
                  <td>{r.paired}</td>
                  <td>{r.exact == null ? "—" : fmt(r.exact) + "%"}</td>
                  <td>{fmt(r.humanGap)}</td>
                  <td>{r.repeated}</td>
                  <td>{fmt(r.repeatGap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        CCC는 AI 점수와 전문가 평균의 일치 상관계수입니다. 10건 미만이거나 한쪽
        점수가 일정하면 표시하지 않습니다. — 표시는 산출 불가를 뜻합니다. 표본
        수와 사례 구성이 다르면 모델 간 수치를 직접 비교하기 어렵습니다.
      </p>
    </div>
  );
}
function Scorecard({
  item,
  refresh,
}: {
  item: Review;
  refresh: () => Promise<void>;
}) {
  const [scores, setScores] = useState(() => item.dims.map(() => ""));
  const [turns, setTurns] = useState(() => item.dims.map(() => -1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const comp = item.comparison;
  const valid = item.dims.every(
    (d, i) =>
      scores[i] !== "" &&
      Number(scores[i]) >= d.minScore &&
      Number(scores[i]) <= d.maxScore &&
      turns[i] >= 0,
  );
  async function send() {
    if (busy) return;
    setBusy(true);
    setError("");
    const body = comp
      ? { revision: item.revision, slot: 3 - comp.remaining }
      : {
          revision: item.revision,
          ratings: item.dims.map((d, i) => ({
            key: d.key,
            score: Number(scores[i]),
            turn: turns[i],
          })),
        };
    try {
      const r = await authFetchRaw(
        base + "/" + encodeURIComponent(item.id) + (comp ? "/repeat" : "/rate"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Calibration": "1" },
          body: JSON.stringify(body),
        },
      );
      if (!r.ok)
        setError(
          r.status === 429
            ? "조직의 AI 호출 한도에 도달했습니다."
            : r.status === 409
              ? "기록이 변경되었습니다. 다시 확인하세요."
              : "처리하지 못했습니다. 권한과 모델 설정을 확인하세요.",
        );
    } catch {
      setError("연결이 끊겼습니다. 제출 상태를 확인하세요.");
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <h4 className="font-semibold">
        {item.title} · {comp ? "채점 결과" : "독립 채점"}
      </h4>
      <div className="grid gap-4 lg:grid-cols-2">
        <ol className="max-h-96 space-y-2 overflow-auto rounded-lg border p-3">
          {item.turns.map((t, i) => (
            <li
              key={i}
              id={"cal-turn-" + i}
              className={
                t.sender === "user"
                  ? "rounded-md bg-blue-50 p-2 text-slate-900 target:ring-2"
                  : "p-2"
              }
            >
              <strong>
                {i + 1} · {t.sender === "user" ? "학습자" : "상대역"}
              </strong>
              <p className="whitespace-pre-wrap break-words">{t.message}</p>
            </li>
          ))}
        </ol>
        <div className="space-y-3">
          {item.dims.map((d, i) => (
            <fieldset key={d.key} className="rounded-md border p-3">
              <legend className="font-medium">
                {d.name} ({d.minScore}~{d.maxScore})
              </legend>
              {d.scoringRubric?.length ? (
                <details>
                  <summary>행동 기준</summary>
                  {d.scoringRubric.map((a, j) => (
                    <p key={j}>
                      {a.score}점 · {a.label} {a.description} {a.behaviorAnchor}
                    </p>
                  ))}
                </details>
              ) : null}
              {comp ? (
                <div>
                  <p>
                    내 점수 {comp.mine[i].score} · 전문가 {comp.humanCount}명
                    평균 {fmt(comp.humanMeans[i])} · AI {comp.ai[i]}
                  </p>
                  <a
                    className="underline"
                    href={"#cal-turn-" + comp.mine[i].turn}
                  >
                    내 근거 {comp.mine[i].turn + 1}번
                  </a>{" "}
                  ·{" "}
                  {comp.aiEvidence[i] == null ? (
                    "AI 근거 미확인"
                  ) : (
                    <a
                      className="underline"
                      href={"#cal-turn-" + comp.aiEvidence[i]}
                    >
                      AI 근거 {Number(comp.aiEvidence[i]) + 1}번
                    </a>
                  )}
                  {comp.repeatScores.length > 0 && (
                    <p>
                      반복 평가 {comp.repeatScores.map((a) => a[i]).join(" / ")}
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    aria-label={d.name + " 점수"}
                    type="number"
                    step="any"
                    className="w-24 rounded border bg-transparent p-2"
                    placeholder="점수"
                    min={d.minScore}
                    max={d.maxScore}
                    value={scores[i]}
                    onChange={(e) =>
                      setScores(
                        scores.map((v, j) => (i === j ? e.target.value : v)),
                      )
                    }
                  />
                  <select
                    aria-label={d.name + " 근거"}
                    className="min-w-0 max-w-full rounded border bg-background p-2"
                    value={turns[i]}
                    onChange={(e) =>
                      setTurns(
                        turns.map((v, j) =>
                          i === j ? Number(e.target.value) : v,
                        ),
                      )
                    }
                  >
                    <option value={-1}>근거 발화 선택</option>
                    {item.turns.map((t, j) =>
                      t.sender === "user" && t.message.trim() ? (
                        <option key={j} value={j}>
                          {j + 1}번 · {t.message.slice(0, 28)}
                        </option>
                      ) : null,
                    )}
                  </select>
                </div>
              )}
            </fieldset>
          ))}
        </div>
      </div>
      {comp ? (
        <>
          <p>최초 모델 {comp.model} · 원본 평가와 별도로 저장합니다.</p>
          {comp.remaining > 0 && (
            <button className={btn} disabled={busy} onClick={send}>
              AI 반복 평가 1회 실행 · 호출 비용 발생 · {comp.remaining}회 남음
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            모든 항목의 점수와 근거를 선택하세요. 제출 후 수정할 수 없습니다.
          </p>
          <button className={btn} disabled={busy || !valid} onClick={send}>
            채점 제출
          </button>
        </>
      )}
      {busy && <p>처리 중…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function Calibration({ reviewer }: { reviewer: string }) {
  const [id, setId] = useState("");
  const list = useQuery<Index | null>({
    queryKey: [base, reviewer],
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const r = await authFetchRaw(base);
      if ([403, 404].includes(r.status)) return null;
      if (!r.ok) throw Error();
      return r.json();
    },
  });
  const detail = useQuery({
    queryKey: [base, reviewer, id],
    enabled: !!id && !!list.data?.items.some((r) => r.id === id),
    retry: false,
    gcTime: 0,
    queryFn: () => load<Review>(base + "/" + encodeURIComponent(id)),
  });
  if (list.isError)
    return (
      <button className={btn} onClick={() => list.refetch()}>
        채점 자료 다시 조회
      </button>
    );
  if (!list.data) return null;
  return (
    <section className="mb-5 space-y-4 rounded-xl border bg-background p-4 text-sm">
      <h3 className="text-base font-semibold">평가자 캘리브레이션</h3>
      <p>
        배정된 최근 유효 보고서 최대 100건 · 비교 가능 {list.data.items.length}
        건 · 자료 불충분 {list.data.excluded}건
      </p>
      <select
        className="max-w-full rounded border bg-background p-2"
        aria-label="채점 사례"
        value={id}
        onChange={(e) => setId(e.target.value)}
      >
        <option value="">사례 선택</option>
        {list.data.items.map((x) => (
          <option key={x.id} value={x.id}>
            {x.submitted ? "제출 완료" : "채점 대기"} · {x.title} ·{" "}
            {x.id.slice(0, 8)}
          </option>
        ))}
      </select>
      {detail.isError && <p role="alert">채점 자료를 열 수 없습니다.</p>}
      {id &&
        detail.data &&
        !detail.isError &&
        list.data.items.some((x) => x.id === id) && (
          <Scorecard
            key={id + detail.data.revision}
            item={detail.data}
            refresh={async () => {
              await Promise.all([detail.refetch(), list.refetch()]);
            }}
          />
        )}
      <Summary rows={list.data.metrics} />
    </section>
  );
}
