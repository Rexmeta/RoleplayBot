import { useQuery } from "@tanstack/react-query";
import { authFetchRaw } from "@/lib/authFetch";
type Model = { model: string; destination: "internal" | "external" };
type Report = {
  mode: string;
  monthlyCalls: number;
  conversation?: Model;
  feedback?: Model;
  replay: Model;
  evaluation: Model;
  rows: (Model & {
    feature: string;
    calls: number;
    failed: number;
    pending: number;
    masked: number;
    unpriced: number;
    tokens: string;
    usd: string;
  })[];
};
const label = (m: Model) =>
  (m.destination === "internal" ? "내부 " : "외부 ") + m.model;
export function CoachGatewayUsage({ userId }: { userId: string }) {
  const url = "/api/coach/gateway/usage";
  const { data, isError, refetch, isFetching } = useQuery<Report | null>({
    queryKey: [url, userId],
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const r = await authFetchRaw(url);
      if (r.status === 404) return null;
      if (!r.ok) throw Error("gateway");
      return r.json();
    },
  });
  if (isError)
    return (
      <p role="alert">
        코칭 게이트웨이 정책 또는 조회 권한을 확인하세요.{" "}
        <button onClick={() => refetch()}>다시 조회</button>
      </p>
    );
  if (!data) return null;
  const calls = data.rows.reduce((n, r) => n + r.calls, 0);
  return (
    <section className="mb-5 space-y-3 rounded-xl border p-4 text-sm">
      <div className="flex justify-between gap-3">
        <h3 className="font-semibold">AI 게이트웨이 · 이번 달 (UTC)</h3>
        <button disabled={isFetching} onClick={() => refetch()}>
          새로고침
        </button>
      </div>
      <p>
        {data.mode === "internal-only" ? "내부 모델 전용" : "조직 승인 모델"} ·
        재연습 {label(data.replay)} · 채점 {label(data.evaluation)}
      </p>
      {data.conversation && data.feedback && (
        <p>
          대화 {label(data.conversation)} · 최종 평가 {label(data.feedback)} ·
          실시간 음성 차단
        </p>
      )}
      <p>
        호출 {calls.toLocaleString()} / {data.monthlyCalls.toLocaleString()}회{" "}
        {calls >= data.monthlyCalls && " · 한도 도달"}
      </p>
      {data.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right">
            <thead>
              <tr>
                {[
                  "기능 / 모델",
                  "호출",
                  "실패",
                  "미확정",
                  "마스킹",
                  "토큰",
                  "추산 비용 (USD)",
                  "비용 미확인",
                ].map((h) => (
                  <th className="p-2" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr
                  className="border-t"
                  key={JSON.stringify([r.feature, r.model, r.destination])}
                >
                  <td className="p-2">
                    {r.feature === "conversation"
                      ? "대화"
                      : r.feature === "feedback"
                        ? "최종 평가"
                        : r.feature === "replay"
                          ? "재연습"
                          : "채점"}{" "}
                    · {label(r)}
                  </td>
                  <td>{r.calls}</td>
                  <td>{r.failed}</td>
                  <td>{r.pending}</td>
                  <td>{r.masked}</td>
                  <td>{r.tokens}</td>
                  <td>{r.usd}</td>
                  <td>{r.unpriced}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        실패와 미확정 요청도 한도에 포함됩니다. 비용은 토큰 사용량이 확인된
        호출에 설정 단가를 적용한 값입니다.
      </p>
    </section>
  );
}
