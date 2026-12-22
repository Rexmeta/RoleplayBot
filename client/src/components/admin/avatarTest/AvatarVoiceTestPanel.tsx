import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import ManagedAvatarRoom from "@/components/chat/ManagedAvatarRoom";
import { AvatarSessionTiming } from "@/components/chat/AvatarSessionTiming";
import { avatarTestReady, avatarTestTerminal } from "@shared/avatar/adminAvatarTest";
import type { AvatarVoiceChoice, AvatarVoiceTestCatalogPage, AvatarVoiceTestSession } from "@shared/avatar/voiceTest";
import type { PersonaVoice } from "@shared/avatar/personaAvatar";

const genderLabelKeys = {
  male: "admin.contentManagement.persona.avatarPanels.voiceGenderMale",
  female: "admin.contentManagement.persona.avatarPanels.voiceGenderFemale",
  neutral: "admin.contentManagement.persona.avatarPanels.voiceGenderNeutral",
  unclassified: "admin.contentManagement.persona.avatarPanels.voiceGenderUnclassified",
} as const;
type Props = {
  target: string;
  initialVoice?: AvatarVoiceChoice;
  initialVoiceName?: string;
  onActivityChange?: (active: boolean) => void;
};

function diagnosticError(error: unknown, t: (key: string) => string) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("avatar_voice_test_unsupported")) return t("admin.contentManagement.persona.avatarPanels.voiceUnsupported");
  try {
    // apiRequest includes the HTTP status before the validated BFF error body.
    const result = JSON.parse(message.slice(message.indexOf(": ") + 2));
    if (typeof result.error === "string" && result.error !== result.code) return result.error;
  } catch { /* Use the diagnostic fallback below. */ }
  return t("admin.contentManagement.persona.avatarPanels.voiceRequestFailed");
}

export function AvatarVoiceTestPanel({ target, initialVoice, initialVoiceName, onActivityChange }: Props) {
  const { t } = useTranslation();
  const base = `/api/live-avatar/voice-test/${encodeURIComponent(target)}`;
  const [choice, setChoice] = useState<AvatarVoiceChoice | undefined>(initialVoice);
  const [voices, setVoices] = useState<PersonaVoice[]>([]);
  const [status, setStatus] = useState<AvatarVoiceTestCatalogPage["status"]>();
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [catalogOffset, setCatalogOffset] = useState(0);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [catalogError, setCatalogError] = useState(false);
  const [checking, setChecking] = useState(true);
  const [session, setSession] = useState<AvatarVoiceTestSession | null>(null);
  const [playbackId, setPlaybackId] = useState<string>();
  const [roomId, setRoomId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const pending = useRef(false);
  const catalogPending = useRef(false);
  const sessionRef = useRef<AvatarVoiceTestSession | null>(null);
  const activity = useRef(onActivityChange);
  activity.current = onActivityChange;
  const initialVoiceId = initialVoice?.voiceId;
  const initialGender = initialVoice?.gender;
  useEffect(() => {
    setChoice(initialVoiceId ? { voiceId: initialVoiceId, ...(initialGender ? { gender: initialGender } : {}) } : undefined);
  }, [initialVoiceId, initialGender]);
  const active = !!session && !avatarTestTerminal(session);
  const endpoint = session ? `${base}/sessions/${encodeURIComponent(session.id)}` : null;
  const readyId = session && avatarTestReady(session) ? session.id : undefined;
  useEffect(() => {
    if (readyId && readyId === playbackId) setRoomId(readyId);
  }, [readyId, playbackId]);
  const saveSession = useCallback((value: AvatarVoiceTestSession | null) => {
    sessionRef.current = value;
    if (mounted.current) setSession(value);
  }, []);

  const loadVoices = useCallback(async (offset: number) => {
    if (catalogPending.current) return;
    catalogPending.current = true;
    setCatalogOffset(offset);
    setLoadingVoices(true);
    setCatalogError(false);
    try {
      const response = await apiRequest("GET", `${base}/voices?offset=${offset}`);
      const data: AvatarVoiceTestCatalogPage = await response.json();
      if (!mounted.current) return;
      setStatus(data.status);
      setVoices(previous => Array.from(new Map((offset === 0 ? data.voices : [...previous, ...data.voices])
        .map(voice => [voice.id, voice])).values()));
      setNextOffset(data.nextOffset);
    } catch {
      if (mounted.current) setCatalogError(true);
    } finally {
      catalogPending.current = false;
      if (mounted.current) setLoadingVoices(false);
    }
  }, [base]);

  useEffect(() => {
    activity.current?.(busy || active);
    return () => { activity.current?.(false); };
  }, [busy, active]);

  const keepaliveEnd = useCallback(() => {
    const current = sessionRef.current;
    if (!current || avatarTestTerminal(current)) return;
    const token = localStorage.getItem("authToken");
    void fetch(`${base}/sessions/${encodeURIComponent(current.id)}/end`, {
      method: "POST", keepalive: true, credentials: "include",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: "{}",
    }).catch(() => {});
  }, [base]);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    void loadVoices(0);
    void apiRequest("GET", `${base}/session`).then(response => response.json()).then(value => {
      if (!cancelled) saveSession(value);
    }).catch(() => {}).finally(() => { if (!cancelled) setChecking(false); });
    window.addEventListener("pagehide", keepaliveEnd);
    return () => {
      mounted.current = false;
      cancelled = true;
      window.removeEventListener("pagehide", keepaliveEnd);
      setTimeout(() => { if (!mounted.current) keepaliveEnd(); }, 0);
    };
  }, [base, keepaliveEnd, loadVoices, saveSession]);

  useEffect(() => {
    if (!endpoint || !active || busy) return;
    let cancelled = false, polling = false;
    const timer = window.setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const response = await apiRequest("GET", endpoint);
        const next: AvatarVoiceTestSession = await response.json();
        if (!cancelled && next.id === sessionRef.current?.id && !avatarTestTerminal(sessionRef.current)) saveSession(next);
      } catch {
        if (!cancelled) setError(t("admin.contentManagement.persona.avatarPanels.voiceStatusReadFailed"));
      } finally { polling = false; }
    }, 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [active, busy, endpoint, saveSession, t]);

  async function start() {
    if (pending.current || checking || (sessionRef.current && !avatarTestTerminal(sessionRef.current))) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await apiRequest("POST", `${base}/sessions`, choice ? { voice: choice } : {});
      const next: AvatarVoiceTestSession = await response.json();
      saveSession(next);
      if (mounted.current) setPlaybackId(next.id);
      else keepaliveEnd();
    } catch (cause) {
      if (mounted.current) setError(diagnosticError(cause, t));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function end() {
    if (pending.current || !endpoint) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await apiRequest("POST", `${endpoint}/end`, {});
      const next: AvatarVoiceTestSession = await response.json();
      saveSession(next);
    } catch (cause) {
      if (mounted.current) setError(diagnosticError(cause, t));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const knownChoice = voices.find(voice => voice.id === choice?.voiceId);
  const request = session?.requestedVoice;
  const requestedLabel = request && (voices.find(voice => voice.id === request.voiceId)?.name ||
    (request.voiceId === initialVoice?.voiceId && initialVoiceName) || request.voiceId);
  const invalidChoice = !!choice && (status === "unsupported" || status === "unconfigured" || status === "unavailable");
  const catalogWarning = status === "unsupported"
    ? t("admin.contentManagement.persona.avatarPanels.voiceCatalogUnsupported")
    : status === "unavailable" || status === "unconfigured"
      ? t("admin.contentManagement.persona.avatarPanels.voiceCatalogUnavailable")
      : "";
  return <section className="space-y-3 rounded-md border p-3" aria-label={t("admin.contentManagement.persona.avatarPanels.voiceTestAria")}>
    <h4 className="font-semibold">{t("admin.contentManagement.persona.avatarPanels.voiceTestTitle")}</h4>
    <p className="text-sm text-muted-foreground">
      {t("admin.contentManagement.persona.avatarPanels.voiceTestDesc")}
    </p>
    <label className="block text-sm font-medium">
      {t("admin.contentManagement.persona.avatarPanels.voiceModelLabel")}
      <select className="mt-1 h-10 w-full rounded-md border bg-background px-2 text-sm sm:max-w-md"
        value={choice?.voiceId ?? ""} disabled={busy || active} onChange={event => {
          const voice = voices.find(item => item.id === event.target.value);
          setChoice(voice ? { voiceId: voice.id, ...(voice.gender === "unclassified" ? {} : { gender: voice.gender }) } : undefined);
        }}>
        <option value="">{t("admin.contentManagement.persona.avatarPanels.providerDefaultVoice")}</option>
        {choice && !knownChoice && <option value={choice.voiceId}>{t("admin.contentManagement.persona.avatarPanels.personaSelectedSuffix", { name: initialVoiceName || choice.voiceId })}</option>}
        {voices.map(voice => <option key={voice.id} value={voice.id}>{voice.name} · {t(genderLabelKeys[voice.gender])}</option>)}
      </select>
    </label>
    {loadingVoices && <p role="status" className="text-sm text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.loadingVoices")}</p>}
    {catalogWarning && <p role="status" className="text-sm text-muted-foreground">{catalogWarning}</p>}
    {catalogError && <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-destructive">{t("admin.contentManagement.persona.avatarPanels.loadVoicesFailed")}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => void loadVoices(catalogOffset)}>{t("admin.contentManagement.persona.avatarPanels.reloadVoices")}</Button>
    </div>}
    {status === "available" && !loadingVoices && !catalogError && voices.length === 0 && nextOffset === null &&
      <p role="status" className="text-sm text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.noVoicesAvailable")}</p>}
    {nextOffset !== null && !catalogError && <Button type="button" size="sm" variant="outline" disabled={loadingVoices}
      onClick={() => void loadVoices(nextOffset)}>{t("admin.contentManagement.persona.avatarPanels.loadMoreVoices")}</Button>}
    <div className="flex flex-wrap items-center gap-2">
      {!active && <Button type="button" onClick={() => void start()} disabled={busy || checking || invalidChoice}>
        {busy ? t("admin.contentManagement.persona.avatarPanels.connectingRouter") : t("admin.contentManagement.persona.avatarPanels.testWithSelectedVoice")}
      </Button>}
      {active && <Button type="button" variant="outline" onClick={() => void end()} disabled={busy || session.stopRequested}>
        {session.stopRequested ? t("admin.contentManagement.persona.avatarPanels.endingVoiceTest") : t("admin.contentManagement.persona.avatarPanels.endVoiceTest")}
      </Button>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {session && <p role="status" className="text-sm text-muted-foreground">
      {t("admin.contentManagement.persona.avatarPanels.requestedVoiceStatus", {
        voice: requestedLabel || t("admin.contentManagement.persona.avatarPanels.providerDefaultVoice"),
        state: session.cleanupPending
          ? t("admin.contentManagement.persona.avatarPanels.stateCleaning")
          : active
            ? t("admin.contentManagement.persona.avatarPanels.stateRunning")
            : t("admin.contentManagement.persona.avatarPanels.stateEnded"),
      })}
    </p>}
    {session && <AvatarSessionTiming timing={session.timing} />}
    {active && endpoint && playbackId !== session.id && !session.stopRequested &&
      <p className="text-sm text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.existingVoiceTestRemaining")}</p>}
    {active && endpoint && roomId === session.id && !session.stopRequested &&
      <div className="h-80 overflow-hidden rounded-md"><ManagedAvatarRoom endpoint={endpoint} onError={setError} /></div>}
  </section>;
}
