import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import ChatWindow from "@/components/ChatWindow";
import { notifyPlayParent } from "@/lib/playBootstrap";

// 외부 서비스에서 열리는 대화 화면. 앱의 롤플레이 화면(ChatWindow)을 그대로 쓰고, 인증만 대화 전용 토큰으로 대체한다.
export default function PlayPage() {
  const play = window.__PLAY__;
  const [ended, setEnded] = useState(false);
  const endingRef = useRef(false);

  const scenario = useQuery<any>({
    queryKey: ["/api/scenarios", play?.scenarioId],
    enabled: !!play,
    retry: false,
    staleTime: 30 * 60 * 1000,
  });

  useEffect(() => { if (play) notifyPlayParent("session.ready"); }, [play]);

  const finish = useCallback(async () => {
    if (!play || endingRef.current) return;
    endingRef.current = true;
    let feedbackStatus: string | null = null;
    let endedAt: string | null = null;
    try {
      const res = await fetch("/api/v1/agent/play/end", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${play.accessToken}` }, body: "{}",
      });
      if (res.ok) { const body = await res.json(); feedbackStatus = body.feedbackStatus ?? null; endedAt = body.endedAt ?? null; }
    } catch { /* 종료 알림 실패는 화면 종료를 막지 않는다 */ }
    setEnded(true);
    notifyPlayParent("session.completed", { feedbackStatus, endedAt });
  }, [play]);

  if (!play) {
    return <div className="flex min-h-screen items-center justify-center p-6 text-gray-600">이 링크는 만료되었거나 이미 사용되었습니다.</div>;
  }
  if (ended) {
    return <div className="flex min-h-screen items-center justify-center p-6 text-gray-700">대화가 종료되었습니다. 결과를 정리하는 중입니다.</div>;
  }
  if (scenario.isLoading) {
    return <div className="flex min-h-screen items-center justify-center text-gray-600">연결 중...</div>;
  }
  const persona = scenario.data?.personas?.find((p: any) => p.id === play.personaId);
  if (scenario.isError || !scenario.data || !persona) {
    return <div className="flex min-h-screen items-center justify-center p-6 text-gray-600">대화를 불러오지 못했습니다. 다시 시도해 주세요.</div>;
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
