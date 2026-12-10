import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import ChatWindow from "@/components/ChatWindow";
import { Button } from "@/components/ui/button";
import { guestDemoRequest } from "@/lib/guestDemo";
import type { GuestTrialView } from "@shared/guestDemo";

// 방문자 전용 대화. 앱의 롤플레이 화면(텍스트·음성·라이브 아바타)을 그대로 쓴다.
export function GuestTrialRoom({ trial, onEnded }: { trial: GuestTrialView; onEnded: () => void }) {
  const [ended, setEnded] = useState(trial.ended);
  const scenario = useQuery<any>({
    queryKey: ["/api/scenarios", trial.scenarioId], retry: false, staleTime: 30 * 60 * 1000,
  });

  async function finish() {
    if (ended) return;
    setEnded(true);
    try { await guestDemoRequest("/api/guest/demo/trial/end", {}); } catch { /* 종료 기록 실패는 안내 화면을 막지 않는다 */ }
    onEnded();
  }

  if (ended) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border bg-white p-6 text-center" data-testid="guest-trial-ended">
        <p className="text-lg font-semibold text-indigo-900">체험이 끝났습니다</p>
        <p className="my-2 text-sm text-slate-700">회원가입하면 전체 시나리오와 상세 피드백을 이용할 수 있습니다.</p>
        <Button asChild><Link href="/auth?mode=register">회원가입하고 계속하기</Link></Button>
      </div>
    );
  }
  if (scenario.isLoading) return <p role="status" className="text-sm text-slate-600">대화를 준비하는 중...</p>;
  const persona = scenario.data?.personas?.find((p: any) => p.id === trial.personaId);
  if (scenario.isError || !scenario.data || !persona) {
    return (
      <div className="rounded-xl border bg-white p-5">
        <p role="alert" className="mb-3 text-sm text-red-800">대화를 불러오지 못했습니다.</p>
        <Button variant="outline" onClick={() => void scenario.refetch()}>다시 시도</Button>
      </div>
    );
  }
  return (
    <ChatWindow
      scenario={scenario.data}
      persona={persona}
      conversationId={trial.personaRunId}
      onChatComplete={() => void finish()}
      onExit={() => void finish()}
      onLiveAvatarExit={() => void finish()}
      onConversationEnding={() => undefined}
    />
  );
}
