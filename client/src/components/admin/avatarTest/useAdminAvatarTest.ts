import { useCallback, useEffect, useRef, useState } from "react";
import i18n from "@/lib/i18n";
import { apiRequest } from "@/lib/queryClient";
import {
  AvatarTestPreflight,
  AvatarTestSession,
  avatarTestReady,
  avatarTestTerminal,
} from "@shared/avatar/adminAvatarTest";
import { useAvatarTestConversation } from "./useAvatarTestConversation";
import { useAvatarTestRoom } from "./useAvatarTestRoom";

const endpoint = "/api/live-avatar/test";
function friendlyError(cause: unknown): string {
  const code = (cause instanceof Error ? cause.message : "").toUpperCase();
  if (code.includes("SCOPE") || code.includes("FORBIDDEN") || code.includes("403")) return i18n.t("admin.contentManagement.persona.avatarPanels.errScope");
  if (code.includes("AI_NOT_READY") || code.includes("AI_UNAVAILABLE")) return i18n.t("admin.contentManagement.persona.avatarPanels.errAiNotReady");
  if (code.includes("WORKER") || code.includes("RENDERER")) return i18n.t("admin.contentManagement.persona.avatarPanels.errWorker");
  if (code.includes("LIMIT") || code.includes("QUOTA") || code.includes("429")) return i18n.t("admin.contentManagement.persona.avatarPanels.errLimit");
  if (code.includes("CREATION_UNCERTAIN")) return i18n.t("admin.contentManagement.persona.avatarPanels.errCreationUncertain");
  if (code.includes("SESSION_EXPIRED") || code.includes("410")) return i18n.t("admin.contentManagement.persona.avatarPanels.errSessionExpired");
  if (code.includes("NOT_READY")) return i18n.t("admin.contentManagement.persona.avatarPanels.errNotReady");
  if (code.includes("CLEANUP_PENDING")) return i18n.t("admin.contentManagement.persona.avatarPanels.errCleanupPending");
  if (code.includes("NETWORK") || code.includes("FAILED TO FETCH")) return i18n.t("admin.contentManagement.persona.avatarPanels.errNetwork");
  return i18n.t("admin.contentManagement.persona.avatarPanels.errGeneric");
}

async function get<T>(path: string, base = endpoint): Promise<T> {
  const response = await apiRequest("GET", `${base}${path}?_=${Date.now()}`);
  return response.json() as Promise<T>;
}

export function useAdminAvatarTest(endpoint = "/api/live-avatar/test") {
  const [preflight, setPreflight] = useState<AvatarTestPreflight | null>(null);
  const [session, setSession] = useState<AvatarTestSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [creationUncertainHold, setCreationUncertainHold] = useState(false);
  const [costConfirmed, setCostConfirmed] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState("");
  const [stopWarning, setStopWarning] = useState("");
  const [preflightError, setPreflightError] = useState("");
  const [pollFailed, setPollFailed] = useState(false);

  const sessionRef = useRef<AvatarTestSession | null>(null);
  const mountedRef = useRef(false);
  const stoppedRef = useRef(false);
  const pollFailedRef = useRef(false);
  const stoppingRef = useRef(false);
  const pollBusyRef = useRef(false);
  const creatingRef = useRef(false);
  const creationHoldRef = useRef(false);
  const endRequestedRef = useRef(new Set<string>());

  const setCurrentSession = useCallback((next: AvatarTestSession | null) => {
    sessionRef.current = next;
    if (mountedRef.current) setSession(next);
  }, []);
  const room = useAvatarTestRoom({
    endpoint,
    videoFit: "contain",
    session,
    sessionRef,
    mountedRef,
    stoppedRef,
    stoppingRef,
    pollFailedRef,
    onError: setError,
  });
  const isMediaReady = () => Boolean(room.mediaConnected && room.audioPlaybackReady &&
    !pollFailedRef.current && !stoppedRef.current && !stoppingRef.current);
  const mediaReady = isMediaReady();
  const conversation = useAvatarTestConversation({
    endpoint,
    sessionRef,
    mountedRef,
    stoppedRef,
    stoppingRef,
    isMediaReady,
    onError: setError,
  });

  const stopMicrophone = conversation.stopMicrophone;
  const disconnectMedia = room.disconnectMedia;
  const bestEffortEnd = useCallback(() => {
    stoppedRef.current = true;
    stopMicrophone();
    conversation.cancelTurn();
    disconnectMedia();
    const current = sessionRef.current;
    if (!current || avatarTestTerminal(current) || endRequestedRef.current.has(current.id)) return;
    endRequestedRef.current.add(current.id);
    const auth = localStorage.getItem("authToken");
    void fetch(`${endpoint}/sessions/${encodeURIComponent(current.id)}/end`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: "{}",
      credentials: "include",
      keepalive: true,
    }).catch(() => undefined);
  }, [conversation.cancelTurn, disconnectMedia, stopMicrophone, endpoint]);

  const loadPreflight = useCallback(async (initial = false) => {
    if (initial && mountedRef.current) setLoading(true);
    try {
      const result = await get<AvatarTestPreflight>("/preflight", endpoint);
      if (!result || typeof result.ready !== "boolean" || typeof result.aiReady !== "boolean" ||
          typeof result.creationUncertain !== "boolean" || !Array.isArray(result.sessions) ||
          !Array.isArray(result.missingScopes)) throw new Error("invalid preflight response");
      if (!mountedRef.current) return;
      setPreflight(result);
      setCreationUncertainHold(false);
      creationHoldRef.current = false;
      setPreflightError("");
      const current = sessionRef.current;
      if (current) {
        const fresh = result.sessions.find((item) => item.id === current.id);
        if (fresh) setCurrentSession(fresh);
      } else {
        const recoverable = result.sessions.find((item) => item.status === "active" || item.cleanupPending);
        if (recoverable) setCurrentSession(recoverable);
      }
    } catch (cause) {
      if (mountedRef.current) setPreflightError(friendlyError(cause));
    } finally {
      if (initial && mountedRef.current) setLoading(false);
    }
  }, [setCurrentSession, endpoint]);

  useEffect(() => {
    mountedRef.current = true;
    void loadPreflight(true);
    const onPageHide = () => bestEffortEnd();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("pagehide", onPageHide);
      stopMicrophone();
      conversation.cancelTurn();
      disconnectMedia();
      window.setTimeout(() => {
        if (!mountedRef.current) bestEffortEnd();
      }, 0);
    };
  }, [bestEffortEnd, conversation.cancelTurn, disconnectMedia, loadPreflight, stopMicrophone]);

  useEffect(() => {
    const activeId = session?.id;
    if (!activeId || avatarTestTerminal(session)) return;
    const poll = async () => {
      if (pollBusyRef.current || !mountedRef.current || sessionRef.current?.id !== activeId || avatarTestTerminal(sessionRef.current)) return;
      pollBusyRef.current = true;
      try {
        const fresh = await get<AvatarTestSession>(`/sessions/${encodeURIComponent(activeId)}`, endpoint);
        if (!mountedRef.current || sessionRef.current?.id !== activeId) return;
        setCurrentSession(fresh);
        pollFailedRef.current = false;
        setPollFailed(false);
        if (!avatarTestReady(fresh)) {
          stopMicrophone();
          disconnectMedia();
        }
      } catch (cause) {
        if (mountedRef.current && sessionRef.current?.id === activeId) {
          pollFailedRef.current = true;
          setPollFailed(true);
          stopMicrophone();
          disconnectMedia();
          setError(friendlyError(cause));
        }
      } finally {
        pollBusyRef.current = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 1500);
    return () => window.clearInterval(timer);
  }, [session?.id, session?.status, session?.cleanupPending, disconnectMedia, setCurrentSession, stopMicrophone, endpoint]);

  const refresh = async () => {
    setError("");
    setPreflightError("");
    await loadPreflight();
  };
  const createSession = async () => {
    if (creatingRef.current ||
        (session && !avatarTestTerminal(session))) return;
    creatingRef.current = true;
    setCreating(true);
    setError("");
    setStopWarning("");
    try {
      const response = await apiRequest("POST", `${endpoint}/sessions`, {});
      const created = await response.json() as AvatarTestSession;
      if (!mountedRef.current) {
        sessionRef.current = created;
        bestEffortEnd();
        return;
      }
      stoppedRef.current = false;
      setStopped(false);
      setCostConfirmed(false);
      pollFailedRef.current = false;
      setPollFailed(false);
      conversation.setConversation([]);
      setCurrentSession(created);
      await loadPreflight();
    } catch (cause) {
      if (mountedRef.current) {
        creationHoldRef.current = false;
        setCreationUncertainHold(false);
        setError(friendlyError(cause));
        await loadPreflight();
      }
    } finally {
      creatingRef.current = false;
      if (mountedRef.current) setCreating(false);
    }
  };

  const stopSession = async () => {
    const current = sessionRef.current;
    if (!current || stoppingRef.current) return;
    stoppedRef.current = true;
    stoppingRef.current = true;
    setStopped(true);
    setStopping(true);
    setStopWarning("");
    conversation.cancelTurn();
    stopMicrophone();
    disconnectMedia();
    try {
      if (!avatarTestTerminal(current)) {
        if (current.status === "active") {
          try { await apiRequest("POST", `${endpoint}/sessions/${encodeURIComponent(current.id)}/interrupt`, {}); } catch { /* end cancels the server turn */ }
        }
        await apiRequest("POST", `${endpoint}/sessions/${encodeURIComponent(current.id)}/end`, {});
        endRequestedRef.current.add(current.id);
      }
      let ended: AvatarTestSession | null = null;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        if (!mountedRef.current) return;
        ended = await get<AvatarTestSession>(`/sessions/${encodeURIComponent(current.id)}`, endpoint);
        setCurrentSession(ended);
        if (avatarTestTerminal(ended)) break;
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      if (mountedRef.current && (!ended || !avatarTestTerminal(ended))) {
        setStopWarning(i18n.t("admin.contentManagement.persona.avatarPanels.stopCleanupUnconfirmed"));
      }
      await loadPreflight();
    } catch (cause) {
      if (mountedRef.current) setStopWarning(i18n.t("admin.contentManagement.persona.avatarPanels.stopCheckFailed", { reason: friendlyError(cause) }));
    } finally {
      stoppingRef.current = false;
      if (mountedRef.current) setStopping(false);
    }
  };

  const recoverSession = (item: AvatarTestSession) => {
    disconnectMedia();
    stoppedRef.current = false;
    setStopped(false);
    pollFailedRef.current = false;
    setPollFailed(false);
    setStopWarning("");
    setError("");
    conversation.setAudioConfirmed(false);
    setCurrentSession(item);
    room.setConnectionAttempt((attempt) => attempt + 1);
  };
  const isReady = Boolean(session && avatarTestReady(session));
  const terminal = Boolean(session && avatarTestTerminal(session));
  const creationUncertain = Boolean(preflight?.creationUncertain || creationUncertainHold);

  return {
    preflight, session, loading, creating, creationUncertain, costConfirmed,
    setCostConfirmed, stopping, stopped, error, stopWarning, preflightError, pollFailed,
    connecting: room.connecting, mediaConnected: mediaReady, videoTrack: room.videoTrack, timingReportFailed: room.timingReportFailed,
    audioBlocked: room.audioBlocked, audioPlaybackReady: room.audioPlaybackReady,
    videoPlaybackBlocked: room.videoPlaybackBlocked, startVideo: room.startVideo,
    audioConfirmed: conversation.audioConfirmed, setAudioConfirmed: conversation.setAudioConfirmed,
    message: conversation.message, setMessage: conversation.setMessage, conversation: conversation.conversation,
    turnBusy: conversation.turnBusy, recording: conversation.recording, micPending: conversation.micPending,
    ready: isReady, recoverable: Boolean(session && !terminal), terminal,
    videoHost: room.videoHost, audioHost: room.audioHost, loadPreflight: refresh, createSession,
    sendTurn: conversation.sendTurn, toggleRecording: conversation.toggleRecording, stopSession,
    retryConnection: room.retryConnection, recoverSession, startAudio: room.startAudio,
  };
}
