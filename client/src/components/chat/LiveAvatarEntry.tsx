import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Radio } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { toast } from "@/hooks/use-toast";

type Props = {
  conversationId: string;
  actorId: string | number;
  optionsOpen: boolean;
  onOpenOptions: () => void;
  playbackState?: LiveAvatarPlaybackState;
};

export type LiveAvatarPlaybackState = "idle" | "starting" | "connecting" | "playing" | "failed" | "stopping";
type Selection = {
  configured: boolean;
  enabled: boolean;
  allowed: boolean;
  blockers: string[];
  personaId: string;
};

// 사용 조건을 만족하지 못한 이유를 사용자가 알아볼 수 있는 문장으로 바꾼다.
export const LIVE_AVATAR_BLOCKER_TEXT: Record<string, string> = {
  globally_disabled: "관리자 설정에서 라이브 아바타가 꺼져 있습니다.",
  scenario_not_allowed: "이 시나리오는 라이브 아바타 사용이 허용되어 있지 않습니다. 시나리오의 라이브 아바타 정책을 확인해 주세요.",
  avatar_persona_not_selected: "이 배역은 라이브 아바타로 설정되어 있지 않습니다.",
  avatar_persona_not_found: "대화에 사용 중인 배역 정보를 찾을 수 없습니다.",
  avatar_persona_mismatch: "현재 배역과 라이브 아바타 설정이 일치하지 않습니다.",
  avatar_conversation_ended: "이미 종료된 대화입니다.",
};

export function describeLiveAvatarBlockers(blockers: string[] | undefined, enabled?: boolean, allowed?: boolean): string {
  const codes = [...(blockers ?? [])];
  if (enabled === false && !codes.includes("globally_disabled")) codes.push("globally_disabled");
  if (allowed === false && !codes.includes("scenario_not_allowed")) codes.push("scenario_not_allowed");
  return codes.map(code => LIVE_AVATAR_BLOCKER_TEXT[code] ?? `확인 필요: ${code}`).join(" ") ||
    "라이브 아바타를 사용할 수 없는 상태입니다.";
}

export function useLiveAvatarSelection(conversationId: string, actorId: string | number) {
  return useQuery<Selection>({
    queryKey: ["/api/live-avatar/conversations", conversationId, "selection", actorId],
    enabled: Boolean(conversationId && actorId !== undefined && actorId !== ""),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryFn: async () => (await apiRequest(
      "GET",
      `/api/live-avatar/conversations/${encodeURIComponent(conversationId)}/selection?actorId=${encodeURIComponent(actorId)}`,
    )).json(),
  });
}

export function LiveAvatarEntry({ conversationId, actorId, optionsOpen, onOpenOptions, playbackState = "idle" }: Props) {
  const selectionQuery = useLiveAvatarSelection(conversationId, actorId);
  const refetchSelection = selectionQuery.refetch;

  useEffect(() => {
    if (optionsOpen) void selectionQuery.refetch();
  }, [optionsOpen, selectionQuery.refetch]);

  if (selectionQuery.isFetching || selectionQuery.isError || !selectionQuery.data?.configured ||
      String(selectionQuery.data.personaId) !== String(actorId)) return null;
  // The idle card only duplicates the live-avatar controls in the bottom menu.
  // Keep the portrait clear until there is a real status worth surfacing.
  if (!selectionQuery.isError && selectionQuery.data.enabled && selectionQuery.data.allowed &&
      playbackState === "idle") return null;

  const loadFailed = selectionQuery.isError;
  const blocked = !selectionQuery.isError && !(selectionQuery.data?.enabled && selectionQuery.data?.allowed);
  const blockedReason = blocked
    ? describeLiveAvatarBlockers(selectionQuery.data?.blockers, selectionQuery.data?.enabled, selectionQuery.data?.allowed)
    : "";
  const statusLabels: Record<LiveAvatarPlaybackState, [string, string]> = {
    idle: ["라이브 아바타 연결 대기", "아직 영상 미연결 · 눌러서 동의 후 연결 시작"],
    starting: ["라이브 아바타 영상 준비 중", "외부 서비스가 영상을 준비하고 있습니다."],
    connecting: ["라이브 아바타 연결 중", "실제 영상·음성 수신을 확인하고 있습니다."],
    playing: ["라이브 아바타 재생 중", "실제 영상·음성 연결됨 · 눌러서 옵션 열기"],
    failed: ["라이브 아바타 연결 실패", "기존 이미지·음성 유지 · 눌러서 오류 확인"],
    stopping: ["라이브 아바타 종료 확인 중", "중복 연결을 막기 위해 종료 상태를 확인합니다."],
  };

  return (
    <div className="absolute right-3 top-16 z-[16] max-w-[min(19rem,calc(100%-1.5rem))]">
      <button
        type="button"
        onClick={() => {
          if (loadFailed) {
            void refetchSelection();
            return;
          }
          // 조건 미충족일 때도 옵션을 열고(해당 화면이 있으면), 이유를 바로 알려 준다.
          if (blocked) toast({ title: "라이브 아바타를 사용할 수 없습니다", description: blockedReason });
          onOpenOptions();
        }}
        aria-label={selectionQuery.isError
          ? "라이브 아바타 설정 확인 다시 시도"
          : "라이브 아바타 옵션 열기"}
        className="flex w-full items-center gap-2 rounded-xl border border-white/25 bg-slate-950/75 px-3 py-2 text-left text-white shadow-lg backdrop-blur-md transition-colors hover:bg-slate-950/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 text-emerald-200">
          <Radio className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold">
            {selectionQuery.isError
              ? "라이브 아바타 설정 확인 실패"
              : selectionQuery.data?.enabled && selectionQuery.data?.allowed
                 ? statusLabels[playbackState][0]
                : "라이브 아바타 사용 조건 확인 필요"}
          </span>
          <span className="mt-0.5 block text-[11px] text-white/75">
            {selectionQuery.isError ? "눌러서 다시 확인" : blocked ? blockedReason : statusLabels[playbackState][1]}
          </span>
        </span>
      </button>
    </div>
  );
}
