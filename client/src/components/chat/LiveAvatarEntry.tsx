import { personaXText as tx } from "@/lib/personaXText";
import { useTranslation } from "react-i18next";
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
  get globally_disabled() { return tx("t197"); },
  get scenario_not_allowed() { return tx("t198"); },
  get avatar_persona_not_selected() { return tx("t199"); },
  get avatar_persona_not_found() { return tx("t200"); },
  get avatar_persona_mismatch() { return tx("t201"); },
  get avatar_conversation_ended() { return tx("t202"); },
};

export function describeLiveAvatarBlockers(blockers: string[] | undefined, enabled?: boolean, allowed?: boolean): string {
  const codes = [...(blockers ?? [])];
  if (enabled === false && !codes.includes("globally_disabled")) codes.push("globally_disabled");
  if (allowed === false && !codes.includes("scenario_not_allowed")) codes.push("scenario_not_allowed");
  return codes.map(code => LIVE_AVATAR_BLOCKER_TEXT[code] ?? tx("t203", { p0: code })).join(" ") ||
    tx("t204");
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
  useTranslation();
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
    idle: [tx("t205"), tx("t206")],
    starting: [tx("t207"), tx("t208")],
    connecting: [tx("t209"), tx("t210")],
    playing: [tx("t211"), tx("t212")],
    failed: [tx("t213"), tx("t214")],
    stopping: [tx("t215"), tx("t216")],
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
          if (blocked) toast({ title: tx("t217"), description: blockedReason });
          onOpenOptions();
        }}
        aria-label={selectionQuery.isError
          ? tx("t218")
          : tx("t219")}
        className="flex w-full items-center gap-2 rounded-xl border border-white/25 bg-slate-950/75 px-3 py-2 text-left text-white shadow-lg backdrop-blur-md transition-colors hover:bg-slate-950/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 text-emerald-200">
          <Radio className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold">
            {selectionQuery.isError
              ? tx("t220")
              : selectionQuery.data?.enabled && selectionQuery.data?.allowed
                 ? statusLabels[playbackState][0]
                : tx("t221")}
          </span>
          <span className="mt-0.5 block text-[11px] text-white/75">
            {selectionQuery.isError ? tx("t222") : blocked ? blockedReason : statusLabels[playbackState][1]}
          </span>
        </span>
      </button>
    </div>
  );
}
