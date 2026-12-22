import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { avatarTestReady, avatarTestTerminal, type AvatarTestPreflight, type AvatarTestSession } from "@shared/avatar/adminAvatarTest";
import ManagedAvatarRoom from "@/components/chat/ManagedAvatarRoom";
import { AvatarSessionTiming } from "@/components/chat/AvatarSessionTiming";

const base = "/api/live-avatar/stock/anam-persona-default/test";
export function AnamAvatarTestPanel({ onActivityChange }: { onActivityChange?: (active: boolean) => void }) {
  const { t } = useTranslation();
  const [preflight, setPreflight] = useState<AvatarTestPreflight>();
  const [session, setSession] = useState<AvatarTestSession>();
  const [playbackSessionId, setPlaybackSessionId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const [timingReportFailed, setTimingReportFailed] = useState(false);
  useEffect(() => { setTimingReportFailed(false); }, [session?.id]);
  const sessionRef = useRef<AvatarTestSession>();
  const creating = useRef(false);
  const mounted = useRef(false);
  const terminal = !!session && avatarTestTerminal(session);
  const activityRef = useRef(onActivityChange);
  activityRef.current = onActivityChange;
  useEffect(() => { activityRef.current?.(busy || uncertain || !!session && !terminal); }, [busy, uncertain, session, terminal]);
  const refresh = useCallback(async () => {
    try {
      const response = await apiRequest("GET", `${base}/preflight`);
      const data = await response.json() as AvatarTestPreflight;
      if (!mounted.current) return;
      setPreflight(data);
      setUncertain(false);
      const recovered = data.sessions.find(s => !avatarTestTerminal(s));
      if (recovered) { sessionRef.current = recovered; setSession(recovered); }
    } catch { /* Session discovery is optional; manual connections go to the router. */ }
  }, []);
  const keepaliveEnd = () => {
    const current = sessionRef.current;
    if (!current || avatarTestTerminal(current)) return;
    const token = localStorage.getItem("authToken");
    void fetch(`${base}/sessions/${encodeURIComponent(current.id)}/end`, {
      method: "POST", keepalive: true, credentials: "include",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: "{}",
    }).catch(() => {});
  };
  useEffect(() => {
    mounted.current = true;
    void refresh();
    const hide = () => keepaliveEnd();
    window.addEventListener("pagehide", hide);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", hide);
      setTimeout(() => { if (!mounted.current) keepaliveEnd(); }, 0);
    };
  }, [refresh]);
  useEffect(() => {
    if (!session || terminal) return;
    let polling = false, cancelled = false;
    const timer = setInterval(() => {
      if (polling) return;
      polling = true;
      void apiRequest("GET", `${base}/sessions/${encodeURIComponent(session.id)}`)
        .then(response => response.json()).then((next: AvatarTestSession) => {
          if (cancelled) return;
          sessionRef.current = next; setSession(next);
          if (avatarTestTerminal(next)) void refresh();
        }).catch(() => { if (!cancelled) setError(t("admin.contentManagement.persona.avatarPanels.anamStatusFailed")); })
        .finally(() => { polling = false; });
    }, 2000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [session?.id, terminal, refresh, t]);
  const start = async () => {
    if (creating.current) return;
    creating.current = true; setBusy(true); setError(""); setUncertain(true);
    try {
      const response = await apiRequest("POST", `${base}/sessions`, {});
      const next = await response.json() as AvatarTestSession;
      sessionRef.current = next;
      if (!mounted.current) { keepaliveEnd(); return; }
      setSession(next); setPlaybackSessionId(next.id); setUncertain(false);
    } catch {
      if (mounted.current) {
        setError(t("admin.contentManagement.persona.avatarPanels.anamConnectFailed"));
        setUncertain(false);
      }
    } finally {
      creating.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const end = async () => {
    if (!session) return;
    setBusy(true);
    try {
      const response = await apiRequest("POST", `${base}/sessions/${encodeURIComponent(session.id)}/end`, {});
      const next = await response.json() as AvatarTestSession;
      if (mounted.current) { sessionRef.current = next; setSession(next); }
    } catch { if (mounted.current) setError(t("admin.contentManagement.persona.avatarPanels.anamEndFailed")); }
    finally { if (mounted.current) setBusy(false); }
  };
  return <section className="space-y-3 border-t pt-4" aria-label={t("admin.contentManagement.persona.avatarPanels.anamSectionAria")}>
    <h4 className="font-semibold">{t("admin.contentManagement.persona.avatarPanels.anamTitle")}</h4>
    <p className="text-sm text-slate-600">{t("admin.contentManagement.persona.avatarPanels.anamDesc")}</p>
    <div className="flex gap-2">
      <Button type="button" disabled={busy || !!session && !terminal} onClick={() => void start()}>{t("admin.contentManagement.persona.avatarPanels.anamStart")}</Button>
      {session && !terminal && <Button type="button" variant="outline" disabled={busy} onClick={() => void end()}>{t("admin.contentManagement.persona.avatarPanels.anamEnd")}</Button>}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {session && <p role="status" className="text-sm">{session.status} · {session.rendererState} {session.cleanupPending ? t("admin.contentManagement.persona.avatarPanels.providerCleanupPending") : ""}</p>}
    {session && <AvatarSessionTiming timing={session.timing} reportFailed={timingReportFailed} />}
    {session && !terminal && playbackSessionId !== session.id && <p className="text-sm text-amber-800">{t("admin.contentManagement.persona.avatarPanels.anamRecovered")}</p>}
    {session && playbackSessionId === session.id && avatarTestReady(session) && !terminal &&
      <div className="h-80 overflow-hidden rounded"><ManagedAvatarRoom endpoint={`${base}/sessions/${encodeURIComponent(session.id)}`}
        reportTiming onTimingReport={state => setTimingReportFailed(state === "failed")} onError={setError} /></div>}
  </section>;
}
