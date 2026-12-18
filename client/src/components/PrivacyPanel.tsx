import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { authFetchRaw } from "@/lib/authFetch";

type Purpose = "learning" | "assessment";
type Queue = {
  request_id: string;
  purpose: Purpose;
  state: "pending" | "held";
  expiry: string;
};
type Data = {
  active: boolean;
  learning: number;
  assessment: number;
  since: string;
  items: {
    id: string;
    scenario_name: string;
    purpose: Purpose;
    finished: string;
    expiry: string;
    request_id: string | null;
    state: string | null;
  }[];
  more: boolean;
  counts: { purpose: Purpose; total: number; due: number; blocked: number }[];
  queue: Queue[];
  receipts: {
    id: string;
    purpose: Purpose;
    erased_at: string;
    days: number;
    request_id: string | null;
  }[];
};
const date = (v: string) => new Date(v).toLocaleDateString("ko-KR");
const purpose = (v: Purpose) => (v === "learning" ? "학습" : "평가");
function state(v: string | null) {
  return v === "scheduled"
    ? "만료 후 처리 승인"
    : v === "held"
      ? "보류"
      : v === "pending"
        ? "검토 중"
        : "";
}
export function PrivacyPanel({
  userId,
  admin = false,
}: {
  userId: string;
  admin?: boolean;
}) {
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const path = admin ? "/api/privacy/admin" : "/api/privacy/mine";
  const { data, isError, refetch } = useQuery<Data | null>({
    queryKey: [path, userId, page],
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const r = await authFetchRaw(admin ? path : path + "?page=" + page);
      if (r.status === 404 || r.status === 403) return null;
      if (!r.ok) throw Error();
      return r.json();
    },
  });
  async function action(url: string, body?: object) {
    setBusy(true);
    setError(false);
    try {
      const r = await authFetchRaw(
        url,
        body
          ? {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Privacy-Action": "1",
              },
              body: JSON.stringify(body),
            }
          : {},
      );
      if (!r.ok) throw Error();
      if (!body) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await r.blob());
        a.download = "my-roleplay.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
    } catch {
      setError(true);
    } finally {
      await refetch();
      setBusy(false);
    }
  }
  if (isError)
    return <button onClick={() => refetch()}>개인정보 관리 다시 조회</button>;
  if (!data) return null;
  return (
    <details className="mb-4 rounded-xl border bg-background p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        {admin ? "보존 정책과 삭제 요청" : "내 대화 열람과 삭제 요청"}
      </summary>
      <div className="mt-3 space-y-3">
        <p>
          {data.active ? "자동 파기 사용 중" : "미리보기 · 자동 파기 중지"} ·
          만료일이 지나도 보류 및 연동 기록은 자동 삭제되지 않습니다.
        </p>
        {error && (
          <p role="alert">
            처리하지 못했습니다. 현재 상태를 확인하고 다시 시도하세요.
          </p>
        )}
        {admin ? (
          <>
            <p>
              적용 시작 {date(data.since)} · 학습 {data.learning}일 · 평가{" "}
              {data.assessment}일
            </p>
            {data.counts.map((c) => (
              <p key={c.purpose}>
                {purpose(c.purpose)} {c.total}건 · 파기 대상 {c.due}건 · 제외 및
                보류 {c.blocked}건
              </p>
            ))}
            <h4 className="font-medium">삭제 검토 요청</h4>
            {!data.queue.length && <p>검토할 요청이 없습니다.</p>}
            {data.queue.map((q) => (
              <div
                className="flex flex-wrap items-center gap-2 border-t pt-2"
                key={q.request_id}
              >
                <span>
                  {purpose(q.purpose)} · 요청 {q.request_id.slice(0, 8)} · 만료{" "}
                  {date(q.expiry)} · {state(q.state)}
                </span>
                {(["held", "scheduled"] as const)
                  .filter((v) => v !== q.state)
                  .map((v) => (
                    <button
                      className="rounded border px-3 py-1"
                      disabled={busy}
                      key={v}
                      onClick={() =>
                        action(path + "/" + q.request_id, {
                          state: v,
                          from: q.state,
                        })
                      }
                    >
                      {v === "held" ? "보류" : "만료 후 처리 승인"}
                    </button>
                  ))}
              </div>
            ))}
            <h4 className="font-medium">최근 파기 증적</h4>
            {data.receipts.map((r) => (
              <p key={r.id}>
                {date(r.erased_at)} · {purpose(r.purpose)} {r.days}일 · 증적{" "}
                {r.id}
                {r.request_id ? " · 요청 " + r.request_id.slice(0, 8) : ""}
              </p>
            ))}
          </>
        ) : (
          <>
            <p>
              조직 정책에 포함된 완료 기록입니다. 본인 발화와 재연습 답변을
              JSON으로 받습니다. 삭제 요청은 관리자 검토 후 보존기간이 끝나면
              처리됩니다.
            </p>
            {!data.items.length && <p>해당 기록이 없습니다.</p>}
            {data.items.map((r) => (
              <div className="space-y-2 border-t pt-3" key={r.id}>
                <p>
                  {purpose(r.purpose)} · {r.scenario_name} · 완료{" "}
                  {date(r.finished)} · 만료 {date(r.expiry)}
                </p>
                <button
                  disabled={busy}
                  className="mr-3 rounded border px-3 py-1"
                  onClick={() =>
                    action(path + "/" + encodeURIComponent(r.id) + "/export")
                  }
                >
                  내 발화 내려받기
                </button>
                {r.request_id ? (
                  <span>
                    요청 {r.request_id.slice(0, 8)} · {state(r.state)}
                  </span>
                ) : (
                  <button
                    disabled={busy}
                    className="rounded border px-3 py-1"
                    onClick={() =>
                      action(
                        path + "/" + encodeURIComponent(r.id) + "/request",
                        {},
                      )
                    }
                  >
                    삭제 검토 요청
                  </button>
                )}
              </div>
            ))}
            <div className="flex gap-4">
              <button
                disabled={page === 1 || busy}
                onClick={() => setPage(page - 1)}
              >
                이전
              </button>
              {page}쪽
              <button
                disabled={!data.more || busy}
                onClick={() => setPage(page + 1)}
              >
                다음
              </button>
            </div>
          </>
        )}
        <button disabled={busy} onClick={() => refetch()}>
          새로고침
        </button>
      </div>
    </details>
  );
}
