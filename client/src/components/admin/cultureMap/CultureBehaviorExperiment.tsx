import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, Download, Play } from "lucide-react";
import {
  CULTURE_BEHAVIOR_CHECKS,
  CULTURE_EXPERIMENT_NOTICE,
  CULTURE_EXPERIMENT_SITUATIONS,
  cultureExperimentSituations,
  type CultureExperimentSituation,
  DEFAULT_EXPERIMENT_FIXED,
  cultureExperimentAutofillSchema,
  type CultureExperimentRequest,
  type CultureExperimentResult,
  type ExperimentVariant,
} from "@shared/cultureExperiment";
import { isConversationLanguage, type ConversationLanguage } from "@shared/conversationLanguage";
import type { CultureProfile } from "@shared/cultureMap";
import { usesKoreanCultureDisplay } from "@shared/cultureMapLocalization";
import { useLocalizedCulture } from "./useLocalizedCulture";

type ExperimentConfig = {
  policy: { provider: string; model: string };
  situations: CultureExperimentSituation[];
  notice: string;
  maxCalls: number;
};
type VariantDraft = { profileId: string; intensity: number };
type Observation = { value: string; evidence: string };
type ObservationMap = Record<string, Observation>;
type SavedRun = {
  result: CultureExperimentResult;
  request: CultureExperimentRequest;
  situations: ExperimentConfig["situations"];
  observations: ObservationMap;
};

const profileKey = ["/api/admin/culture-profiles"];
const configKey = ["/api/simulation/culture-experiment/config"];
const experimentKey = (situationId: string, variantId: string, repetition: number) =>
  `${situationId}::${variantId}::${repetition}`;
const observationKey = (caseKey: string, check: string) => `${caseKey}::${check}`;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function costText(value: number | null, unknownText: string) {
  return value === null ? unknownText : `$${value.toFixed(6)} USD`;
}

export function CultureBehaviorExperiment() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const localize = useLocalizedCulture();
  const korean = usesKoreanCultureDisplay(i18n.language);
  const languageName = (code: ConversationLanguage) => new Intl.DisplayNames([i18n.language], { type: "language" }).of(code);
  const variantLabel = (variant: ExperimentVariant) => {
    if (variant.culture.enabled === false) return t("admin.contentManagement.cultureExperiment.cultureOff");
    if (!("snapshotVersion" in variant.culture)) return variant.label;
    const { profileId, intensity } = variant.culture;
    const profile = profilesQuery.data?.find((item) => item.id === profileId);
    const { name } = localize({ ...variant.culture, translations: profile?.translations });
    return t("admin.contentManagement.cultureExperiment.variantLabel", { name, intensity });
  };
  // The selected screen language is the run language for the next run or autofill.
  const baseLanguage = i18n.language.split("-")[0];
  const language: ConversationLanguage = isConversationLanguage(baseLanguage) ? baseLanguage : "ko";
  const defaultFixed = () => korean ? { ...DEFAULT_EXPERIMENT_FIXED } : {
    name: t("admin.contentManagement.cultureExperiment.defaults.name"),
    personality: t("admin.contentManagement.cultureExperiment.defaults.personality"),
    organization: t("admin.contentManagement.cultureExperiment.defaults.organization"),
    role: t("admin.contentManagement.cultureExperiment.defaults.role"),
    playerRole: t("admin.contentManagement.cultureExperiment.defaults.playerRole"),
  };
  const [fixed, setFixed] = useState(defaultFixed);
  const untouchedDefaults = useRef(fixed);
  const [variants, setVariants] = useState<VariantDraft[]>([{ profileId: "", intensity: 50 }]);
  const [repetitions, setRepetitions] = useState(1);
  const [confirmPaidRun, setConfirmPaidRun] = useState(false);
  const [runError, setRunError] = useState("");
  const [savedRun, setSavedRun] = useState<SavedRun | null>(null);
  const [observations, setObservations] = useState<ObservationMap>({});
  const [generating, setGenerating] = useState(false);
  const [autofillError, setAutofillError] = useState("");
  const [autofillNotice, setAutofillNotice] = useState("");
  const generation = useRef<AbortController | null>(null);
  const runController = useRef<AbortController | null>(null);
  useEffect(() => () => {
    generation.current?.abort();
    generation.current = null;
    runController.current?.abort();
  }, []);
  useEffect(() => {
    if (!isAdmin) {
      generation.current?.abort();
      generation.current = null;
      setGenerating(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    // Untouched defaults follow the run language; anything typed or autofilled is kept.
    const previous = untouchedDefaults.current;
    const next = defaultFixed();
    untouchedDefaults.current = next;
    setFixed(current => (Object.keys(previous) as (keyof typeof previous)[])
      .every(key => current[key] === previous[key]) ? next : current);
    // A suggestion requested in the old language must not be applied.
    if (generation.current) cancelAutofill();
  }, [language]);

  const profilesQuery = useQuery<CultureProfile[]>({
    queryKey: profileKey,
    queryFn: async () => (await apiRequest("GET", "/api/admin/culture-profiles")).json(),
    enabled: isAdmin,
  });
  const configQuery = useQuery<ExperimentConfig>({
    queryKey: configKey,
    queryFn: async () => (await apiRequest("GET", "/api/simulation/culture-experiment/config")).json(),
    enabled: isAdmin,
  });
  const selectedProfiles = useMemo(
    () => variants.map((variant) => profilesQuery.data?.find((profile) => profile.id === variant.profileId)),
    [variants, profilesQuery.data],
  );

  const runMutation = useMutation({
    mutationFn: async (variables: { request: CultureExperimentRequest; situations: ExperimentConfig["situations"] }) => {
      const controller = new AbortController();
      runController.current = controller;
      const timer = window.setTimeout(() => controller.abort(), 180000);
      try {
        return await (await apiRequest("POST", "/api/simulation/culture-experiment", variables.request, { signal: controller.signal })).json() as CultureExperimentResult;
      } catch (error) {
         if (controller.signal.aborted) throw new Error(t("admin.contentManagement.cultureExperiment.timeout"));
        throw error;
      } finally {
        window.clearTimeout(timer);
        if (runController.current === controller) runController.current = null;
      }
    },
    onSuccess: (result, variables) => {
      setSavedRun({ result, request: variables.request, situations: variables.situations, observations: {} });
      setObservations({});
      setRunError("");
    },
    onError: (error) => setRunError(errorMessage(error, t("admin.contentManagement.cultureExperiment.fallbackError"))),
  });

  if (!isAdmin) return null;

   const busy = runMutation.isPending || generating;
  const config = configQuery.data;
  const fixedValid = Object.values(fixed).every((value) => value.trim().length > 0);
  const variantsValid = variants.length >= 1 && variants.every((variant) =>
    !!profilesQuery.data?.some((profile) => profile.id === variant.profileId)
      && Number.isFinite(variant.intensity)
      && variant.intensity >= 0
      && variant.intensity <= 100,
  );
  const canRun = !!config && fixedValid && variantsValid && !busy && !profilesQuery.isLoading;

  const updateFixed = (key: keyof typeof DEFAULT_EXPERIMENT_FIXED, value: string) =>
    setFixed((current) => ({ ...current, [key]: value }));
  const updateVariant = (index: number, patch: Partial<VariantDraft>) =>
    setVariants((current) => current.map((item, position) => position === index ? { ...item, ...patch } : item));
  const autofill = async () => {
    if (busy || generation.current) return;
    if (Object.values(fixed).some(value => value.trim()) || variants.some(value => value.profileId)) {
       if (!window.confirm(t("admin.contentManagement.cultureExperiment.confirmOverwrite"))) return;
    }
    const controller = new AbortController();
    generation.current = controller;
    setGenerating(true);
    setAutofillError("");
    setAutofillNotice("");
    const timer = window.setTimeout(() => controller.abort(), 50000);
    try {
      const response = await apiRequest("POST", "/api/simulation/culture-experiment/autofill", { language }, { signal: controller.signal });
      const parsed = cultureExperimentAutofillSchema.safeParse(await response.json());
       if (!parsed.success) throw new Error(t("admin.contentManagement.cultureExperiment.invalidAiResponse"));
      // Fetch current candidates rather than silently binding a stale cached version.
      const profiles: CultureProfile[] = await (await apiRequest("GET", "/api/admin/culture-profiles", undefined, { signal: controller.signal })).json();
      if (generation.current !== controller || controller.signal.aborted) return;
      if (!parsed.data.variants.every(variant => profiles.some(profile => profile.id === variant.profileId && profile.version === variant.profileVersion)))
         throw new Error(t("admin.contentManagement.cultureExperiment.staleProfiles"));
      // Update the query's candidate list before atomically applying the suggestion.
      queryClient.setQueryData(profileKey, profiles);
      setFixed(parsed.data.fixed);
      setVariants(parsed.data.variants.map(({ profileId, intensity }) => ({ profileId, intensity })));
       setAutofillNotice(t("admin.contentManagement.cultureExperiment.appliedSuggestion"));
    } catch (error) {
      if (generation.current === controller) setAutofillError(controller.signal.aborted
         ? t("admin.contentManagement.cultureExperiment.autofillTimeout")
         : errorMessage(error, t("admin.contentManagement.cultureExperiment.fallbackError")));
    } finally {
      window.clearTimeout(timer);
      if (generation.current === controller) { generation.current = null; setGenerating(false); }
    }
  };
  const cancelAutofill = () => {
    generation.current?.abort();
    generation.current = null;
    setGenerating(false);
     setAutofillNotice(t("admin.contentManagement.cultureExperiment.cancelledAutofill"));
  };
  const localizedSituations = cultureExperimentSituations(language);
  const submit = (mode: "mock" | "provider") => {
    if (!canRun || runController.current || generation.current) return;
    if (mode === "provider" && !confirmPaidRun) return;
    const request: CultureExperimentRequest = {
      mode,
      language,
      confirmPaidRun: mode === "provider" && confirmPaidRun,
      fixed: { ...fixed },
      variants: variants.map((variant, index) => ({
        enabled: true,
        profileId: variant.profileId,
        profileVersion: selectedProfiles[index]!.version,
        intensity: variant.intensity,
        overrides: {},
      })),
      repetitions,
    };
    setRunError("");
    runMutation.mutate({ request, situations: localizedSituations });
  };
  const updateObservation = (key: string, patch: Partial<Observation>) => {
    setObservations((current) => ({
      ...current,
      [key]: { ...{ value: "", evidence: "" }, ...current[key], ...patch },
    }));
  };
  const downloadResult = () => {
    if (!savedRun) return;
    const payload = {
      ...savedRun,
      observations,
      exportedAt: new Date().toISOString(),
       persistence: t("admin.contentManagement.cultureExperiment.exportPersistence"),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `culture-experiment-${savedRun.result.id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const currentResultIsPrevious = !!savedRun && !!runError;
  const result = savedRun?.result;
  const situations = result && savedRun ? savedRun.situations : localizedSituations;
  const groupedCases = result ? situations.map((situation) => ({
    situation,
    repetitions: Array.from({ length: result.repetitions }, (_, index) => ({
      repetition: index + 1,
      cases: result.cases.filter((item) => item.situationId === situation.id && item.repetition === index + 1),
    })),
  })).filter((group) => group.repetitions.some((entry) => entry.cases.length > 0)) : [];

  return (
    <section className="space-y-5" aria-label={t("admin.contentManagement.cultureExperiment.ariaLabel")} data-testid="culture-behavior-experiment">
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">{t("admin.contentManagement.cultureExperiment.eyebrow")}</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-900">{t("admin.contentManagement.cultureExperiment.title")}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
            {t("admin.contentManagement.cultureExperiment.description")}
          </p>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <span className="text-slate-500">{t("admin.contentManagement.cultureExperiment.currentModel")}</span>
          <p className="font-medium text-slate-800" data-testid="experiment-current-model">
            {config ? `${config.policy.provider} · ${config.policy.model}` : t("admin.contentManagement.cultureExperiment.checkingSettings")}
          </p>
        </div>
      </header>

      <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-950" role="note">
        <p><strong>{t("admin.contentManagement.cultureExperiment.scopeTitle")}.</strong> {!config?.notice ? t("admin.contentManagement.cultureExperiment.defaultNotice") : config.notice === CULTURE_EXPERIMENT_NOTICE && !korean ? t("admin.contentManagement.cultureExperiment.serverNotice") : config.notice}</p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-amber-900">
          <li>{t("admin.contentManagement.cultureExperiment.limitCountryData")}</li>
          <li>{t("admin.contentManagement.cultureExperiment.limitPrecision")}</li>
          <li>{t("admin.contentManagement.cultureExperiment.limitCausality")}</li>
          <li>{t("admin.contentManagement.cultureExperiment.limitVoice")}</li>
        </ul>
      </div>

      {configQuery.isLoading && <div className="h-16 animate-pulse rounded-md bg-slate-100" aria-label={t("admin.contentManagement.cultureExperiment.configLoading")} data-testid="experiment-config-loading" />}
      {configQuery.isError && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{t("admin.contentManagement.cultureExperiment.configFailed")}</span>
          <Button type="button" variant="link" className="ml-auto" onClick={() => configQuery.refetch()}>{t("admin.contentManagement.cultureExperiment.retry")}</Button>
        </div>
      )}
      {profilesQuery.isLoading && <div className="h-16 animate-pulse rounded-md bg-slate-100" aria-label={t("admin.contentManagement.cultureExperiment.profilesLoading")} data-testid="experiment-profiles-loading" />}
      {profilesQuery.isError && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" /><span>{t("admin.contentManagement.cultureExperiment.profilesFailed")}</span>
          <Button type="button" variant="link" className="ml-auto" onClick={() => profilesQuery.refetch()}>{t("admin.contentManagement.cultureExperiment.retry")}</Button>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,0.72fr)]">
        <div className="space-y-5">
          <fieldset disabled={busy} className="space-y-4 rounded-md border border-slate-200 bg-white p-4 sm:p-5">
            <legend className="px-1 text-base font-semibold text-slate-900">{t("admin.contentManagement.cultureExperiment.conditions")}</legend>
            <p className="-mt-1 text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.fixedInputs")}</p>
            <div className="space-y-2 rounded-md border border-teal-200 bg-teal-50 p-3">
              <Button type="button" variant="outline" data-testid="experiment-autofill" disabled={busy || !profilesQuery.data?.length || profilesQuery.isError} onClick={autofill}>{t("admin.contentManagement.cultureExperiment.autofill")}</Button>
              <p className="text-xs text-teal-950">{t("admin.contentManagement.cultureExperiment.autofillCaveat")}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="experiment-name">{t("admin.contentManagement.cultureExperiment.identity")}</Label><Input id="experiment-name" data-testid="experiment-fixed-name" value={fixed.name} maxLength={100} onChange={(event) => updateFixed("name", event.target.value)} /></div>
              <div><Label htmlFor="experiment-role">{t("admin.contentManagement.cultureExperiment.actorRole")}</Label><Input id="experiment-role" data-testid="experiment-fixed-role" value={fixed.role} maxLength={200} onChange={(event) => updateFixed("role", event.target.value)} /></div>
              <div><Label htmlFor="experiment-player-role">{t("admin.contentManagement.cultureExperiment.learnerRole")}</Label><Input id="experiment-player-role" data-testid="experiment-fixed-player-role" value={fixed.playerRole} maxLength={200} onChange={(event) => updateFixed("playerRole", event.target.value)} /></div>
              <div><Label htmlFor="experiment-organization">{t("admin.contentManagement.cultureExperiment.organization")}</Label><Input id="experiment-organization" data-testid="experiment-fixed-organization" value={fixed.organization} maxLength={500} onChange={(event) => updateFixed("organization", event.target.value)} /></div>
              <div className="sm:col-span-2"><Label htmlFor="experiment-personality">{t("admin.contentManagement.cultureExperiment.personality")}</Label><Textarea id="experiment-personality" data-testid="experiment-fixed-personality" value={fixed.personality} maxLength={1000} rows={3} onChange={(event) => updateFixed("personality", event.target.value)} /></div>
            </div>
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="text-sm font-semibold text-slate-800">{t("admin.contentManagement.cultureExperiment.cultureVariants")}</h3><p className="text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.variantDescription")}</p></div>
                <Button type="button" variant="outline" size="sm" data-testid="experiment-add-variant" disabled={variants.length >= 3 || profilesQuery.isLoading} onClick={() => setVariants((current) => [...current, { profileId: "", intensity: 50 }])}>{t("admin.contentManagement.cultureExperiment.addVariant")}</Button>
              </div>
              {variants.map((variant, index) => {
                const selected = selectedProfiles[index];
                return <div key={index} className="grid gap-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-[minmax(0,1fr)_170px_auto] sm:items-end">
                  <div>
                    <Label htmlFor={`experiment-profile-${index}`}>{t("admin.contentManagement.cultureExperiment.variantProfile", { index: index + 1 })}</Label>
                    <select id={`experiment-profile-${index}`} data-testid={`experiment-profile-${index}`} value={variant.profileId} onChange={(event) => updateVariant(index, { profileId: event.target.value })} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" required>
                      <option value="">{t("admin.contentManagement.cultureExperiment.selectProfile")}</option>
                      {(profilesQuery.data ?? []).map((profile) => <option key={profile.id} value={profile.id}>{localize(profile).country} · {localize(profile).name} (v{profile.version})</option>)}
                    </select>
                    {selected && <p className="mt-1 text-xs text-slate-500">{localize(selected).region || t("admin.contentManagement.cultureExperiment.unspecifiedRegion")} · {t("admin.contentManagement.cultureExperiment.versionLocked", { version: selected.version })}</p>}
                  </div>
                  <div>
                    <Label htmlFor={`experiment-intensity-${index}`}>{t("admin.contentManagement.cultureExperiment.intensity")} <span className="font-mono text-xs text-slate-500">{variant.intensity}</span></Label>
                    <input id={`experiment-intensity-${index}`} data-testid={`experiment-intensity-${index}`} aria-label={t("admin.contentManagement.cultureExperiment.variantIntensity", { index: index + 1 })} type="range" min="0" max="100" step="1" value={variant.intensity} onChange={(event) => updateVariant(index, { intensity: Number(event.target.value) })} className="mt-2 w-full accent-teal-700" />
                  </div>
                  <Button type="button" variant="ghost" size="sm" aria-label={t("admin.contentManagement.cultureExperiment.removeVariant", { index: index + 1 })} data-testid={`experiment-remove-variant-${index}`} disabled={variants.length <= 1} onClick={() => setVariants((current) => current.filter((_, position) => position !== index))}>{t("admin.contentManagement.cultureManager.delete")}</Button>
                </div>;
              })}
              {profilesQuery.data?.length === 0 && <p className="rounded border border-dashed border-slate-300 p-3 text-sm text-slate-600">{t("admin.contentManagement.cultureExperiment.noProfiles")}</p>}
            </div>
            <div className="max-w-xs">
              <Label htmlFor="experiment-repetitions">{t("admin.contentManagement.cultureExperiment.repetitions")}</Label>
              <select id="experiment-repetitions" data-testid="experiment-repetitions" value={repetitions} onChange={(event) => setRepetitions(Number(event.target.value))} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value={1}>{t("admin.contentManagement.cultureExperiment.times", { count: 1 })}</option><option value={2}>{t("admin.contentManagement.cultureExperiment.times", { count: 2 })}</option>
              </select>
            </div>
          </fieldset>
          {generating && <div role="status" className="flex items-center gap-3 text-sm"><span>{t("admin.contentManagement.cultureExperiment.generating")}</span><Button type="button" variant="outline" onClick={cancelAutofill}>{t("admin.contentManagement.cultureExperiment.cancelAutofill")}</Button></div>}
          {autofillError && <p role="alert" data-testid="experiment-autofill-error" className="text-sm text-red-800">{autofillError}</p>}
          {autofillNotice && <p role="status" className="text-sm text-teal-900">{autofillNotice}</p>}

          <section className="rounded-md border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="experiment-situations-heading">
            <h3 id="experiment-situations-heading" className="font-semibold text-slate-900">{t("admin.contentManagement.cultureExperiment.fixedSituations")}</h3>
            <p className="mb-3 mt-1 text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.sameLearnerUtterance")}</p>
            <ol className="space-y-2">
              {localizedSituations.map((item, index) => <li key={item.id} className="grid gap-1 rounded-md bg-slate-50 p-3 sm:grid-cols-[30px_minmax(0,1fr)]">
                <span className="font-mono text-xs text-teal-800">0{index + 1}</span>
                <div><h4 className="text-sm font-semibold text-slate-800">{item.title}</h4><p className="mt-1 text-sm text-slate-600">{item.situation}</p><p className="mt-2 border-l-2 border-teal-300 pl-2 text-sm text-slate-700">“{item.userMessage}”</p></div>
              </li>)}
            </ol>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="rounded-md border border-slate-200 bg-white p-4 sm:p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("admin.contentManagement.cultureExperiment.preflight")}</p>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3"><span className="text-slate-600">{t("admin.contentManagement.cultureExperiment.policyModel")}</span><strong className="text-right text-slate-800">{config ? `${config.policy.provider} / ${config.policy.model}` : t("admin.contentManagement.cultureExperiment.modelRequired")}</strong></div>
              <div className="flex justify-between gap-3"><span className="text-slate-600">{t("admin.contentManagement.cultureExperiment.comparisonCases")}</span><strong className="font-mono text-slate-800">{(variants.length + 1) * localizedSituations.length * repetitions}</strong></div>
              <div className="flex justify-between gap-3"><span className="text-slate-600">{t("admin.contentManagement.cultureExperiment.runLanguage")}</span><strong className="text-right text-slate-800" data-testid="experiment-run-language">{languageName(language)}</strong></div>
              {config && <p className="border-t border-slate-100 pt-2 text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.maxCases", { count: config.maxCalls })}</p>}
            </div>
            <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              <Button type="button" className="w-full gap-2" data-testid="experiment-run-mock" disabled={!canRun} onClick={() => submit("mock")}>
                <Play className="h-4 w-4" />{runMutation.isPending ? t("admin.contentManagement.cultureExperiment.running") : t("admin.contentManagement.cultureExperiment.runMock")}
              </Button>
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                <p className="text-sm font-semibold text-amber-950">{t("admin.contentManagement.cultureExperiment.providerWarning")}</p>
                <p className="mt-1 text-xs leading-relaxed text-amber-900">{t("admin.contentManagement.cultureExperiment.providerCostWarning")}</p>
                <label className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-amber-950">
                  <input type="checkbox" data-testid="experiment-paid-acknowledgement" checked={confirmPaidRun} disabled={busy} onChange={(event) => setConfirmPaidRun(event.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-800" />
                  <span>{t("admin.contentManagement.cultureExperiment.paidConsent")}</span>
                </label>
                <Button type="button" variant="outline" className="mt-3 w-full border-amber-400 bg-white text-amber-950 hover:bg-amber-100" data-testid="experiment-run-provider" disabled={!canRun || !confirmPaidRun} onClick={() => submit("provider")}>
                  {runMutation.isPending ? t("admin.contentManagement.cultureExperiment.running") : t("admin.contentManagement.cultureExperiment.runProvider")}
                </Button>
              </div>
            </div>
            {runMutation.isPending && <div role="status" className="mt-3 space-y-2" data-testid="experiment-running">
              <div className="h-2 animate-pulse rounded bg-teal-100" /><p className="text-xs text-slate-600">{t("admin.contentManagement.cultureExperiment.runningDescription")}</p>
            </div>}
          </section>
          {runError && <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" data-testid="experiment-run-error"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div><strong>{t("admin.contentManagement.cultureExperiment.requestFailed")}</strong><p className="mt-1">{runError}</p>{savedRun && <p className="mt-1 text-xs">{t("admin.contentManagement.cultureExperiment.previousResultUnchanged")}</p>}</div></div>}
        </aside>
      </div>

      {result && savedRun && <section className="space-y-4 border-t border-slate-200 pt-5" aria-labelledby="experiment-result-heading" data-testid="experiment-result">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="experiment-result-heading" className="text-xl font-semibold text-slate-900">{t("admin.contentManagement.cultureExperiment.result")}</h2>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${result.mode === "provider" ? "bg-amber-100 text-amber-900" : "bg-teal-100 text-teal-900"}`} data-testid="experiment-result-mode">{result.mode === "provider" ? t("admin.contentManagement.cultureExperiment.providerActual") : t("admin.contentManagement.cultureExperiment.mockResult")}</span>
              {currentResultIsPrevious && <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700">{t("admin.contentManagement.cultureExperiment.previousRun")}</span>}
            </div>
            <p className="mt-1 text-sm text-slate-600">{t("admin.contentManagement.cultureExperiment.runId", { id: result.id })} · {new Date(result.startedAt).toLocaleString(i18n.language)} · {result.policy.provider} / {result.policy.model} · <span data-testid="experiment-result-language">{t("admin.contentManagement.cultureExperiment.runLanguage")}: {languageName(result.language)}</span></p>
          </div>
          <Button type="button" variant="outline" className="gap-2" data-testid="experiment-download-json" onClick={downloadResult}><Download className="h-4 w-4" />{t("admin.contentManagement.cultureExperiment.downloadJson")}</Button>
        </header>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-md border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.successFailure")}</p><p className="mt-1 font-mono text-lg font-semibold text-slate-900">{result.cases.filter((item) => item.status === "completed").length} / {result.cases.filter((item) => item.status === "failed").length}</p></div>
          <div className="rounded-md border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.knownCost")}</p><p className="mt-1 font-mono text-lg font-semibold text-slate-900">{costText(result.knownEstimatedCostUsd, t("admin.contentManagement.cultureExperiment.unknownCost"))}</p></div>
          <div className="rounded-md border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.unknownCost")}</p><p className="mt-1 font-mono text-lg font-semibold text-slate-900">{t("admin.contentManagement.cultureExperiment.costs", { count: result.unknownCostCases })}</p></div>
        </div>
        <p className="rounded-md bg-slate-100 p-3 text-xs leading-relaxed text-slate-600">{korean ? result.costNotice : t("admin.contentManagement.cultureExperiment.serverCostNotice")} {t("admin.contentManagement.cultureExperiment.costNoticeSuffix")}</p>
        <details className="rounded-md border border-slate-200 bg-white p-4" data-testid="experiment-frozen-details">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800">{t("admin.contentManagement.cultureExperiment.frozenInputs")}</summary>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <div><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("admin.contentManagement.cultureExperiment.identitySnapshot")}</h3><pre className="mt-2 overflow-x-auto rounded bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">{JSON.stringify(savedRun.request.fixed, null, 2)}</pre><p className="mt-2 text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.snapshotRepetitions", { count: result.repetitions, mode: result.mode })}</p></div>
            <div><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("admin.contentManagement.cultureExperiment.modelCultureSnapshot")}</h3><pre className="mt-2 max-h-96 overflow-auto rounded bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">{JSON.stringify({ policy: result.policy, variants: result.variants }, null, 2)}</pre></div>
          </div>
          <p className="mt-3 text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.snapshotNotice")}</p>
        </details>

        <div className="space-y-4">
          {groupedCases.map(({ situation, repetitions: repetitionGroups }) => <article key={situation.id} className="overflow-hidden rounded-md border border-slate-200 bg-white">
            <header className="border-b border-slate-200 bg-slate-50 px-4 py-3"><h3 className="font-semibold text-slate-900">{situation.title}</h3><p className="mt-1 text-sm text-slate-600">{situation.situation}</p><p className="mt-1 text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.learnerUtterance", { text: situation.userMessage })}</p></header>
            <div className="space-y-4 p-4">
              {repetitionGroups.map(({ repetition, cases }) => <section key={repetition} className="space-y-3" aria-label={t("admin.contentManagement.cultureExperiment.repetitionLabel", { count: repetition })}>
                <h4 className="border-l-2 border-teal-600 pl-2 text-sm font-semibold text-slate-800">{t("admin.contentManagement.cultureExperiment.repetitionLabel", { count: repetition })}</h4>
                <div className="space-y-3">
                  {result.variants.map((variant) => {
                    const item = cases.find((entry) => entry.variantId === variant.id);
                    if (!item) return <div key={variant.id} className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"><strong>{variantLabel(variant)}</strong><p className="mt-1">{t("admin.contentManagement.cultureExperiment.missingCase")}</p></div>;
                    const caseKey = experimentKey(situation.id, variant.id, repetition);
                    return <div key={variant.id} className={`rounded-md border p-3 ${item.status === "failed" ? "border-red-200 bg-red-50/70" : "border-slate-200 bg-white"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2"><h5 className="font-semibold text-slate-900">{variantLabel(variant)}</h5><span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${item.status === "completed" ? "bg-teal-50 text-teal-800" : "bg-red-100 text-red-800"}`}>{item.status === "completed" ? t("admin.contentManagement.cultureExperiment.completed") : t("admin.contentManagement.cultureExperiment.failed")}</span></div>
                        <span className="font-mono text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.durationCost", { duration: item.durationMs, cost: costText(item.estimatedCostUsd, t("admin.contentManagement.cultureExperiment.unknownCost")) })}{item.usage ? ` · ${t("admin.contentManagement.cultureExperiment.usage", { input: item.usage.inputTokens, output: item.usage.outputTokens })}` : ` · ${t("admin.contentManagement.cultureExperiment.tokensUnavailable")}`}</span>
                      </div>
                      {item.status === "failed" ? <div role="alert" className="mt-3 rounded border border-red-200 bg-white/70 p-3 text-sm text-red-800"><strong>{t("admin.contentManagement.cultureExperiment.caseFailed")}</strong><p className="mt-1">{item.error || t("admin.contentManagement.cultureExperiment.noFailureReason")}</p>{item.content && <div className="mt-2 whitespace-pre-wrap border-t border-red-100 pt-2"><p className="text-xs font-semibold">{t("admin.contentManagement.cultureExperiment.partialResponse")}</p>{item.content}</div>}</div>
                        : <div className="mt-3 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm leading-relaxed text-slate-800">{item.content || t("admin.contentManagement.cultureExperiment.emptyResponse")}</div>}
                      <details className="mt-3 rounded border border-slate-200 bg-white p-3">
                        <summary className="cursor-pointer text-sm font-semibold text-slate-800">{t("admin.contentManagement.cultureExperiment.observationTitle")}</summary>
                        <p className="mb-3 mt-2 text-xs leading-relaxed text-slate-500">{t("admin.contentManagement.cultureExperiment.observationHelp")}</p>
                        <div className="space-y-3">
                          {CULTURE_BEHAVIOR_CHECKS.map((check) => {
                            const current = observations[observationKey(caseKey, check.key)] ?? { value: "", evidence: "" };
                            return <div key={check.key} className="grid gap-2 border-t border-slate-100 pt-3 md:grid-cols-[minmax(0,1fr)_minmax(180px,0.8fr)]">
                              <div><Label htmlFor={`obs-${caseKey}-${check.key}`}>{t(`admin.contentManagement.cultureExperiment.checks.${check.key}.label`)}</Label><p className="mt-1 text-xs text-slate-600">{t(`admin.contentManagement.cultureExperiment.checks.${check.key}.question`)}</p>
                                <Textarea id={`obs-${caseKey}-${check.key}`} data-testid={`observation-${situation.id}-${variant.id}-${repetition}-${check.key}`} aria-label={t("admin.contentManagement.cultureExperiment.manualObservation", { label: t(`admin.contentManagement.cultureExperiment.checks.${check.key}.label`) })} rows={2} value={current.value} disabled={busy} placeholder={t("admin.contentManagement.cultureExperiment.observationPlaceholder")} onChange={(event) => updateObservation(observationKey(caseKey, check.key), { value: event.target.value })} />
                              </div>
                              <div><Label htmlFor={`evidence-${caseKey}-${check.key}`}>{t("admin.contentManagement.cultureExperiment.evidence")}</Label><Textarea id={`evidence-${caseKey}-${check.key}`} data-testid={`evidence-${situation.id}-${variant.id}-${repetition}-${check.key}`} rows={2} value={current.evidence} disabled={busy} placeholder={t("admin.contentManagement.cultureExperiment.evidencePlaceholder")} onChange={(event) => updateObservation(observationKey(caseKey, check.key), { evidence: event.target.value })} /></div>
                            </div>;
                          })}
                        </div>
                      </details>
                    </div>;
                  })}
                </div>
              </section>)}
            </div>
          </article>)}
        </div>
        <p className="text-xs text-slate-500">{t("admin.contentManagement.cultureExperiment.notPersisted")}</p>
      </section>}
    </section>
  );
}
