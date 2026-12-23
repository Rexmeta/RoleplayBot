import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PersonaAvatarValidationPanel } from "@/components/admin/PersonaAvatarValidationPanel";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { canSubmitSeedCreation, personaSeedStateSchema, seedSourceIdentity, type PersonaSeedDraft, type PersonaSeedState } from "@shared/avatar/personaSeedLive";
import type { PersonaLiveAvatar } from "@shared/avatar/personaAvatar";
import { toMediaUrl } from "@/lib/mediaUrl";
import { PersonaSeedImagePreview } from "@/components/admin/PersonaSeedImagePreview";

type Candidate = NonNullable<PersonaSeedState["options"]>["candidates"][number];

const basePath = (personaId: string) =>
  `/api/admin/personas/live-avatar/personas/${encodeURIComponent(personaId)}/seed`;

function messageFor(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  try {
    const payload = JSON.parse(message.replace(/^\d{3}:\s*/, ""));
    if (typeof payload?.avatarRouter?.code === "string" && typeof payload?.avatarRouter?.error === "string") {
      return i18n.t("admin.contentManagement.persona.seedLive.routerResponse", { code: payload.avatarRouter.code, error: payload.avatarRouter.error });
    }
  } catch { /* Local/transport failures have no Router response. */ }
  if (/persona_seed_save_image_first/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errSaveImageFirst");
  if (/persona_seed_reset_blocked/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errResetBlocked");
  if (/persona_seed_reset_stale/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errResetStale");
  if (/persona_seed_creation_blocked/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errCreationBlocked");
  if (/persona_seed_register_first/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errRegisterFirst");
  if (/persona_seed_upload_mismatch/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errUploadMismatch");
  if (/persona_seed_image_unavailable|persona_seed_source_unsupported/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errImageUnavailable");
  if (/persona_seed_consent_required/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errConsentRequired");
  if (/persona_seed_upload_avatar_test_upstream_(\d+)/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errUploadHttp", { status: message.match(/persona_seed_upload_avatar_test_upstream_(\d+)/)?.[1] });
  if (/persona_seed_upload_avatar_test_/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errUploadUnconfirmed");
  if (/avatar_test_upstream_(\d+)/.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errUpstreamHttp", { status: message.match(/avatar_test_upstream_(\d+)/)?.[1] });
  if (/403|scope|forbidden/i.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errPermission");
  if (/fetch|network/i.test(message)) return i18n.t("admin.contentManagement.persona.seedLive.errNetwork");
  return i18n.t("admin.contentManagement.persona.seedLive.errGeneric");
}

const failureStageKey = (stage: string) => `admin.personaSeed.failureStage.${
  ["create", "status", "delete", "configuration", "inspection", "regeneration", "verification"].includes(stage) ? stage : "unknown"}`;
const stageLabelKeys: Record<PersonaSeedState["stage"], string> = {
  idle: "admin.contentManagement.persona.seedLive.stageIdle",
  registering: "admin.contentManagement.persona.seedLive.stageRegistering",
  registered: "admin.contentManagement.persona.seedLive.stageRegistered",
  creating: "admin.contentManagement.persona.seedLive.stageCreating",
  submitted: "admin.contentManagement.persona.seedLive.stageSubmitted",
};
const statusLabelKeys: Record<Candidate["status"], string> = {
  queued: "admin.contentManagement.persona.seedLive.statusQueued",
  submitting: "admin.contentManagement.persona.seedLive.statusSubmitting",
  processing: "admin.contentManagement.persona.seedLive.statusProcessing",
  ready: "admin.contentManagement.persona.seedLive.statusReady",
  failed: "admin.contentManagement.persona.seedLive.statusFailed",
  reconciliation_required: "admin.contentManagement.persona.seedLive.statusReconciliation",
  deleting: "admin.contentManagement.persona.seedLive.statusDeleting",
  deleted: "admin.contentManagement.persona.seedLive.statusDeleted",
};

export function PersonaSeedLivePanel({ personaId, source, draft, onDraftChange, onSelect, onActivityChange }: {
  personaId: string; source: string; draft: PersonaSeedDraft | null;
  onDraftChange: (draft: PersonaSeedDraft | null) => void;
  onSelect: (avatar: PersonaLiveAvatar | null) => void;
  onActivityChange?: (active: boolean) => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const identity = `${user?.id ?? ""}|${personaId}|${seedSourceIdentity(source)}`;
  const identityRef = useRef(identity);
  const epochRef = useRef(0);
  // Bump the epoch synchronously during render so late responses are discarded before effects run.
  if (identityRef.current !== identity) { identityRef.current = identity; epochRef.current++; }
  const mountedRef = useRef(false);
  const postingRef = useRef(false);
  const requestRef = useRef(0);
  const effectIdentityRef = useRef(identity);
  const [state, setState] = useState<PersonaSeedState | null>(null);
  const [uncertainFence, setUncertainFence] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [transferConfirmed, setTransferConfirmed] = useState(false);
  const [costConfirmed, setCostConfirmed] = useState(false);
  const [likeness, setLikeness] = useState<"synthetic" | "real_person">("synthetic");
  const [consentReference, setConsentReference] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [validateOpen, setValidateOpen] = useState<string | null>(null);
  const [validationBusy, setValidationBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const cbRef = useRef({ onDraftChange, onSelect, onActivityChange });
  cbRef.current = { onDraftChange, onSelect, onActivityChange };

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; epochRef.current++; };
  }, []);

  const url = (suffix = "") => `${basePath(personaId)}${suffix}?source=${encodeURIComponent(source)}`;
  const live = (epoch: number) => mountedRef.current && epochRef.current === epoch;

  const apply = (next: PersonaSeedState) => {
    setState(next);
    cbRef.current.onDraftChange(next.draft);
  };

  const refresh = async (quiet = false) => {
    if (postingRef.current) return;
    const epoch = epochRef.current;
    const request = ++requestRef.current;
    if (!quiet) { setLoading(true); setError(""); }
    try {
      const response = await apiRequest("GET", url());
      const next = personaSeedStateSchema.parse(await response.json());
      if (!live(epoch) || requestRef.current !== request) return;
      apply(next);
      if (!next.uncertain) setUncertainFence(false);
      if (!quiet) setNotice(t("admin.contentManagement.persona.seedLive.noticeRefreshed"));
    } catch (cause) {
      if (live(epoch) && requestRef.current === request && !quiet) setError(messageFor(cause));
    } finally { if (live(epoch) && requestRef.current === request) setLoading(false); }
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // Source/persona/user change: clear everything, then read-only hydration.
  useEffect(() => {
    setState(null); setUncertainFence(false); setError(""); setNotice("");
    setRightsConfirmed(false); setTransferConfirmed(false); setCostConfirmed(false);
    setLikeness("synthetic"); setConsentReference(""); setSelectedId(null); setValidateOpen(null);
    setResetOpen(false);
    setBusy(false); setLoading(false);
    if (effectIdentityRef.current !== identity) {
      cbRef.current.onSelect(null);
      cbRef.current.onDraftChange(null);
      effectIdentityRef.current = identity;
    }
    if (source && personaId && user?.id) void refreshRef.current();
  }, [identity]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = state?.stage === "submitted" && !state.options ||
    Boolean(state?.options?.candidates.some(c => c.status === "queued" || c.status === "submitting" || c.status === "processing"));
  useEffect(() => {
    if (!pending) return;
    const id = window.setInterval(() => { if (!postingRef.current) void refreshRef.current(true); }, 4000);
    return () => window.clearInterval(id);
  }, [pending, identity]);

  const uncertain = uncertainFence || Boolean(state?.uncertain);
  useEffect(() => {
    cbRef.current.onActivityChange?.(validationBusy || busy || loading || uncertain || state?.stage === "registering" || state?.stage === "creating");
  }, [validationBusy, busy, loading, uncertain, state?.stage]);

  const post = async (suffix: string, body: unknown, ok: string, onSuccess?: () => void) => {
    if (postingRef.current) return;
    postingRef.current = true;
    ++requestRef.current;
    const epoch = epochRef.current;
    setBusy(true); setLoading(false); setError(""); setNotice("");
    try {
      const response = await apiRequest("POST", url(suffix), body);
      const next = personaSeedStateSchema.parse(await response.json());
      if (!live(epoch)) return;
      apply(next);
      if (next.uncertain) setUncertainFence(true);
      setNotice(ok);
      onSuccess?.();
    } catch (cause) {
      if (!live(epoch)) return;
      const msg = cause instanceof Error ? cause.message : "";
      if (/persona_seed_upload_|persona_seed_image_unavailable|persona_seed_source_unsupported/.test(msg)) {
        setNotice(t("admin.contentManagement.persona.seedLive.noticeUploadStopped"));
      } else if (!/persona_seed_save_image_first|persona_seed_reset_blocked|persona_seed_reset_stale|persona_seed_creation_blocked|persona_seed_register_first|persona_seed_consent_required/.test(msg)) {
        setUncertainFence(true);
        setNotice(t("admin.contentManagement.persona.seedLive.noticeUncertain"));
      }
      setError(messageFor(cause));
    } finally {
      postingRef.current = false;
      if (live(epoch)) setBusy(false);
    }
  };

  const consentOk = likeness !== "real_person" || Boolean(consentReference.trim());
  const canRegister = Boolean(source && rightsConfirmed && transferConfirmed && consentOk && !busy && !loading && !validationBusy && !uncertain &&
    (!state || state.stage === "idle" || !state.draft));
  const registeredDraft = state ? state.draft : draft;
  const creationAllowed = state ? canSubmitSeedCreation(state) : Boolean(draft);
  const retryAllowed = creationAllowed && Boolean(state?.options?.candidates.length || state?.stage === "creating" || state?.stage === "submitted");
  const canCreate = creationAllowed && costConfirmed && !busy && !loading && !validationBusy;
  const canUploadAndCreate = Boolean(source && rightsConfirmed && transferConfirmed && consentOk && costConfirmed &&
    !busy && !loading && !validationBusy);
  const previewUrl = registeredDraft
    ? `${url("/image")}&imageAssetId=${encodeURIComponent(registeredDraft.imageAssetId)}&imageVersion=${registeredDraft.imageVersion}`
    : toMediaUrl(source);
  const canReset = Boolean(state?.draft && state.options && !busy && !loading && !validationBusy && !uncertain &&
    state.stage !== "registering" &&
    ((state.stage !== "submitted" && state.stage !== "creating") || state.options.candidates.length > 0) &&
    state.options.candidates.every(c => ["ready", "failed", "deleted"].includes(c.status) &&
      c.nextAction !== "reconcile" && c.failure?.creationOutcome !== "unknown" &&
      c.failure?.nextAction !== "operator_reconcile"));

  const registration = () => ({
    rightsConfirmed: true, transferConfirmed: true, likeness,
    ...(likeness === "real_person" ? { consentReference: consentReference.trim() } : {}),
  });
  const register = () => canRegister && void post("", registration(),
    t("admin.contentManagement.persona.seedLive.noticeRegistered"));
  const uploadAndCreate = () => {
    if (!canUploadAndCreate) return;
    setCostConfirmed(false);
    void post("/create", { costConfirmed: true, registration: registration() },
      t("admin.contentManagement.persona.seedLive.noticeUploadAndCreate"));
  };
  const create = () => {
    if (!canCreate) return;
    setCostConfirmed(false);
    void post("/create", { costConfirmed: true }, t("admin.contentManagement.persona.seedLive.noticeCreated"));
  };
  const reset = () => canReset && void post("/reset", { confirmed: true, draft: state!.draft },
    t("admin.contentManagement.persona.seedLive.noticeReset"), () => {
      setRightsConfirmed(false); setTransferConfirmed(false); setCostConfirmed(false);
      setLikeness("synthetic"); setConsentReference(""); setSelectedId(null); setValidateOpen(null);
      setResetOpen(false);
      cbRef.current.onSelect(null);
    });

  const select = (c: Candidate) => {
    if (!state?.draft || busy || validationBusy || c.status === "deleting" || c.status === "deleted") return;
    const verified = c.canActivate && c.liveReference?.avatarAssetId === c.avatarAssetId;
    setSelectedId(c.avatarAssetId);
    onSelect({
      kind: "custom", assetId: c.avatarAssetId, providerId: "tavus", voiceMode: "roleplayx", activation: "draft",
      validationStatus: verified ? "live_verified" : "unverified", projectId: state.draft.projectId,
      seedImageAssetId: state.draft.imageAssetId, seedImageVersion: state.draft.imageVersion,
      seedSourceFingerprint: state.draft.sourceFingerprint,
    });
  };

  return <section className="rounded-md border border-slate-200 bg-white p-4" aria-labelledby="persona-seed-live-title" data-testid="panel-persona-seed-live">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 id="persona-seed-live-title" className="text-sm font-bold text-slate-900">{t("admin.contentManagement.persona.seedLive.title")}</h4>
        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600">{t("admin.contentManagement.persona.seedLive.subtitle")}</p>
      </div>
      <Button type="button" size="sm" variant="outline" onClick={() => void refresh()} disabled={loading || busy || !source} data-testid="button-seed-refresh">
        <RefreshCw className="mr-2 h-4 w-4" />{loading ? t("admin.contentManagement.persona.seedLive.checking") : t("admin.contentManagement.persona.seedLive.checkStatus")}
      </Button>
    </div>
    <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
      {t("admin.contentManagement.persona.seedLive.routerOwnershipNotice")}
    </p>
    {!source && <p className="mt-3 text-xs text-slate-600">{t("admin.contentManagement.persona.seedLive.saveImageFirstHint")}</p>}
    {source && previewUrl && <PersonaSeedImagePreview key={previewUrl} url={previewUrl} registered={Boolean(registeredDraft)} version={registeredDraft?.imageVersion} />}
    {loading && !state && <div className="mt-3 h-14 animate-pulse rounded-md bg-slate-100" />}
    {state && <div className={`mt-3 grid gap-2 rounded-md border p-3 text-xs sm:grid-cols-3 ${uncertain ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"}`} data-testid="status-seed-state">
      <p><span className="font-semibold">{t("admin.contentManagement.persona.seedLive.stageLabel")}</span><br />{t(stageLabelKeys[state.stage])}</p>
      <p><span className="font-semibold">{t("admin.contentManagement.persona.seedLive.imageVersionLabel")}</span><br />{state.draft ? `v${state.draft.imageVersion}` : t("admin.contentManagement.persona.seedLive.unregistered")}</p>
      <p><span className="font-semibold">{t("admin.contentManagement.persona.seedLive.nextActionLabel")}</span><br />{state.options?.nextAction ??
        (state.stage === "submitted"
          ? t("admin.contentManagement.persona.seedLive.nextSubmitted")
          : state.draft
            ? t("admin.contentManagement.persona.seedLive.nextNeedCreate")
            : t("admin.contentManagement.persona.seedLive.nextNeedRegister"))}</p>
    </div>}
    {state?.stage === "registered" && !uncertain && <p role="status" className="mt-2 text-xs text-slate-700" data-testid="status-seed-transmission">{t("admin.contentManagement.persona.seedLive.transmissionRegistered")}</p>}
    {state?.stage === "submitted" && !uncertain && <p role="status" className="mt-2 text-xs text-slate-700" data-testid="status-seed-transmission">{t("admin.contentManagement.persona.seedLive.transmissionSubmitted")}</p>}
    {uncertain && <div role="alert" className="mt-3 flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
      <AlertTriangle className="h-4 w-4 shrink-0" /><p>{t("admin.contentManagement.persona.seedLive.uncertainAlert")}</p>
    </div>}

    {!registeredDraft && source && <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
      <fieldset className="text-xs font-semibold text-slate-700">
        <legend>{t("admin.contentManagement.persona.avatarCreation.likenessLegend")}</legend>
        <div className="mt-1 flex items-center gap-2">
          {(["synthetic", "real_person"] as const).map(v => <button key={v} type="button" aria-pressed={likeness === v} onClick={() => setLikeness(v)} data-testid={`button-likeness-${v}`}
            className={`rounded border px-3 py-1.5 font-normal ${likeness === v ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-200 text-slate-600"}`}>{v === "synthetic"
              ? t("admin.contentManagement.persona.avatarCreation.likenessSynthetic")
              : t("admin.contentManagement.persona.avatarCreation.likenessReal")}</button>)}
        </div>
      </fieldset>
      {likeness === "real_person" && <label className="block text-xs font-semibold text-slate-700">{t("admin.contentManagement.persona.avatarCreation.consentRefLabel")}
        <input value={consentReference} onChange={e => setConsentReference(e.target.value.slice(0, 200))} maxLength={200} data-testid="input-seed-consent"
          className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal" placeholder={t("admin.contentManagement.persona.avatarCreation.consentRefPlaceholder")} />
      </label>}
      <div className="grid gap-2 text-xs text-slate-700 md:grid-cols-2">
        <Confirm checked={rightsConfirmed} onChange={setRightsConfirmed} label={t("admin.contentManagement.persona.avatarCreation.confirmRights")} />
        <Confirm checked={transferConfirmed} onChange={setTransferConfirmed} label={t("admin.contentManagement.persona.seedLive.confirmStoredTransfer")} />
        <Confirm checked={costConfirmed} onChange={setCostConfirmed} label={t("admin.contentManagement.persona.avatarCreation.confirmCost")} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={uploadAndCreate} disabled={!canUploadAndCreate} data-testid="button-seed-upload-create">{busy ? t("admin.contentManagement.persona.seedLive.uploadingAndCreating") : t("admin.contentManagement.persona.seedLive.uploadAndCreateButton")}</Button>
        <Button type="button" size="sm" variant="outline" onClick={register} disabled={!canRegister} data-testid="button-seed-register">{t("admin.contentManagement.persona.seedLive.registerSeedOnly")}</Button>
      </div>
      <p className="text-xs text-slate-600">{t("admin.contentManagement.persona.seedLive.uploadAndCreateHint")}</p>
    </div>}

    {registeredDraft && <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
      <Confirm checked={costConfirmed} onChange={setCostConfirmed} label={t("admin.contentManagement.persona.avatarCreation.confirmCost")} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" onClick={create} disabled={!canCreate} data-testid="button-seed-create">{busy
          ? t("admin.contentManagement.persona.avatarCreation.processing")
          : retryAllowed
            ? t("admin.contentManagement.persona.seedLive.requestRecreate")
            : t("admin.contentManagement.persona.seedLive.requestCreate")}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setResetOpen(true)} disabled={!canReset} data-testid="button-seed-reset">{t("admin.contentManagement.persona.seedLive.resetAndResubmit")}</Button>
        {!creationAllowed && <span className="text-xs text-slate-500">{t("admin.contentManagement.persona.seedLive.creationNotAllowed")}</span>}
      </div>
      <p role="note" className="text-xs text-slate-600" data-testid="text-seed-retry-available">{t("admin.contentManagement.persona.seedLive.retryAvailableNote")}</p>
      {!canReset && !busy && !loading && <p className="text-xs text-slate-500">{t("admin.contentManagement.persona.seedLive.resetBlockedNote")}</p>}
      {resetOpen && <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950" role="group" aria-label={t("admin.contentManagement.persona.seedLive.resetConfirmAria")}>
        <p>{t("admin.contentManagement.persona.seedLive.resetConfirmDesc")}</p>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setResetOpen(false)} disabled={busy}>{t("common.cancel")}</Button>
          <Button type="button" size="sm" onClick={reset} disabled={!canReset} data-testid="button-seed-reset-confirm">{t("admin.contentManagement.persona.seedLive.confirmReset")}</Button>
        </div>
      </div>}
    </div>}

    {state?.options && state.options.candidates.length > 0 && <ul className="mt-4 space-y-2">
      {state.options.candidates.map(c => {
        const verified = c.canActivate && c.liveReference?.avatarAssetId === c.avatarAssetId;
        const selectable = c.status !== "deleting" && c.status !== "deleted";
        return <li key={c.avatarAssetId} className={`rounded-md border p-3 text-xs ${selectedId === c.avatarAssetId ? "border-indigo-400 bg-indigo-50/50" : "border-slate-200"}`} data-testid={`card-seed-candidate-${c.avatarAssetId}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p><span className="font-semibold text-slate-800">{t(statusLabelKeys[c.status])}</span>
              <span className="ml-2 text-slate-500">{verified
                ? t("admin.contentManagement.persona.seedLive.candidateVerified")
                : t("admin.contentManagement.persona.seedLive.candidateUnverified")}</span></p>
            <div className="flex gap-2">
              {c.nextAction === "validate" && <Button type="button" size="sm" variant="outline" disabled={validationBusy || busy} onClick={() => setValidateOpen(validateOpen === c.avatarAssetId ? null : c.avatarAssetId)} aria-expanded={validateOpen === c.avatarAssetId} data-testid={`button-seed-validate-${c.avatarAssetId}`}>{validateOpen === c.avatarAssetId
                ? t("admin.contentManagement.persona.seedLive.playbackCheckClose")
                : t("admin.contentManagement.persona.seedLive.playbackCheckOpen")}</Button>}
              <Button type="button" size="sm" variant={selectedId === c.avatarAssetId ? "default" : "outline"} disabled={!selectable || !state.draft || validationBusy || busy} onClick={() => select(c)} data-testid={`button-seed-select-${c.avatarAssetId}`}>
                {selectedId === c.avatarAssetId
                  ? <><CheckCircle2 className="mr-1 h-4 w-4" />{t("admin.contentManagement.persona.seedLive.linkedToDraft")}</>
                  : t("admin.contentManagement.persona.seedLive.selectAsDraft")}
              </Button>
            </div>
          </div>
          {c.failure && <div role="note" className="mt-2 space-y-1 rounded border border-slate-200 bg-slate-50 p-2 text-slate-700" data-testid={`history-seed-failure-${c.avatarAssetId}`}>
            <p className="font-semibold">{t("admin.contentManagement.persona.seedLive.routerResultTitle")}</p>
            <p>{c.failure.messageKo || c.failure.message}</p>
            <p>{t("admin.contentManagement.persona.seedLive.failureMeta", { code: c.failure.code, stage: t(failureStageKey(c.failure.stage)) })}{c.failure.trainingImageStage ? t("admin.contentManagement.persona.seedLive.failureImageStage", { stage: t(failureStageKey(c.failure.trainingImageStage)) }) : ""}{c.failure.providerHttpStatus !== null ? ` · HTTP ${c.failure.providerHttpStatus}` : ""}</p>
          </div>}
          {validateOpen === c.avatarAssetId && c.nextAction === "validate" &&
            <PersonaAvatarValidationPanel assetId={c.avatarAssetId} assetName={t("admin.contentManagement.persona.seedLive.seedLiveAvatarName")} onReported={() => void refresh()} onActivityChange={setValidationBusy} />}
        </li>;
      })}
    </ul>}
    {(selectedId || draft) && <p className="mt-2 text-xs text-slate-500">{t("admin.contentManagement.persona.seedLive.draftOnlyNote")}</p>}
    {notice && <p role="status" className="mt-3 flex items-center gap-1 text-xs text-slate-600"><CheckCircle2 className="h-3.5 w-3.5" />{notice}</p>}
    {error && <div role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800" data-testid="text-seed-error"><p className="font-semibold">{t("admin.contentManagement.persona.seedLive.currentRequestError")}</p><p>{error}</p></div>}
  </section>;
}

function Confirm({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-slate-700"><input type="checkbox" className="mt-0.5 accent-indigo-700" checked={checked} onChange={e => onChange(e.target.checked)} /><span>{label}</span></label>;
}
