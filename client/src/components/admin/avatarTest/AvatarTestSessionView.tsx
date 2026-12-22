import { Check, CircleStop, Headphones, Loader2, Mic, MicOff, Send, Video } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAdminAvatarTest } from "./useAdminAvatarTest";
import { AvatarSessionTiming } from "@/components/chat/AvatarSessionTiming";

type TestState = ReturnType<typeof useAdminAvatarTest>;

export function AvatarTestSessionView({ test, assistantName = "Lucy" }: { test: TestState; assistantName?: string }) {
  const { t } = useTranslation();
  const { session } = test;
  if (!session) return null;
  const inputDisabled = !test.mediaConnected || !test.ready || !test.audioConfirmed || test.turnBusy ||
    test.stopping || test.recording || test.micPending;
  const sendText = () => {
    const text = test.message.trim();
    if (inputDisabled || !text) return;
    void test.sendTurn({ text, history: [] });
  };
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,.85fr)]">
    <div className="space-y-3">
      <div className="relative aspect-video overflow-hidden rounded-lg border bg-slate-950">
        <div ref={test.videoHost} className="absolute inset-0" />
        {!test.videoTrack && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-5 text-center text-slate-100">
          {test.connecting ? <Loader2 className="h-6 w-6 animate-spin" /> : <Video className="h-6 w-6 opacity-70" />}
          <p className="text-sm">{test.connecting
            ? t("admin.contentManagement.persona.avatarPanels.mediaConnecting")
            : test.ready
              ? t("admin.contentManagement.persona.avatarPanels.waitingVideoTrack")
              : t("admin.contentManagement.persona.avatarPanels.noActiveSession")}</p>
        </div>}
        {test.videoTrack && <div className="absolute bottom-3 left-3"><Badge>{t("admin.contentManagement.persona.avatarPanels.realAvatarVideoConnected")}</Badge></div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <span className={`h-2 w-2 rounded-full ${test.mediaConnected ? "bg-emerald-600" : "bg-amber-500"}`} />
          {test.pollFailed
            ? t("admin.contentManagement.persona.avatarPanels.statusPollFailed")
            : test.audioBlocked
              ? t("admin.contentManagement.persona.avatarPanels.statusAudioBlocked")
              : test.mediaConnected
                ? t("admin.contentManagement.persona.avatarPanels.statusMediaConnected")
                : test.connecting
                  ? t("admin.contentManagement.persona.avatarPanels.statusConnecting")
                  : session.cleanupPending
                    ? t("admin.contentManagement.persona.avatarPanels.statusCleanupPending")
                    : t("admin.contentManagement.persona.avatarPanels.statusSessionState", {
                        status: session.status,
                        renderer: session.rendererState || t("admin.contentManagement.persona.avatarPanels.rendererUnknown"),
                      })}
        </div>
        <div className="flex gap-2">
          {test.videoPlaybackBlocked && <Button type="button" size="sm" variant="outline" onClick={() => void test.startVideo()}>
            {t("admin.contentManagement.persona.avatarPanels.allowVideoPlayback")}
          </Button>}
          {test.audioBlocked && <Button type="button" size="sm" variant="outline" onClick={() => void test.startAudio()}>
            <Headphones className="mr-2 h-4 w-4" />{t("admin.contentManagement.persona.avatarPanels.allowAudioPlayback")}
          </Button>}
          <Button type="button" size="sm" variant="outline" onClick={test.retryConnection} disabled={test.connecting || test.stopping || !test.ready || test.stopped}>
            {t("admin.contentManagement.persona.avatarPanels.retryConnection")}
          </Button>
          {!test.terminal && <Button type="button" size="sm" variant="destructive" onClick={() => void test.stopSession()} disabled={test.stopping}>
            {test.stopping ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CircleStop className="mr-2 h-4 w-4" />}
            {test.stopping
              ? t("admin.contentManagement.persona.avatarPanels.stoppingCheck")
              : t("admin.contentManagement.persona.avatarPanels.stopTest")}
          </Button>}
        </div>
      </div>
      <div ref={test.audioHost} className="sr-only" aria-label={t("admin.contentManagement.persona.avatarPanels.avatarAudioOutputAria")} />
      <AvatarSessionTiming timing={session.timing} reportFailed={test.timingReportFailed} />
      <p className="text-xs text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.closeBrowserNotice")}</p>
    </div>

    <div className="flex min-h-[360px] flex-col rounded-lg border">
      <div className="border-b px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium">{t("admin.contentManagement.persona.avatarPanels.adminTurnTest")}</p>
          <Badge variant="outline">{session.status}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.turnTestSubtitle")}</p>
        <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs text-muted-foreground">
          <input className="mt-0.5 h-3.5 w-3.5 accent-primary" type="checkbox" checked={test.audioConfirmed} onChange={(event) => test.setAudioConfirmed(event.target.checked)} />
          <span>{t("admin.contentManagement.persona.avatarPanels.turnTestConsent")}</span>
        </label>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {test.conversation.length === 0 ? <div className="flex h-full min-h-40 flex-col items-center justify-center text-center">
          <div className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-primary"><Check className="h-5 w-5" /></div>
          <p className="text-sm font-medium">{t("admin.contentManagement.persona.avatarPanels.turnTestReadyPrompt")}</p>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.turnTestReadyHint")}</p>
        </div> : test.conversation.map((item, index) =>
          <div key={`${index}-${item.role}`} className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${item.role === "user" ? "ml-auto bg-primary text-primary-foreground" : "bg-muted"}`}>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide opacity-70">{item.role === "user" ? t("admin.contentManagement.persona.avatarPanels.adminSpeaker") : assistantName}</p>
            <p className="whitespace-pre-wrap break-words">{item.content}</p>
          </div>)}
        {test.turnBusy && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t("admin.contentManagement.persona.avatarPanels.generatingResponse")}</div>}
      </div>
      <div className="space-y-2 border-t p-3">
        <div className="flex gap-2">
          <input value={test.message} onChange={(event) => test.setMessage(event.target.value.slice(0, 500))} maxLength={500}
            disabled={inputDisabled} placeholder={t("admin.contentManagement.persona.avatarPanels.messagePlaceholder")}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              event.stopPropagation();
              const nativeEvent = event.nativeEvent as KeyboardEvent;
              if (event.shiftKey || nativeEvent.isComposing || nativeEvent.keyCode === 229) return;
              sendText();
            }}
            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" />
          <Button type="button" size="icon" aria-label={t("admin.contentManagement.persona.avatarPanels.sendTextAria")} disabled={inputDisabled || !test.message.trim()} onClick={sendText}><Send className="h-4 w-4" /></Button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.messageLimitHint", { length: test.message.length })}</span>
          <Button type="button" variant={test.recording ? "destructive" : "outline"} size="sm" onClick={() => void test.toggleRecording()}
            disabled={test.stopping || test.turnBusy || test.micPending || !test.mediaConnected || !test.ready || !test.audioConfirmed || test.pollFailed}>
            {test.recording ? <MicOff className="mr-2 h-4 w-4" /> : <Mic className="mr-2 h-4 w-4" />}
            {test.recording
              ? t("admin.contentManagement.persona.avatarPanels.sendRecording")
              : test.micPending
                ? t("admin.contentManagement.persona.avatarPanels.checkingMic")
                : t("admin.contentManagement.persona.avatarPanels.recordMax15s")}
          </Button>
        </div>
      </div>
    </div>
  </div>;
}
