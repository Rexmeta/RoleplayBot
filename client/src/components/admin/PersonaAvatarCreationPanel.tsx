import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";
import { AlertTriangle, CheckCircle2, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import type { PersonaAvatarCreationInput, PersonaAvatarCreationState } from "@shared/avatar/personaAvatarCreation";
import { toMediaUrl } from "@/lib/mediaUrl";

export type PersonaAvatarSource = {
  image: string;
  personaId: string;
};

async function readPersonaImage(image: string): Promise<string> {
  const url = new URL(toMediaUrl(image), window.location.origin);
  // Never send app credentials to an externally hosted existing persona image.
  if (url.protocol !== "https:" && url.origin !== window.location.origin) throw new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errImageUrl"));
  const response = url.origin === window.location.origin
    ? await apiRequest("GET", `${url.pathname}${url.search}`)
    : await fetch(url.href, { credentials: "omit", redirect: "error" });
  if (!response.ok) throw new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errReadDefault"));
  if (Number(response.headers.get("content-length")) > 4_500_000) throw new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errSizeLimit"));
  const blob = await response.blob();
  if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type) || blob.size > 4_500_000) {
    throw new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errFormatSize"));
  }
  const encoded = await imageAsBase64(new File([blob], "persona-default", { type: blob.type }));
  if (encoded.length > 6_000_000) throw new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errEncodedLimit"));
  return encoded;
}

const endpoint = "/api/admin/personas/live-avatar/creation";

function messageFor(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/persona_avatar_contract_upgrade_required/.test(message)) return i18n.t("admin.contentManagement.persona.avatarCreation.errUpgradeRequired");
  if (/403|scope|forbidden/i.test(message)) return i18n.t("admin.contentManagement.persona.avatarCreation.errPermission");
  if (/fetch|network/i.test(message)) return i18n.t("admin.contentManagement.persona.avatarCreation.errNetwork");
  return message || i18n.t("admin.contentManagement.persona.avatarCreation.errGeneric");
}

async function imageAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errReadFile")));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      if (comma < 0) reject(new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errEncoding")));
      else resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

function parseState(value: unknown): PersonaAvatarCreationState {
  if (!value || typeof value !== "object" || !("stage" in value) || !("uncertain" in value)) {
    throw new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errInvalidState"));
  }
  const state = value as PersonaAvatarCreationState;
  if (!["idle", "ingesting", "image_ready", "provisioning", "submitted"].includes(state.stage) ||
      typeof state.uncertain !== "boolean") throw new Error(i18n.t("admin.contentManagement.persona.avatarCreation.errInvalidState"));
  return state;
}

const stageLabelKeys: Record<PersonaAvatarCreationState["stage"], string> = {
  idle: "admin.contentManagement.persona.avatarCreation.stageIdle",
  ingesting: "admin.contentManagement.persona.avatarCreation.stageIngesting",
  image_ready: "admin.contentManagement.persona.avatarCreation.stageImageReady",
  provisioning: "admin.contentManagement.persona.avatarCreation.stageProvisioning",
  submitted: "admin.contentManagement.persona.avatarCreation.stageSubmitted",
};

export function PersonaAvatarCreationPanel({ onSubmitted, onActivityChange, source }: {
  onSubmitted: () => void;
  onActivityChange?: (active: boolean) => void;
  source?: PersonaAvatarSource;
}) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [likeness, setLikeness] = useState<"synthetic" | "real_person">("synthetic");
  const [consentReference, setConsentReference] = useState("");
  const [imageBase64, setImageBase64] = useState("");
  const [imageName, setImageName] = useState("");
  const [state, setState] = useState<PersonaAvatarCreationState | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [transferConfirmed, setTransferConfirmed] = useState(false);
  const [costConfirmed, setCostConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const submittedSource = useRef<string | null>(null);
  const effectiveName = source ? source.personaId.trim() : name.trim();
  const sourceKey = source ? JSON.stringify([source.image, effectiveName]) : "";
  const currentSource = useRef(sourceKey);
  currentSource.current = sourceKey;
  const sourceChanged = Boolean(source && submittedSource.current && submittedSource.current !== sourceKey);
  const mounted = useRef(false);
  const fileSequence = useRef(0);
  const onActivityChangeRef = useRef(onActivityChange);
  onActivityChangeRef.current = onActivityChange;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; fileSequence.current++; };
  }, []);
  useEffect(() => {
    if (!source) return;
    setRightsConfirmed(false); setTransferConfirmed(false); setCostConfirmed(false);
  }, [sourceKey]);

  const selectFile = async (file?: File) => {
    if (!file) return;
    if (state?.imageId && imageBase64 && state.stage !== "idle") return;
    const sequence = ++fileSequence.current;
    setError("");
    setImageBase64(""); setImageName("");
    setRightsConfirmed(false); setTransferConfirmed(false); setCostConfirmed(false);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 4_500_000) {
      setError(t("admin.contentManagement.persona.avatarCreation.errSelectFormat")); return;
    }
    try {
      const encoded = await imageAsBase64(file);
      if (!mounted.current || sequence !== fileSequence.current) return;
      if (encoded.length > 6_000_000) throw new Error(t("admin.contentManagement.persona.avatarCreation.errEncodedLimit"));
      setImageBase64(encoded);
      setImageName(file.name);
    } catch (cause) {
      if (!mounted.current || sequence !== fileSequence.current) return;
      setImageBase64("");
      setImageName("");
      setError(messageFor(cause));
    }
  };

  const reconcile = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiRequest("GET", endpoint);
      if (!mounted.current) return;
      setState(parseState(await response.json()));
      setNotice(t("admin.contentManagement.persona.avatarCreation.noticeReconciled"));
    } catch (cause) { if (mounted.current) setError(messageFor(cause)); }
    finally { if (mounted.current) setBusy(false); }
  };

  const pendingReview = state?.consentStatus === "pending_review";
  const resumeReady = state?.stage === "image_ready" &&
    (state.consentStatus === "verified" || state.consentStatus === "not_required");
  const imageLocked = Boolean(state?.imageId && imageBase64 && state.stage !== "idle");
  const blocked = Boolean(state?.uncertain || state?.stage === "ingesting" || state?.stage === "provisioning" || state?.stage === "submitted");
  const canSubmit = Boolean(effectiveName && effectiveName.length <= 80 && (source ? source.image : imageBase64) &&
    !sourceChanged && rightsConfirmed && transferConfirmed && costConfirmed &&
    (likeness !== "real_person" || consentReference.trim()) && !busy && !blocked && !pendingReview &&
    (!state || state.stage === "idle" || resumeReady));
  useEffect(() => {
    onActivityChangeRef.current?.(busy || Boolean(state?.uncertain) || state?.stage === "ingesting" || state?.stage === "provisioning");
  }, [busy, state]);

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true); setError(""); setNotice("");
    let postAttempted = false;
    try {
      const encoded = source ? await readPersonaImage(source.image) : imageBase64;
      if (!mounted.current || (source && currentSource.current !== sourceKey)) {
        if (mounted.current) setError(t("admin.contentManagement.persona.avatarCreation.errSourceChanged"));
        return;
      }
      const payload: PersonaAvatarCreationInput = {
        name: effectiveName, imageBase64: encoded, likeness: source ? "synthetic" : likeness,
        ...(!source && likeness === "real_person" ? { consentReference: consentReference.trim() } : {}),
        rightsConfirmed: true, transferConfirmed: true, costConfirmed: true,
      };
      postAttempted = true;
      submittedSource.current = sourceKey;
      const response = await apiRequest("POST", endpoint, payload);
      const result = await response.json() as { state: unknown };
      if (!mounted.current) return;
      const next = parseState(result.state);
      setState(next);
      if (next.stage === "submitted") {
        setNotice(t("admin.contentManagement.persona.avatarCreation.noticeSubmitted"));
        onSubmitted();
      } else if (next.consentStatus === "pending_review") {
        setNotice(t("admin.contentManagement.persona.avatarCreation.noticePendingReview"));
      } else {
        setNotice(t("admin.contentManagement.persona.avatarCreation.noticeResultReceived"));
      }
    } catch (cause) {
      if (!mounted.current) return;
      if (!postAttempted) {
        setError(messageFor(cause));
        return;
      }
      // This exact code is returned before image ingestion or paid provisioning.
      // Keep all ambiguous POST outcomes fenced; never generalize this to other 409s.
      if (cause instanceof Error && /persona_avatar_contract_upgrade_required/.test(cause.message)) {
        setError(messageFor(cause));
        setNotice(t("admin.contentManagement.persona.avatarCreation.noticeStoppedAtVersion"));
        return;
      }
      setState({ stage: "provisioning", uncertain: true });
      setError(messageFor(cause));
      setNotice(t("admin.contentManagement.persona.avatarCreation.noticeUncertain"));
    } finally { if (mounted.current) setBusy(false); }
  };

  return <section className="rounded-md border border-slate-200 bg-white p-4" aria-labelledby="persona-creation-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 id="persona-creation-title" className="text-sm font-bold text-slate-900">{t("admin.contentManagement.persona.avatarCreation.title")}</h4>
        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600">{t("admin.contentManagement.persona.avatarCreation.subtitle")}</p>
      </div>
      <Button type="button" size="sm" variant="outline" onClick={() => void reconcile()} disabled={busy}>
        <RefreshCw className="mr-2 h-4 w-4" />{busy ? t("admin.contentManagement.persona.avatarCreation.checking") : t("admin.contentManagement.persona.avatarCreation.checkStatus")}
      </Button>
    </div>
    {state && <div className={`mt-3 grid gap-2 rounded-md border p-3 text-xs sm:grid-cols-3 ${state.uncertain ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
      <p><span className="font-semibold">{t("admin.contentManagement.persona.avatarCreation.stageLabel")}</span><br />{t(stageLabelKeys[state.stage])}</p>
      <p><span className="font-semibold">{t("admin.contentManagement.persona.avatarCreation.consentReviewLabel")}</span><br />{state.consentStatus === "pending_review"
        ? t("admin.contentManagement.persona.avatarCreation.consentPending")
        : state.consentStatus === "verified"
          ? t("admin.contentManagement.persona.avatarCreation.consentVerified")
          : state.consentStatus === "not_required"
            ? t("admin.contentManagement.persona.avatarCreation.consentNotRequired")
            : t("admin.contentManagement.persona.avatarCreation.consentUnknown")}</p>
      <p className="break-all"><span className="font-semibold">{t("admin.contentManagement.persona.avatarCreation.jobIdLabel")}</span><br />{state.assetId || state.imageId || t("admin.contentManagement.persona.avatarCreation.none")}</p>
    </div>}
    {state?.uncertain && <div role="alert" className="mt-3 flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
      <AlertTriangle className="h-4 w-4 shrink-0" /><p>{t("admin.contentManagement.persona.avatarCreation.uncertainAlert")}</p>
    </div>}
    {pendingReview && <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
      {t("admin.contentManagement.persona.avatarCreation.pendingReviewAlert")}
    </div>}
    {source ? <div className="mt-4 space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3">
      <p className="text-xs text-slate-600">{t("admin.contentManagement.persona.avatarCreation.sourceDescription")}</p>
      {source.image ? <img src={toMediaUrl(source.image)} alt={t("admin.contentManagement.persona.avatarCreation.sourceImageAlt")} className="h-32 w-32 rounded-md object-cover" /> :
        <p role="alert" className="text-xs text-red-800">{t("admin.contentManagement.persona.avatarCreation.sourceMissingImage")}</p>}
      <p className="text-sm text-slate-800">{t("admin.contentManagement.persona.avatarCreation.sourceNameLabel")} <strong>{effectiveName || t("admin.contentManagement.persona.avatarCreation.personaIdRequired")}</strong></p>
      {effectiveName.length > 80 && <p role="alert" className="text-xs text-red-800">{t("admin.contentManagement.persona.avatarCreation.personaIdTooLong")}</p>}
      {!effectiveName && <p role="alert" className="text-xs text-red-800">{t("admin.contentManagement.persona.avatarCreation.personaIdMissing")}</p>}
      {sourceChanged && <p role="alert" className="text-xs text-red-800">{t("admin.contentManagement.persona.avatarCreation.sourceChangedAlert")}</p>}
    </div> : <div className="mt-4 grid gap-3 md:grid-cols-2">
      <label className="text-xs font-semibold text-slate-700">{t("admin.contentManagement.persona.avatarCreation.displayNameLabel")}
        <input value={name} onChange={event => setName(event.target.value.slice(0, 80))} maxLength={80} className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal" placeholder={t("admin.contentManagement.persona.avatarCreation.displayNamePlaceholder")} />
      </label>
      <fieldset className="text-xs font-semibold text-slate-700">
        <legend>{t("admin.contentManagement.persona.avatarCreation.likenessLegend")}</legend>
        <div className="mt-1 flex h-9 items-center gap-2">
          <button type="button" aria-pressed={likeness === "synthetic"} onClick={() => setLikeness("synthetic")} className={`rounded border px-3 py-1.5 font-normal ${likeness === "synthetic" ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-200 text-slate-600"}`}>{t("admin.contentManagement.persona.avatarCreation.likenessSynthetic")}</button>
          <button type="button" aria-pressed={likeness === "real_person"} onClick={() => setLikeness("real_person")} className={`rounded border px-3 py-1.5 font-normal ${likeness === "real_person" ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-200 text-slate-600"}`}>{t("admin.contentManagement.persona.avatarCreation.likenessReal")}</button>
        </div>
      </fieldset>
      {likeness === "real_person" && <label className="text-xs font-semibold text-slate-700 md:col-span-2">{t("admin.contentManagement.persona.avatarCreation.consentRefLabel")}
        <input value={consentReference} onChange={event => setConsentReference(event.target.value.slice(0, 200))} maxLength={200} className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm font-normal" placeholder={t("admin.contentManagement.persona.avatarCreation.consentRefPlaceholder")} />
      </label>}
      <div className="md:col-span-2">
        <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={event => void selectFile(event.target.files?.[0])} />
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-slate-300 p-3">
        <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy || imageLocked}><Upload className="mr-2 h-4 w-4" />{t("admin.contentManagement.persona.avatarCreation.chooseImageFile")}</Button>
          <span className="min-w-0 break-all text-xs text-slate-600">{imageName || t("admin.contentManagement.persona.avatarCreation.chooseImageHint")}</span>
        </div>
      </div>
    </div>}
    <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 text-xs text-slate-700 md:grid-cols-3">
      <Confirm checked={rightsConfirmed} onChange={setRightsConfirmed} label={t("admin.contentManagement.persona.avatarCreation.confirmRights")} />
      <Confirm checked={transferConfirmed} onChange={setTransferConfirmed} label={t("admin.contentManagement.persona.avatarCreation.confirmTransfer")} />
      <Confirm checked={costConfirmed} onChange={setCostConfirmed} label={t("admin.contentManagement.persona.avatarCreation.confirmCost")} />
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" onClick={() => void submit()} disabled={!canSubmit}>
        {busy
          ? t("admin.contentManagement.persona.avatarCreation.processing")
          : resumeReady
            ? t("admin.contentManagement.persona.avatarCreation.resumeSameImage")
            : t("admin.contentManagement.persona.avatarCreation.createCustomAvatar")}
      </Button>
      {state?.stage === "submitted" && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
        fileSequence.current++;
        submittedSource.current = null;
        setState(null); setImageBase64(""); setImageName(""); setName("");
        setConsentReference(""); setLikeness("synthetic");
        setRightsConfirmed(false); setTransferConfirmed(false); setCostConfirmed(false);
        setNotice(""); setError("");
        if (fileRef.current) fileRef.current.value = "";
      }}>{t("admin.contentManagement.persona.avatarCreation.prepareNewImage")}</Button>}
      {resumeReady && <span className="text-xs text-slate-600">{t("admin.contentManagement.persona.avatarCreation.resumeReadyHint")}</span>}
      {notice && <span role="status" className="flex items-center gap-1 text-xs text-slate-600"><CheckCircle2 className="h-3.5 w-3.5" />{notice}</span>}
    </div>
    {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">{error}</p>}
  </section>;
}

function Confirm({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <label className="flex cursor-pointer items-start gap-2 leading-relaxed"><input type="checkbox" className="mt-0.5 accent-indigo-700" checked={checked} onChange={event => onChange(event.target.checked)} /><span>{label}</span></label>;
}
