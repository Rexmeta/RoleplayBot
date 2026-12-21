import { developmentSteps } from "@shared/hrdImpact";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { authFetchRaw } from "@/lib/authFetch";
import { Button } from "@/components/ui/button";
import type {
  CoachCardData,
  Observation,
  SkillHistory,
} from "@shared/skillsCoach";

function useCoach<T>(path: string, owner: string) {
  return useQuery<T | null>({
    queryKey: ["coach", owner, path],
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const res = await authFetchRaw("/api/coach/" + path);
      if (res.status === 404) return null;
      if (!res.ok) throw Error("Coach unavailable");
      return res.json();
    },
  });
}
const card =
  "mx-auto my-5 max-w-4xl rounded-2xl border border-teal-200 bg-white p-5 text-slate-900 shadow-sm sm:p-7";
const label = "text-xs font-semibold tracking-widest text-teal-700";

export function MySkills({ owner }: { owner: string }) {
  const { data } = useCoach<SkillHistory[]>("me", owner);
  if (!data?.length) return null;
  const steps = developmentSteps(data);
  return (
    <section className={card} id="my-skills">
      <p className={label}>MY SKILLS</p>
      <h2 className="mt-1 text-xl font-bold">나의 역량 기록</h2>
      <p className="my-2 text-sm text-slate-600">
        최근 유효 평가 100건 내에서 시나리오와 평가 기준별로 표시합니다. 코칭
        연습은 제외됩니다.
      </p>
      {steps.length > 0 && <div className="my-4 space-y-3 rounded-xl bg-teal-50 p-4">
        <h3 className="font-semibold">나의 7일 육성계획</h3>
        <p className="text-sm">최근 점수와 목표의 차이, 역량 가중치를 기준으로 정한 연습 순서입니다. 3일 후 실무에서 시도하고 7일 후 같은 상황을 다시 연습하세요.</p>
        {steps.map((s,i)=><div key={i} className="rounded-lg bg-white p-3 text-sm">
          <p className="font-semibold">{i+1}. {s.name} · 목표 {s.target}%까지 {s.gap}%p</p>
          <p className="my-1">{s.goal}</p>
          <p className="mb-2 text-slate-600">연습 문장 “{s.example}”</p>
          <Link className="text-teal-800 underline" href={"/feedback/"+encodeURIComponent(s.runId)}>{s.title} 피드백에서 연습하기</Link>
        </div>)}
      </div>}
      {data.map(({ name, goal, target, observations, title, version,job,grade,frameworkVersion }, i) => {
        const last = observations[0];
        return (
          <details key={i} className="border-t py-3">
            <summary className="cursor-pointer font-medium">
              {frameworkVersion && <span>{job} · {grade} · 역량모델 v{frameworkVersion} / </span>}{title} · {name} {version != null && "(v" + version + ")"} ·{" "}
              {last.score}/{last.max}점 · 목표 {target}% · {observations.length}
              회
            </summary>
            <div className="my-2 h-2 rounded bg-slate-100">
              <div
                className="h-full rounded bg-teal-600"
                style={{ width: (100 * last.score) / last.max + "%" }}
              />
            </div>
            <p className="my-2 text-sm">{goal}</p>
            {observations.map((o) => (
              <Link
                key={o.runId}
                href={"/feedback/" + o.runId}
                className="block py-1 text-sm text-teal-800 underline"
              >
                {new Date(o.date).toLocaleDateString("ko-KR")} · {o.score}/
                {o.max}점 · 피드백 보기
              </Link>
            ))}
          </details>
        );
      })}
    </section>
  );
}

export function SkillsCoach({
  owner,
  runId,
}: {
  owner: string;
  runId: string;
}) {
  const path = "runs/" + encodeURIComponent(runId);
  const { data, refetch } = useCoach<CoachCardData>(path, owner);
  const [selection, select] = useState("");
  if (!data?.skills.length) return null;
  const skill =
    data.skills.find((s) => s.key === selection) ??
    data.skills.find((s) => s.scene) ??
    data.skills[0];
  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <span className={label}>AI SKILLS COACH</span>
        <Link href="/mypage#my-skills" className="text-sm underline">
          나의 역량 기록
        </Link>
      </div>
      <div className="my-4 flex flex-wrap gap-2">
        {data.skills.map((s) => (
          <Button
            key={s.key}
            size="sm"
            variant={s.key === skill.key ? "default" : "outline"}
            aria-pressed={s.key === skill.key}
            onClick={() => select(s.key)}
          >
            {s.name} · {s.score}/{s.max}
          </Button>
        ))}
      </div>
      <h2 className="text-lg font-bold">{skill.goal}</h2>
      <p className="my-2 text-sm text-slate-600">{skill.advice}</p>
      {skill.scene ? (
        <Replay
          key={data.revision + skill.key}
          {...{ skill, data, path }}
          refresh={() => void refetch()}
        />
      ) : (
        <p className="text-sm">원문에서 재연습할 장면을 확인할 수 없습니다.</p>
      )}
    </section>
  );
}

function Replay({
  skill,
  data,
  path,
  refresh,
}: {
  skill: Observation;
  data: CoachCardData;
  path: string;
  refresh: () => void;
}) {
  const scene = skill.scene!;
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestId, setId] = useState("");
  const [scheduled, setScheduled] = useState(false);
  const last = data.history.find((h) => h.key === skill.key);
  async function send() {
    if (!answer.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const id = requestId || crypto.randomUUID();
      setId(id);
      const res = await authFetchRaw("/api/coach/" + path + "/replay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          key: skill.key,
          revision: data.revision,
          answer,
          hinted: hint,
        }),
      });
      if (!res.ok) {
        if (res.status === 409) refresh();
        setError(
          res.status === 429
            ? "이 평가의 연습 한도에 도달했습니다."
            : res.status === 402
              ? "이번 달 사용량을 확인해 주세요."
              : res.status === 409
                ? "장면이 변경되었거나 처리 중입니다. 잠시 뒤 다시 시도하세요."
                : "연습을 완료하지 못했습니다. 기존 평가는 유지됩니다.",
        );
        setId("");
        return;
      }
      if ((await res.json()).scheduled) setScheduled(true);
      refresh();
      setAnswer("");
      setOpen(false);
      setHint(false);
      setId("");
    } catch {
      setError("연결이 끊겼습니다. 동일한 답변을 다시 전송해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 space-y-3 text-sm">
      <div className="rounded-xl bg-slate-50 p-4">
        <strong>상대방</strong>
        <p className="mt-1">{scene.cue}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border p-4">
          <strong>처음 답변</strong>
          <p className="mt-1">{scene.original}</p>
        </div>
        {last && (
          <div className="rounded-xl bg-teal-50 p-4">
            <strong>최근 연습 {last.hinted ? "· 예시 사용" : ""}</strong>
            <p className="mt-1">{last.answer}</p>
            <p className="mt-3 border-t border-teal-200 pt-2">
              상대방의 반응 · {last.reply}
            </p>
          </div>
        )}
      </div>
      {scheduled && (
        <Link
          className="block font-semibold text-teal-800 underline"
          href="/mypage#coach-plan"
        >
          새 코칭 과제가 생겼습니다. 나의 계획 보기
        </Link>
      )}
      {!open ? (
        <Button onClick={() => setOpen(true)}>이 장면부터 다시 말하기</Button>
      ) : (
        <>
          <textarea
            aria-label="새로운 답변"
            className="w-full rounded-xl border p-3"
            rows={3}
            value={answer}
            maxLength={1200}
            disabled={busy}
            placeholder="이 장면에서 어떻게 답하시겠어요?"
            onChange={(e) => {
              setAnswer(e.target.value);
              setId("");
            }}
          />
          {hint && <p className="text-teal-800">예시 · {skill.example}</p>}
          <div className="flex gap-2">
            <Button disabled={busy || !answer.trim()} onClick={send}>
              {busy ? "응답 생성 중…" : "상대방 반응 보기"}
            </Button>
            <Button
              variant="outline"
              disabled={hint || busy}
              onClick={() => setHint(true)}
            >
              예시 보기
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
        </>
      )}
      <p className="text-xs text-slate-500">
        한 번의 답변을 연습합니다. 연습 기록은 개인에게만 표시되며 공식 점수에
        반영되지 않습니다.
      </p>
    </div>
  );
}
