import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, XCircle, Loader2, Award } from "lucide-react";
import ChatWindow from "@/components/ChatWindow";
import { notifyLmsParent } from "@/lib/lmsPlayBootstrap";

interface LmsResultResponse {
  launchId: string;
  protocol: string;
  status: string;
  feedbackStatus: string;
  score: number | null;
  maxScore: number;
  passed: boolean | null;
  passingScore: number;
  summary: string | null;
  passbackStatus: string;
  passbackError: string | null;
  passbackSentAt: string | null;
  completedAt: string | null;
}

export default function LmsPlayPage() {
  const play = window.__LMS_PLAY__;
  const [ended, setEnded] = useState(false);
  const [result, setResult] = useState<LmsResultResponse | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const endingRef = useRef(false);
  const notifiedCompletedRef = useRef(false);
  const startedAtRef = useRef(Date.now());

  const scenario = useQuery<any>({
    queryKey: ["/api/scenarios", play?.scenarioId],
    enabled: !!play,
    retry: false,
    staleTime: 30 * 60 * 1000,
  });

  useEffect(() => {
    if (play) {
      notifyLmsParent("lms.started");
    }
  }, [play]);

  const finish = useCallback(async () => {
    if (!play || endingRef.current) return;
    endingRef.current = true;
    try {
      await fetch("/api/lms/play/end", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${play.accessToken}`,
        },
        body: "{}",
      });
    } catch {
      /* continue to polling */
    }
    setEnded(true);
  }, [play]);

  // Poll real-time AI score & LMS passback status once the roleplay ends
  useEffect(() => {
    if (!ended || !play) return;
    let cancelled = false;
    let attempts = 0;

    const poll = async () => {
      attempts++;
      try {
        const res = await fetch("/api/lms/play/result", {
          headers: { Authorization: `Bearer ${play.accessToken}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: LmsResultResponse = await res.json();
        if (cancelled) return;
        setResult(data);

        if (data.feedbackStatus === "completed" || data.score !== null) {
          if (!notifiedCompletedRef.current) {
            notifiedCompletedRef.current = true;
            const durationSeconds = Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000));
            notifyLmsParent("lms.completed", {
              score: data.score ?? 0,
              maxScore: data.maxScore ?? 100,
              passed: Boolean(data.passed),
              completed: true,
              summary: data.summary ?? "",
              durationSeconds,
            });
          }
          return;
        }

        if (data.feedbackStatus === "error" || attempts >= 40) {
          if (!notifiedCompletedRef.current && attempts >= 40) {
            setPollError("AI 채점이 지연되고 있습니다. 잠시 후 LMS에서 결과를 확인해 주세요.");
          }
          return;
        }
      } catch (err: any) {
        if (!cancelled && attempts >= 40) {
          setPollError(err?.message || "결과를 불러오지 못했습니다.");
          return;
        }
      }

      if (!cancelled) {
        setTimeout(poll, 1500);
      }
    };

    void poll();
    return () => {
      cancelled = true;
    };
  }, [ended, play]);

  if (!play) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-slate-600">
        이 LMS 실행 링크는 만료되었거나 이미 사용되었습니다. LMS에서 다시 실행해 주세요.
      </div>
    );
  }

  if (ended) {
    const isScored = result !== null && (result.feedbackStatus === "completed" || result.score !== null);
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          {!isScored ? (
            <div className="flex flex-col items-center text-center py-6 space-y-3">
              <Loader2 className="h-10 w-10 animate-spin text-blue-600" />
              <h2 className="text-lg font-semibold text-slate-900">AI 평가 점수를 계산하는 중입니다</h2>
              <p className="text-sm text-slate-600">
                완료되면 점수와 이수 상태가 LMS에 자동으로 전송됩니다.
              </p>
              {pollError && <p className="text-sm text-red-600">{pollError}</p>}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-full ${result.passed ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                    <Award className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">역할극 훈련 완료</h2>
                    <p className="text-xs text-slate-500">{play.scenarioTitle}</p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${
                    result.passed ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
                  }`}
                >
                  {result.passed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {result.passed ? "이수 완료 (합격)" : "기준 점수 미달"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 p-4 text-center">
                  <div className="text-xs text-slate-500">AI 평가 점수</div>
                  <div className="mt-1 text-3xl font-bold text-slate-900">
                    {result.score ?? 0}
                    <span className="text-sm font-normal text-slate-500"> / {result.maxScore}</span>
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 p-4 text-center">
                  <div className="text-xs text-slate-500">합격 기준 점수</div>
                  <div className="mt-1 text-3xl font-bold text-slate-700">
                    {result.passingScore}
                    <span className="text-sm font-normal text-slate-500">점</span>
                  </div>
                </div>
              </div>

              {result.summary && (
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="text-xs font-medium text-slate-500 mb-1">AI 피드백 요약</div>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{result.summary}</p>
                </div>
              )}

              <div className="rounded-lg bg-blue-50 px-3.5 py-2.5 text-xs text-blue-800">
                {play.protocol === "lti13"
                  ? result.passbackStatus === "sent"
                    ? "LTI 1.3 성적부(AGS)에 점수와 완료 상태가 실시간 전송되었습니다."
                    : result.passbackStatus === "failed"
                      ? `LTI 성적 전송 중 오류가 발생했습니다: ${result.passbackError || "관리자에게 문의해 주세요."}`
                      : "LMS 성적 연동 처리가 완료되었습니다."
                  : "SCORM 런타임을 통해 LMS에 AI 점수와 완료 상태가 실시간 기록되었습니다."}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  if (scenario.isLoading) {
    return <div className="flex min-h-screen items-center justify-center text-slate-600">LMS 훈련 세션 연결 중...</div>;
  }

  const persona = scenario.data?.personas?.find((p: any) => p.id === play.personaId);
  if (scenario.isError || !scenario.data || !persona) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-slate-600">
        시나리오 정보를 불러오지 못했습니다. LMS에서 다시 시도해 주세요.
      </div>
    );
  }

  return (
    <ChatWindow
      scenario={scenario.data}
      persona={persona}
      conversationId={play.personaRunId}
      onChatComplete={() => void finish()}
      onExit={() => void finish()}
      onLiveAvatarExit={() => void finish()}
      onConversationEnding={() => undefined}
    />
  );
}
