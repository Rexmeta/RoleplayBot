import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { authFetchRaw } from "@/lib/authFetch";
import { Button } from "@/components/ui/button";
import type { TaskSummary, TaskDetail } from "@shared/skillsCoach";

const labels = {
  scheduled: "예정",
  ready: "시작하기",
  pending: "분석 중",
  complete: "결과 보기",
  retry: "판정 재시도",
};
const outcomes = {
  met: "목표 행동 확인",
  practice: "추가 연습 권장",
  uncertain: "판정 보류",
};
async function read<T>(path: string): Promise<T | null> {
  const res = await authFetchRaw("/api/coach/tasks" + path);
  if (res.status === 404) return null;
  if (!res.ok) throw Error("Unavailable");
  return res.json();
}
export function DevelopmentPlan({ owner }: { owner: string }) {
  const [selected, select] = useState("");
  const { data, refetch } = useQuery({
    queryKey: ["coach-plan", owner],
    queryFn: () => read<TaskSummary[]>(""),
    retry: false,
    gcTime: 0,
    refetchInterval: (q) =>
      q.state.data?.some((t) => t.state === "pending")
        ? 5000
        : q.state.data?.some((t) => t.state === "scheduled")
          ? 60000
          : false,
  });
  if (!data?.length) return null;
  const done = data.filter((t) => t.state === "complete").length;
  return (
    <section
      id="coach-plan"
      className="mx-auto my-5 max-w-4xl rounded-2xl border bg-white p-5 text-slate-900 sm:p-7"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">나의 코칭 계획</h2>
        <span className="text-sm text-teal-800">
          {done} / {data.length} 완료
        </span>
      </div>
      <p className="my-3 text-sm text-slate-600">
        복습은 선택입니다. 7일 후에는 새로운 상황에 도움 없이 답해 보세요.
      </p>
      {data.map((t) => (
        <div key={t.id} className="border-t py-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <strong>{t.kind === "review" ? "3일 복습" : "7일 재검증"}</strong>
              <p className="text-sm text-slate-500">
                {new Date(t.dueAt).toLocaleString("ko-KR", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                부터
              </p>
            </div>
            <Button
              type="button"
              variant={t.state === "ready" ? "default" : "outline"}
              disabled={t.state === "scheduled" || t.state === "pending"}
              aria-expanded={selected === t.id}
              onClick={() => select(selected === t.id ? "" : t.id)}
            >
              {selected === t.id ? "닫기" : labels[t.state]}
            </Button>
          </div>
          {selected === t.id && (
            <Task
              key={owner + t.id}
              owner={owner}
              task={t}
              refresh={() => void refetch()}
            />
          )}
        </div>
      ))}
      <p className="text-xs text-slate-500">
        개인 연습용 AI 판정입니다. 공식 평가와 현업 성과에는 반영되지 않습니다.
      </p>
    </section>
  );
}

function Task({
  owner,
  task,
  refresh,
}: {
  owner: string;
  task: TaskSummary;
  refresh: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data, isPending, refetch } = useQuery({
    queryKey: ["coach-task", owner, task.id, task.state],
    queryFn: () => read<TaskDetail>("/" + task.id),
    retry: false,
    gcTime: 0,
  });
  if (isPending) return <p role="status">장면을 불러오는 중입니다.</p>;
  if (!data)
    return <p role="alert">원본 평가 또는 과제를 확인할 수 없습니다.</p>;
  const answer = data.answer ?? draft;
  async function submit() {
    if (busy || !answer.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await authFetchRaw("/api/coach/tasks/" + task.id, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answer }),
      });
      if (!res.ok)
        setError(
          res.status === 402
            ? "월 사용량을 확인해 주세요."
            : res.status === 503
              ? "첫 답변은 저장했습니다. 같은 답변으로 다시 판정할 수 있습니다."
              : "과제 상태가 바뀌었습니다. 다시 확인해 주세요.",
        );
    } catch {
      setError("연결이 끊겼습니다. 저장 상태를 확인한 뒤 다시 시도하세요.");
    } finally {
      await refetch();
      refresh();
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
      <p className="font-semibold">팀원</p>
      <p>{data.cue}</p>
      {data.hint && <p className="text-teal-800">힌트 · {data.hint}</p>}
      {data.answer ? (
        <p className="whitespace-pre-wrap break-words">
          내 답변 · {data.answer}
        </p>
      ) : (
        <textarea
          className="w-full rounded-lg border p-3"
          aria-label="팀원에게 할 답변"
          value={draft}
          rows={3}
          maxLength={1200}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
        />
      )}
      {data.result ? (
        <div role="status" className="space-y-2 rounded-lg bg-white p-3">
          <strong>{outcomes[data.result.status]}</strong>
          {data.result.quote && (
            <blockquote className="border-l-2 border-teal-600 pl-3">
              {data.result.quote}
            </blockquote>
          )}
          <p>{data.result.feedback}</p>
        </div>
      ) : (
        <>
          <p>제출한 첫 답변은 수정할 수 없습니다.</p>
          <Button
            disabled={busy || !answer.trim() || data.state === "pending"}
            onClick={submit}
          >
            {busy || data.state === "pending"
              ? "분석 중…"
              : data.answer
                ? "저장한 답변 다시 판정"
                : "답변 제출"}
          </Button>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
