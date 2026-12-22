import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, BookOpen, ChevronDown, ChevronUp, Plus, RefreshCw, Save, Search, Trash2, X } from "lucide-react";
import { scenarioOverrideDataSchema, type ScenarioOverrideData } from "@shared/schema";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { useLocalizedQuery } from "@/hooks/useLocalizedQuery";
import { toContentLocale } from "@shared/contentLocale";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { ScenarioOverrideHistory } from "./ScenarioOverrideHistory";

type Organization = { id: string; name: string; companyId?: string | null; isActive: boolean; company?: { id: string; name: string; isActive: boolean } | null };
type Scenario = { id: string; title: string; organizationId?: string | null; categoryId?: string | null };
type OverrideRecord = { id: string; organizationId: string; scenarioId: string; override: ScenarioOverrideData; updatedAt: string };
type Preview = { base: ScenarioOverrideData; override: ScenarioOverrideData; effective: ScenarioOverrideData; dimensions: { key: string; name: string; baseWeight: number; weight: number; normalizedPercent: number }[]; errors: string[]; organizationActive: boolean };
type PreviewRequest = { pairKey: string; orgId: string; scenarioId: string; draft: ScenarioOverrideData };
type Options = { organizations: Organization[]; scenarios: Scenario[] };
type ExampleTemplate = { id: string; title: string; description: string; data: ScenarioOverrideData };
const blank: ScenarioOverrideData = {};
const exampleDefinitions = [
  { id: "b2b-delivery-delay", key: "b2bDeliveryDelay", terms: 2 },
  { id: "customer-product-inquiry", key: "customerProductInquiry", terms: 3 },
  { id: "service-outage", key: "serviceOutage", terms: 2 },
  { id: "refund-complaint", key: "refundComplaint", terms: 2 },
  { id: "refund-inquiry", key: "refundInquiry", terms: 3 },
  { id: "schedule-change", key: "scheduleChange", terms: 3 },
  { id: "product-outage", key: "productOutage", terms: 3 },
] as const;
/** Built at render time so example text follows the current UI language. */
function buildExampleTemplates(t: (key: string) => string): ExampleTemplate[] {
  return exampleDefinitions.map(({ id, key, terms }) => {
    const text = (name: string) => t(`admin.contentManagement.overrideUi.examples.${key}.${name}`);
    return {
      id,
      title: text("title"),
      description: text("description"),
      data: {
        terminology: Object.fromEntries(Array.from({ length: terms }, (_, index) => [text(`term${index + 1}From`), text(`term${index + 1}To`)])),
        policyConstraints: [text("policy")],
        forbiddenPhrases: [text("forbidden1"), text("forbidden2")],
        customIncidents: [text("incident")],
      },
    };
  });
}
const arrayFields = [{ key: "policyConstraints" }, { key: "forbiddenPhrases" }, { key: "customIncidents" }] as const;

function normalizeRecord(value: any): OverrideRecord | null {
  if (!value) return null;
  return value.override ? value : { ...value, override: value };
}
function empty(data: ScenarioOverrideData) {
  return !Object.keys(data.terminology ?? {}).length && !(data.policyConstraints ?? []).length &&
    !(data.forbiddenPhrases ?? []).length && !Object.keys(data.evaluationWeights ?? {}).length &&
    !(data.customIncidents ?? []).length;
}
function hierarchy(org: Organization, t: (key: string) => string) {
  return `${org.company?.name ?? t("admin.contentManagement.overrideUi.companyUnspecified")} / ${org.name}${org.isActive ? "" : ` · ${t("admin.contentManagement.overrideUi.inactive")}`}`;
}
function json(value: unknown) { return JSON.stringify(value ?? {}); }
function readError(_error: unknown, fallback: string) { return fallback; }

type ExampleChange = { id: string; status: "added" | "changed" | "removed"; label: string; before?: string; after?: string };
function exampleChanges(current: ScenarioOverrideData, template: ScenarioOverrideData, dimensionLabel: (key: string) => string): ExampleChange[] {
  const changes: ExampleChange[] = [];
  const compareMap = (field: string, before: Record<string, unknown>, after: Record<string, unknown>, format: (key: string, value: unknown) => string) => {
    for (const key of Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))) {
      const hasBefore = Object.prototype.hasOwnProperty.call(before, key);
      const hasAfter = Object.prototype.hasOwnProperty.call(after, key);
      if (hasBefore && hasAfter && json(before[key]) === json(after[key])) continue;
      changes.push({
        id: `${field}:${key}`,
        status: !hasBefore ? "added" : !hasAfter ? "removed" : "changed",
        label: key,
        ...(hasBefore ? { before: format(key, before[key]) } : {}),
        ...(hasAfter ? { after: format(key, after[key]) } : {}),
      });
    }
  };
  compareMap("terminology", current.terminology ?? {}, template.terminology ?? {}, (key, value) => `${key} → ${String(value)}`);
  compareMap("evaluationWeights", current.evaluationWeights ?? {}, template.evaluationWeights ?? {}, (key, value) => `${dimensionLabel(key)}: ${String(value)}`);
  for (const field of arrayFields) {
    const before = current[field.key] ?? [];
    const after = template[field.key] ?? [];
    const beforeCounts = new Map<string, number>();
    const afterCounts = new Map<string, number>();
    before.forEach(value => beforeCounts.set(value, (beforeCounts.get(value) ?? 0) + 1));
    after.forEach(value => afterCounts.set(value, (afterCounts.get(value) ?? 0) + 1));
    for (const value of Array.from(new Set([...before, ...after]))) {
      const beforeCount = beforeCounts.get(value) ?? 0;
      const afterCount = afterCounts.get(value) ?? 0;
      for (let index = 0; index < Math.max(beforeCount - afterCount, 0); index++) {
        changes.push({ id: `${field.key}:removed:${value}:${index}`, status: "removed", label: field.key, before: value });
      }
      for (let index = 0; index < Math.max(afterCount - beforeCount, 0); index++) {
        changes.push({ id: `${field.key}:added:${value}:${index}`, status: "added", label: field.key, after: value });
      }
    }
  }
  return changes;
}

export function ScenarioOverrideManager() {
  const { t, i18n } = useTranslation();
  const lang = toContentLocale(i18n.language) ?? "ko";
  const exampleTemplates = buildExampleTemplates(t);
  const fieldLabel = (key: string) => t(`admin.contentManagement.overrideUi.fields.${key}`);
  const dimensionLabel = (key: string) => t(`admin.contentManagement.overrideUi.dimensionNames.${key}`, { defaultValue: key });
  const changeLabel = (change: ExampleChange) => {
    if (change.id.startsWith("policyConstraints:") || change.id.startsWith("policyConstraints")) return fieldLabel("policyConstraints");
    if (change.id.startsWith("forbiddenPhrases:") || change.id.startsWith("forbiddenPhrases")) return fieldLabel("forbiddenPhrases");
    if (change.id.startsWith("customIncidents:") || change.id.startsWith("customIncidents")) return fieldLabel("customIncidents");
    if (change.id.startsWith("evaluationWeights:")) return dimensionLabel(change.label);
    if (change.id.startsWith("terminology:")) return t("admin.contentManagement.overrideUi.termGuidance");
    return change.label;
  };
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const { toast } = useToast();
  const client = useQueryClient();
  const [orgId, setOrgId] = useState("");
  const [scenarioId, setScenarioId] = useState("");
  const [draft, setDraft] = useState<ScenarioOverrideData>(blank);
  const [baseline, setBaseline] = useState<ScenarioOverrideData>(blank);
  const [baselineVersion, setBaselineVersion] = useState<string | null>(null);
  const [baselineRecordId, setBaselineRecordId] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<OverrideRecord | null | undefined>(undefined);
  const [refreshingConflict, setRefreshingConflict] = useState(false);
  const [initializedKey, setInitializedKey] = useState("");
  const [termKey, setTermKey] = useState("");
  const [termValue, setTermValue] = useState("");
  const [listInputs, setListInputs] = useState<Record<string, string>>({});
  const [pendingExampleTemplate, setPendingExampleTemplate] = useState<ExampleTemplate | null>(null);
  const [weightKey, setWeightKey] = useState("");
  const [weightValue, setWeightValue] = useState("");
  const [filterOrg, setFilterOrg] = useState("");
  const [filterScenario, setFilterScenario] = useState("");
  const [filterSearch, setFilterSearch] = useState("");
  const [guideOpen, setGuideOpen] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(exampleDefinitions[0].id);

  const optionsQuery = useLocalizedQuery<Options>("/api/admin/scenario-overrides/options");
  const orgs = optionsQuery.data?.organizations ?? [];
  const scenarios = optionsQuery.data?.scenarios ?? [];
  const org = orgs.find(item => item.id === orgId);
  const companyActive = org?.company?.isActive !== false;
  const eligibleScenarios = scenarios.filter(item => !item.organizationId || item.organizationId === orgId);
  const selectedScenario = scenarios.find(item => item.id === scenarioId);
  const validPair = !!orgId && !!scenarioId && !!org && !!selectedScenario &&
    (!selectedScenario.organizationId || selectedScenario.organizationId === orgId);
  const detailKey = ["/api/admin/scenario-overrides", orgId, scenarioId];
  const rubricQuery = useQuery<{ id: string | null; name: string; version: number | null; dimensions: Preview["dimensions"] }>({
    queryKey: ["/api/admin/scenario-overrides", orgId, scenarioId, "rubric", lang],
    enabled: validPair,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/admin/scenario-overrides/${encodeURIComponent(orgId)}/${encodeURIComponent(scenarioId)}/rubric?lang=${lang}`);
      return response.json();
    },
  });
  const detailQuery = useQuery<OverrideRecord | null>({
    queryKey: detailKey,
    enabled: validPair,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/admin/scenario-overrides/${encodeURIComponent(orgId)}/${encodeURIComponent(scenarioId)}`);
      return normalizeRecord(await response.json());
    },
  });
  const record = detailQuery.data ?? null;
  const key = `${orgId}::${scenarioId}`;
  const inputDirty = !!(termKey || termValue || weightKey || weightValue || Object.values(listInputs).some(Boolean));
  const dirty = key === initializedKey && (json(draft) !== json(baseline) || inputDirty);

  useEffect(() => {
    if (!validPair || detailQuery.isLoading || detailQuery.isError || initializedKey === key) return;
    const initial = record?.override ?? blank;
    setDraft(initial);
    setBaseline(initial);
    setBaselineVersion(record?.updatedAt ?? null);
    setBaselineRecordId(record?.id ?? null);
    setTermKey(""); setTermValue(""); setWeightKey(""); setWeightValue(""); setListInputs({});
    setInitializedKey(key);
  }, [validPair, detailQuery.isLoading, detailQuery.isError, record, initializedKey, key]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("scenario-override-dirty", { detail: dirty }));
  }, [dirty]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const previewMutation = useMutation({
    mutationFn: async (request: PreviewRequest) => {
      const response = await apiRequest("POST", `/api/admin/scenario-overrides/${encodeURIComponent(request.orgId)}/${encodeURIComponent(request.scenarioId)}/preview?lang=${lang}`, request.draft);
      return response.json() as Promise<Preview>;
    },
  });
  useEffect(() => {
    if (!validPair || key !== initializedKey || detailQuery.isLoading || detailQuery.isError) return;
    const request = { pairKey: key, orgId, scenarioId, draft };
    const timer = window.setTimeout(() => previewMutation.mutate(request), 350);
    return () => window.clearTimeout(timer);
  // Mutation's mutate function is stable; pair/draft determine the preview.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validPair, key, orgId, scenarioId, initializedKey, detailQuery.isLoading, detailQuery.isError, json(draft), lang]);

  const invalidateLists = useCallback(async () => {
    await client.invalidateQueries({ queryKey: ["/api/admin/scenario-overrides"] });
  }, [client]);
  const refreshConflict = async () => {
    setRefreshingConflict(true);
    setLatest(undefined);
    try {
      const result = await detailQuery.refetch();
      if (result.isError) throw result.error;
      setLatest(result.data ?? null);
    } catch (error) {
      toast({ title: t("admin.contentManagement.overrideUi.toasts.refreshFailed"), description: readError(error, t("admin.contentManagement.overrideUi.requestFailed")), variant: "destructive" });
    } finally { setRefreshingConflict(false); }
  };
  const mutationError = (error: unknown, title: string) => {
    const errorMessage = error instanceof Error ? error.message : "";
    if (errorMessage.includes('"OVERRIDE_CONFLICT"')) {
      setConflict(true);
      void refreshConflict();
      toast({ title: t("admin.contentManagement.overrideUi.toasts.conflict"), description: t("admin.contentManagement.overrideUi.toasts.conflictDescription"), variant: "destructive" });
    } else toast({ title, description: t("admin.contentManagement.overrideUi.requestFailed"), variant: "destructive" });
  };
  const resolveConflict = (keepDraft: boolean) => {
    if (latest === undefined || refreshingConflict) return;
    if (!keepDraft && !window.confirm(t("admin.contentManagement.overrideUi.toasts.discardConflictConfirm"))) return;
    setBaseline(latest?.override ?? blank);
    setBaselineVersion(latest?.updatedAt ?? null);
    setBaselineRecordId(latest?.id ?? null);
    if (!keepDraft) {
      setDraft(latest?.override ?? blank);
      setTermKey(""); setTermValue(""); setWeightKey(""); setWeightValue(""); setListInputs({});
    }
    setConflict(false);
  };
  const saveMutation = useMutation({
    mutationFn: async (payload: ScenarioOverrideData) => {
      const response = await apiRequest("PUT", `/api/admin/scenario-overrides/${encodeURIComponent(orgId)}/${encodeURIComponent(scenarioId)}`, { ...payload, expectedUpdatedAt: baselineVersion, expectedOverrideId: baselineRecordId });
      return response.json() as Promise<OverrideRecord>;
    },
    onSuccess: async (saved, variables) => {
      setDraft(variables);
      setBaseline(variables);
      setBaselineVersion(saved.updatedAt);
      setBaselineRecordId(saved.id);
      client.setQueryData(detailKey, saved);
      setInitializedKey(key);
      await invalidateLists();
      await client.invalidateQueries({ queryKey: detailKey });
      toast({ title: t("admin.contentManagement.overrideUi.toasts.saved"), description: t("admin.contentManagement.overrideUi.toasts.savedDescription") });
    },
    onError: error => mutationError(error, t("admin.contentManagement.overrideUi.toasts.saveFailed")),
  });
  const deleteMutation = useMutation({
    mutationFn: async () => apiRequest("DELETE", `/api/admin/scenario-overrides/${encodeURIComponent(orgId)}/${encodeURIComponent(scenarioId)}`, { expectedUpdatedAt: baselineVersion, expectedOverrideId: baselineRecordId }),
    onSuccess: async () => {
      await invalidateLists();
      await client.invalidateQueries({ queryKey: detailKey });
      setDraft(blank); setBaseline(blank); setInitializedKey(key);
      setBaselineVersion(null);
      setBaselineRecordId(null);
      setTermKey(""); setTermValue(""); setWeightKey(""); setWeightValue(""); setListInputs({});
      toast({ title: t("admin.contentManagement.overrideUi.toasts.deleted"), description: t("admin.contentManagement.overrideUi.toasts.deletedDescription") });
    },
    onError: error => mutationError(error, t("admin.contentManagement.overrideUi.toasts.deleteFailed")),
  });
  const mutationsPending = saveMutation.isPending || deleteMutation.isPending || refreshingConflict;
  const reportQuery = useQuery<OverrideRecord[]>({
    queryKey: ["/api/admin/scenario-overrides", "report", filterOrg, filterScenario],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterOrg) params.set("organizationId", filterOrg);
      if (filterScenario) params.set("scenarioId", filterScenario);
      const response = await apiRequest("GET", "/api/admin/scenario-overrides" + (params.size ? "?" + params.toString() : ""));
      return response.json();
    },
  });
  // The built-in rubric has no translation rows, so its labels come from the locale files.
  const rubricDimensionName = (item: { key: string; name: string }) =>
    rubricQuery.data?.id === "builtin-default" ? dimensionLabel(item.key) : item.name || dimensionLabel(item.key);
  const pendingExampleChanges = pendingExampleTemplate ? exampleChanges(draft, pendingExampleTemplate.data, dimensionLabel) : [];
  const stagedExampleInputs = [
    termKey.trim() || termValue.trim() ? `${t("admin.contentManagement.overrideUi.termGuidance")}: ${termKey.trim() || t("admin.contentManagement.overrideUi.originalTerm")} → ${termValue.trim() || t("admin.contentManagement.overrideUi.organizationTerm")}` : "",
    ...arrayFields.map(field => listInputs[field.key]?.trim() ? `${fieldLabel(field.key)}: ${listInputs[field.key].trim()}` : ""),
    weightKey || weightValue ? `${t("admin.contentManagement.overrideUi.weight")}: ${dimensionLabel(weightKey)}${weightValue ? ` ${weightValue}` : ""}` : "",
  ].filter(Boolean);

  const choose = (nextOrg: string, nextScenario: string) => {
    if (mutationsPending) return;
    if (dirty && !window.confirm(t("admin.contentManagement.overrideUi.toasts.unsavedConfirm"))) return;
    setOrgId(nextOrg); setScenarioId(nextScenario); setInitializedKey("");
    setDraft(blank); setBaseline(blank);
    setConflict(false); setLatest(undefined); setBaselineVersion(null); setBaselineRecordId(null);
  };
  const chooseOrg = (value: string) => {
    const nextScenario = scenarios.some(item => item.id === scenarioId && (!item.organizationId || item.organizationId === value)) ? scenarioId : "";
    choose(value, nextScenario);
  };
  const chooseScenario = (value: string) => choose(orgId, value);
  const addTerm = () => {
    if (mutationsPending) return;
    const k = termKey.trim(); const v = termValue.trim();
    if (!k || !v) { toast({ title: t("admin.contentManagement.overrideUi.toasts.termRequired"), variant: "destructive" }); return; }
    const exists = Object.prototype.hasOwnProperty.call(draft.terminology ?? {}, k);
    if (exists && !window.confirm(t("admin.contentManagement.overrideUi.toasts.replaceTermConfirm", { term: k }))) return;
    setDraft(prev => ({ ...prev, terminology: { ...(prev.terminology ?? {}), [k]: v } }));
    setTermKey(""); setTermValue("");
  };
  const addList = (field: typeof arrayFields[number]["key"]) => {
    if (mutationsPending) return;
    const value = (listInputs[field] ?? "").trim();
    if (!value) return;
    const current = draft[field] ?? [];
    if (!current.includes(value)) setDraft(prev => ({ ...prev, [field]: [...(prev[field] ?? []), value] }));
    setListInputs(prev => ({ ...prev, [field]: "" }));
  };
  const addWeight = () => {
    if (mutationsPending) return;
    const value = Number(weightValue);
    if (!weightKey || !weightValue || !Number.isFinite(value) || value < 0 || value > 10) {
      toast({ title: t("admin.contentManagement.overrideUi.toasts.weightRequired"), variant: "destructive" }); return;
    }
    if (!rubricQuery.data?.dimensions.some(item => item.key === weightKey)) {
      toast({ title: t("admin.contentManagement.overrideUi.toasts.invalidDimension"), variant: "destructive" }); return;
    }
    setDraft(prev => ({ ...prev, evaluationWeights: { ...(prev.evaluationWeights ?? {}), [weightKey]: value } }));
    setWeightKey(""); setWeightValue("");
  };
  const applyExampleTemplate = (template: ExampleTemplate) => {
    if (!isAdmin || !validPair || key !== initializedKey || detailQuery.isLoading || detailQuery.isError || mutationsPending || conflict) return;
    setPendingExampleTemplate(template);
  };
  const replaceDraftWithExample = (template: ExampleTemplate) => {
    setDraft(template.data);
    setTermKey(""); setTermValue(""); setWeightKey(""); setWeightValue(""); setListInputs({});
    setPendingExampleTemplate(null);
  };
  const selectedTemplate = exampleTemplates.find(template => template.id === selectedTemplateId) ?? exampleTemplates[0];
  const save = () => {
    if (conflict || key !== initializedKey) return;
    if (inputDirty) {
      toast({ title: t("admin.contentManagement.overrideUi.toasts.unaddedInputs"), description: t("admin.contentManagement.overrideUi.toasts.unaddedInputsDescription"), variant: "destructive" }); return;
    }
    const parsed = scenarioOverrideDataSchema.safeParse(draft);
    const errors = preview?.errors ?? [];
    if (!parsed.success) {
      toast({ title: t("admin.contentManagement.overrideUi.toasts.settingsInvalid"), variant: "destructive" }); return;
    }
    if (empty(parsed.data)) {
      toast({ title: record ? t("admin.contentManagement.overrideUi.toasts.useExplicitDelete") : t("admin.contentManagement.overrideUi.toasts.emptySettings"), variant: "destructive" }); return;
    }
    if (errors.length || preview?.dimensions.some(item => !Number.isFinite(item.normalizedPercent)) ||
      (preview?.dimensions.length && preview.dimensions.reduce((sum, item) => sum + item.weight, 0) <= 0)) {
      toast({ title: t("admin.contentManagement.overrideUi.toasts.previewErrors"), variant: "destructive" }); return;
    }
    if (!isAdmin || detailQuery.isLoading || detailQuery.isError || !org?.isActive || !companyActive || !preview?.organizationActive || previewMutation.isError || !validPair) return;
    saveMutation.mutate(parsed.data);
  };
  const currentPreviewRequest = previewMutation.variables;
  const preview = currentPreviewRequest?.pairKey === key &&
    currentPreviewRequest.orgId === orgId && currentPreviewRequest.scenarioId === scenarioId &&
    json(currentPreviewRequest.draft) === json(draft) ? previewMutation.data : undefined;
  const reportRows = reportQuery.data ?? [];
  const orgMap = useMemo(() => Object.fromEntries(orgs.map(item => [item.id, item])), [orgs]);
  const scenarioMap = useMemo(() => Object.fromEntries(scenarios.map(item => [item.id, item.title])), [scenarios]);
  const filteredReportRows = useMemo(() => {
    const q = filterSearch.trim().toLowerCase();
    if (!q) return reportRows;
    return reportRows.filter((row) => {
      const orgLabel = orgMap[row.organizationId] ? hierarchy(orgMap[row.organizationId], t) : row.organizationId;
      const scenarioTitle = scenarioMap[row.scenarioId] ?? row.scenarioId;
      const data = row.override ?? blank;
      const haystack = [
        orgLabel,
        scenarioTitle,
        ...Object.keys(data.terminology ?? {}),
        ...Object.values(data.terminology ?? {}),
        ...(data.policyConstraints ?? []),
        ...(data.forbiddenPhrases ?? []),
        ...(data.customIncidents ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [reportRows, filterSearch, orgMap, scenarioMap]);
  const baseSum = preview?.dimensions.reduce((sum, item) => sum + item.baseWeight, 0) ?? 0;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h2 className="text-xl font-semibold">{t("admin.contentManagement.overrideUi.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("admin.contentManagement.overrideUi.description")}</p>
      </header>
      <Card className="border-primary/20 bg-muted/30">
        <CardHeader className="py-3">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
              {t("admin.contentManagement.overrideUi.guideTitle")}
            </CardTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={guideOpen}
              aria-controls="override-beginner-guide"
              data-testid="override-guide-toggle"
              onClick={() => setGuideOpen(prev => !prev)}
            >
              {guideOpen ? (
                <>{t("admin.contentManagement.overrideUi.collapse")}<ChevronUp className="ml-1 h-4 w-4" aria-hidden="true" /></>
              ) : (
                <>{t("admin.contentManagement.overrideUi.expand")}<ChevronDown className="ml-1 h-4 w-4" aria-hidden="true" /></>
              )}
            </Button>
          </div>
        </CardHeader>
        {guideOpen && (
          <CardContent id="override-beginner-guide" className="space-y-4 pt-0 text-xs leading-relaxed text-muted-foreground">
            <div className="space-y-1">
              <p className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.aboutTitle")}</p>
              <p>
                {t("admin.contentManagement.overrideUi.aboutDescription")}
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.sequenceTitle")}</p>
              <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.stepTitles.0")}</span>
                  <p className="mt-1">{t("admin.contentManagement.overrideUi.step1")}</p>
                </li>
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.stepTitles.1")}</span>
                  <p className="mt-1">{t("admin.contentManagement.overrideUi.step2")}</p>
                </li>
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.stepTitles.2")}</span>
                  <p className="mt-1">{t("admin.contentManagement.overrideUi.step3")}</p>
                </li>
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.stepTitles.3")}</span>
                  <p className="mt-1">{t("admin.contentManagement.overrideUi.step4")}</p>
                </li>
              </ol>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.example")}</p>
              <dl className="grid gap-2 rounded-md border bg-background p-3 sm:grid-cols-2">
                <div>
                  <dt className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.termGuidance")}</dt>
                  <dd>{t("admin.contentManagement.overrideUi.guideExample.terminology")}</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.policyConstraints")}</dt>
                  <dd>{t("admin.contentManagement.overrideUi.guideExample.policy")}</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.forbiddenPhrases")}</dt>
                  <dd>{t("admin.contentManagement.overrideUi.guideExample.forbidden")}</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.customIncidents")}</dt>
                  <dd>{t("admin.contentManagement.overrideUi.guideExample.incident")}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.weight")}</dt>
                  <dd>{t("admin.contentManagement.overrideUi.guideExample.weights")}</dd>
                </div>
              </dl>
            </div>
            <div className="space-y-1">
              <p className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.caveatsTitle")}</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>{t("admin.contentManagement.overrideUi.caveatStart")}</li>
                <li>{t("admin.contentManagement.overrideUi.caveatDirectives")}</li>
                <li>{t("admin.contentManagement.overrideUi.caveatWeights")}</li>
              </ul>
            </div>
          </CardContent>
        )}
      </Card>
      {!isAdmin && <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>{t("admin.contentManagement.overrideUi.readOnly")}</AlertDescription></Alert>}
      {optionsQuery.isError && <Alert variant="destructive"><AlertDescription>{t("admin.contentManagement.overrideUi.optionsFailed")} {readError(optionsQuery.error, t("admin.contentManagement.overrideUi.requestFailed"))} <Button variant="outline" size="sm" onClick={() => optionsQuery.refetch()}>{t("admin.contentManagement.overrideUi.retry")}</Button></AlertDescription></Alert>}
      {optionsQuery.isLoading && <div className="space-y-3"><div className="h-10 animate-pulse rounded bg-muted" /><div className="h-24 animate-pulse rounded bg-muted" /></div>}
      {!optionsQuery.isLoading && !optionsQuery.isError && (
        <>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><BarChart3 className="h-4 w-4" />{t("admin.contentManagement.overrideUi.statusTitle")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="min-w-[200px] flex-1 text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.search")}
                  <div className="relative mt-1">
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={filterSearch}
                      onChange={(e) => setFilterSearch(e.target.value)}
                      placeholder={t("admin.contentManagement.overrideUi.searchPlaceholder")}
                      className="pl-9 pr-8"
                      data-testid="override-filter-search"
                    />
                    {filterSearch && (
                      <button
                        type="button"
                        onClick={() => setFilterSearch("")}
                        aria-label={t("admin.contentManagement.overrideUi.clearSearch")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </label>
                <label className="min-w-[180px] flex-1 text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.organization")}
                  <Select value={filterOrg || "all"} onValueChange={value => setFilterOrg(value === "all" ? "" : value)}>
                    <SelectTrigger><SelectValue placeholder={t("admin.contentManagement.overrideUi.allOrganizations")} /></SelectTrigger><SelectContent><SelectItem value="all">{t("admin.contentManagement.overrideUi.allOrganizations")}</SelectItem>{orgs.map(item => <SelectItem key={item.id} value={item.id}>{hierarchy(item, t)}</SelectItem>)}</SelectContent>
                  </Select>
                </label>
                <label className="min-w-[180px] flex-1 text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.scenario")}
                  <Select value={filterScenario || "all"} onValueChange={value => setFilterScenario(value === "all" ? "" : value)}>
                    <SelectTrigger><SelectValue placeholder={t("admin.contentManagement.overrideUi.allScenarios")} /></SelectTrigger><SelectContent><SelectItem value="all">{t("admin.contentManagement.overrideUi.allScenarios")}</SelectItem>{scenarios.map(item => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}</SelectContent>
                  </Select>
                </label>
                {(filterOrg || filterScenario || filterSearch) && <Button variant="ghost" size="sm" onClick={() => { setFilterOrg(""); setFilterScenario(""); setFilterSearch(""); }}>{t("admin.contentManagement.overrideUi.resetFilters")}</Button>}
              </div>
              {!reportQuery.isLoading && !reportQuery.isError && (
                <p className="text-xs text-muted-foreground">
                  {filterOrg || filterScenario || filterSearch
                    ? t("admin.contentManagement.overrideUi.filteredCount", { shown: filteredReportRows.length, total: reportRows.length })
                    : t("admin.contentManagement.overrideUi.totalCount", { count: reportRows.length })}
                </p>
              )}
              {reportQuery.isLoading ? <div className="h-20 animate-pulse rounded bg-muted" /> :
                reportQuery.isError ? <Alert variant="destructive"><AlertDescription>{t("admin.contentManagement.overrideUi.statusFailed")} {readError(reportQuery.error, t("admin.contentManagement.overrideUi.requestFailed"))} <Button size="sm" variant="outline" onClick={() => reportQuery.refetch()}>{t("admin.contentManagement.overrideUi.retry")}</Button></AlertDescription></Alert> :
                filteredReportRows.length === 0 ? <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {filterOrg || filterScenario || filterSearch ? (
                    t("admin.contentManagement.overrideUi.noMatchingSettings")
                  ) : (
                    <>
                      <p className="font-medium text-foreground">{t("admin.contentManagement.overrideUi.emptyTitle")}</p>
                      <p className="mt-1 text-xs">{t("admin.contentManagement.overrideUi.emptyDescription")}</p>
                    </>
                  )}
                </div> : <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>{t("admin.contentManagement.overrideUi.organization")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.scenario")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.configurationCount")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.lastModified")}</TableHead></TableRow></TableHeader><TableBody>
                  {filteredReportRows.map(row => {
                    const data = row.override ?? blank;
                    const count = Object.keys(data.terminology ?? {}).length + (data.policyConstraints?.length ?? 0) + (data.forbiddenPhrases?.length ?? 0) + Object.keys(data.evaluationWeights ?? {}).length + (data.customIncidents?.length ?? 0);
                    return (
                      <TableRow
                        key={row.id}
                        className="cursor-pointer"
                        onClick={() => {
                          choose(row.organizationId, row.scenarioId);
                          document.getElementById("override-editor-section")?.scrollIntoView({ behavior: "smooth" });
                        }}
                      >
                        <TableCell>{orgMap[row.organizationId] ? hierarchy(orgMap[row.organizationId], t) : row.organizationId}</TableCell>
                        <TableCell>{scenarioMap[row.scenarioId] ?? row.scenarioId}</TableCell>
                        <TableCell>{count === 0 ? <Badge variant="outline" className="text-amber-700">{t("admin.contentManagement.overrideUi.legacyEmpty")}</Badge> : count}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{row.updatedAt ? new Date(row.updatedAt).toLocaleString(i18n.language) : "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody></Table></div>}
            </CardContent>
          </Card>
          <div id="override-editor-section">
            <Card>
              <CardHeader className="space-y-1">
                <CardTitle className="text-base">{t("admin.contentManagement.overrideUi.targetTitle")}</CardTitle>
                <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.targetDescription")}</p>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <label className="text-sm font-medium">{t("admin.contentManagement.overrideUi.organization")}<Select value={orgId} onValueChange={chooseOrg} disabled={mutationsPending}><SelectTrigger><SelectValue placeholder={t("admin.contentManagement.overrideUi.selectOrganization")} /></SelectTrigger><SelectContent>{orgs.map(item => <SelectItem key={item.id} value={item.id}>{hierarchy(item, t)}</SelectItem>)}</SelectContent></Select></label>
                <label className="text-sm font-medium">{t("admin.contentManagement.overrideUi.scenario")}<Select value={scenarioId} onValueChange={chooseScenario} disabled={mutationsPending}><SelectTrigger><SelectValue placeholder={t("admin.contentManagement.overrideUi.selectScenario")} /></SelectTrigger><SelectContent>{eligibleScenarios.map(item => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}</SelectContent></Select></label>
              </CardContent>
            </Card>
          </div>
          {orgId && <ScenarioOverrideHistory key={`${orgId}:${scenarioId}`} organizationId={orgId} scenarioId={scenarioId} />}
          {validPair && <div className="space-y-4">
            {conflict && <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>
              <p>{t("admin.contentManagement.overrideUi.conflict")}</p>
              {latest !== undefined && <section className="my-3"><h4 className="font-medium">{t("admin.contentManagement.overrideUi.latest")}</h4><p className="text-xs">{latest ? t("admin.contentManagement.overrideUi.updated", { date: new Date(latest.updatedAt).toLocaleString(i18n.language) }) : t("admin.contentManagement.overrideUi.noSavedSettings")}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(latest?.override ?? {}, null, 2)}</pre></section>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={refreshingConflict} onClick={() => void refreshConflict()}>{refreshingConflict ? t("admin.contentManagement.overrideUi.toasts.refreshing") : t("admin.contentManagement.overrideUi.toasts.refreshLatest")}</Button>
                <Button variant="outline" size="sm" disabled={latest === undefined || refreshingConflict} onClick={() => resolveConflict(true)}>{t("admin.contentManagement.overrideUi.keepDraft")}</Button>
                <Button variant="outline" size="sm" disabled={latest === undefined || refreshingConflict} onClick={() => resolveConflict(false)}>{t("admin.contentManagement.overrideUi.discardDraft")}</Button>
              </div>
            </AlertDescription></Alert>}
            {detailQuery.isLoading && <Card><CardContent className="space-y-3 p-6"><div className="h-5 w-1/3 animate-pulse rounded bg-muted" /><div className="h-20 animate-pulse rounded bg-muted" /></CardContent></Card>}
            {detailQuery.isError && <Alert variant="destructive"><AlertDescription>{t("admin.contentManagement.overrideUi.detailFailed")} {readError(detailQuery.error, t("admin.contentManagement.overrideUi.requestFailed"))} <Button size="sm" variant="outline" onClick={() => detailQuery.refetch()}><RefreshCw className="mr-2 h-4 w-4" />{t("admin.contentManagement.overrideUi.retry")}</Button></AlertDescription></Alert>}
            {!detailQuery.isLoading && !detailQuery.isError && <>
              {org && (!org.isActive || !companyActive) && <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>{t("admin.contentManagement.overrideUi.inactive")}</AlertDescription></Alert>}
              {record && empty(record.override) && <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>{t("admin.contentManagement.overrideUi.emptyLegacy")}</AlertDescription></Alert>}
              <Card>
              <CardHeader className="space-y-1">
                  <CardTitle className="text-sm">{t("admin.contentManagement.overrideUi.templatesTitle")}</CardTitle>
                  <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.templatesDescription")}</p>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                      <SelectTrigger aria-label={t("admin.contentManagement.overrideUi.templateSelect")} className="min-w-64 flex-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {exampleTemplates.map(template => <SelectItem key={template.id} value={template.id}>{template.title}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`${selectedTemplate.title} ${t("admin.contentManagement.overrideUi.previewContent")}`}
                      disabled={!isAdmin || !validPair || key !== initializedKey || detailQuery.isLoading || detailQuery.isError || mutationsPending || conflict}
                      onClick={() => applyExampleTemplate(selectedTemplate)}
                    >
                      {t("admin.contentManagement.overrideUi.previewContent")}
                    </Button>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-sm font-medium">{selectedTemplate.title}</p>
                    <p className="text-xs text-muted-foreground">{selectedTemplate.description}</p>
                  </div>
                </CardContent>
              </Card>
              <Card><CardHeader><CardTitle className="text-sm">{t("admin.contentManagement.overrideUi.termGuidance")}</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.terminologyDescription")}</p>
                <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.termExample")}</p>
                <div className="flex flex-wrap gap-2">{Object.entries(draft.terminology ?? {}).map(([from, to]) => <Badge key={from} variant="secondary" className="gap-2 py-1">{from}<span aria-hidden="true">→</span>{to}<button type="button" aria-label={t("admin.contentManagement.overrideUi.removeTerm", { term: from })} disabled={!isAdmin || mutationsPending} onClick={() => setDraft(prev => { const next = { ...(prev.terminology ?? {}) }; delete next[from]; return { ...prev, terminology: next }; })}><X className="h-3 w-3" /></button></Badge>)}</div>
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><Input aria-label={t("admin.contentManagement.overrideUi.originalTerm")} placeholder={t("admin.contentManagement.overrideUi.originalTermPlaceholder")} value={termKey} onChange={event => setTermKey(event.target.value)} disabled={!isAdmin || mutationsPending} /><Input aria-label={t("admin.contentManagement.overrideUi.organizationTerm")} placeholder={t("admin.contentManagement.overrideUi.organizationTermPlaceholder")} value={termValue} onChange={event => setTermValue(event.target.value)} disabled={!isAdmin || mutationsPending} /><Button type="button" variant="outline" onClick={addTerm} disabled={!isAdmin || mutationsPending}><Plus className="mr-1 h-4 w-4" />{t("admin.contentManagement.overrideUi.addOrReplace")}</Button></div>
              </CardContent></Card>
              {arrayFields.map(field => <Card key={field.key}><CardHeader><CardTitle className="text-sm">{fieldLabel(field.key)}</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">{t(`admin.contentManagement.overrideUi.fields.${field.key}Note`)}</p>
                <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{t(`admin.contentManagement.overrideUi.fieldHints.${field.key}.example`)}</p>
                <ul className="space-y-2">{(draft[field.key] ?? []).map((value, index) => <li key={`${value}-${index}`} className="flex items-start gap-2 rounded bg-muted/40 px-3 py-2 text-sm"><span className="flex-1">{value}</span><button type="button" aria-label={t("admin.contentManagement.overrideUi.removeFieldItem", { field: fieldLabel(field.key) })} disabled={!isAdmin || mutationsPending} onClick={() => setDraft(prev => ({ ...prev, [field.key]: (prev[field.key] ?? []).filter((_, i) => i !== index) }))}><X className="h-4 w-4" /></button></li>)}</ul>
                <div className="flex gap-2"><Input placeholder={t(`admin.contentManagement.overrideUi.fieldHints.${field.key}.placeholder`)} value={listInputs[field.key] ?? ""} onChange={event => setListInputs(prev => ({ ...prev, [field.key]: event.target.value }))} disabled={!isAdmin || mutationsPending} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addList(field.key); } }} /><Button type="button" variant="outline" onClick={() => addList(field.key)} disabled={!isAdmin || mutationsPending}><Plus className="mr-1 h-4 w-4" />{t("admin.contentManagement.overrideUi.add")}</Button></div>
              </CardContent></Card>)}
              <Card><CardHeader><CardTitle className="text-sm">{t("admin.contentManagement.overrideUi.rubricTitle")}</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-sm font-medium">{t("admin.contentManagement.overrideUi.rubricLoading", { name: rubricQuery.data?.id === "builtin-default" ? t("admin.contentManagement.overrideUi.builtinRubric") : rubricQuery.data?.name ?? "…" })}{rubricQuery.data?.version != null ? ` · v${rubricQuery.data.version}` : ""}</p>
                {rubricQuery.isError && <Alert variant="destructive"><AlertDescription>{t("admin.contentManagement.overrideUi.rubricLoadFailed")} {readError(rubricQuery.error, t("admin.contentManagement.overrideUi.requestFailed"))} <Button size="sm" variant="outline" onClick={() => rubricQuery.refetch()}>{t("admin.contentManagement.overrideUi.retry")}</Button></AlertDescription></Alert>}
                <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.rubricInstruction")}</p>
                <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  {t("admin.contentManagement.overrideUi.calculationExample")}
                </p>
                <div className="flex flex-wrap gap-2">{Object.entries(draft.evaluationWeights ?? {}).map(([keyName, value]) => <Badge key={keyName} variant="outline" className="gap-2">{dimensionLabel(keyName)}: {value}<button type="button" aria-label={t("admin.contentManagement.overrideUi.removeWeight", { dimension: dimensionLabel(keyName) })} disabled={!isAdmin || mutationsPending} onClick={() => setDraft(prev => { const next = { ...(prev.evaluationWeights ?? {}) }; delete next[keyName]; return { ...prev, evaluationWeights: next }; })}><X className="h-3 w-3" /></button></Badge>)}</div>
                <div className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                  <Select value={weightKey} onValueChange={setWeightKey} disabled={!isAdmin || mutationsPending || !rubricQuery.data?.dimensions.length}><SelectTrigger aria-label={t("admin.contentManagement.overrideUi.rubricDimensionAria")}><SelectValue placeholder={t("admin.contentManagement.overrideUi.selectRubricDimension")} /></SelectTrigger><SelectContent>{(rubricQuery.data?.dimensions ?? []).map(item => <SelectItem key={item.key} value={item.key}>{rubricDimensionName(item)}</SelectItem>)}</SelectContent></Select>
                  <Input type="number" min="0" max="10" step="0.1" value={weightValue} onChange={event => setWeightValue(event.target.value)} placeholder={t("admin.contentManagement.overrideUi.weightPlaceholder")} disabled={!isAdmin || mutationsPending} />
                  <Button type="button" variant="outline" onClick={addWeight} disabled={!isAdmin || mutationsPending}><Plus className="mr-1 h-4 w-4" />{t("admin.contentManagement.overrideUi.addReplace")}</Button>
                </div>
                {previewMutation.isPending ? <div className="h-10 animate-pulse rounded bg-muted" /> : previewMutation.isError && !preview ? <Alert variant="destructive"><AlertDescription>{t("admin.contentManagement.overrideUi.previewLoadingFailed")} {readError(previewMutation.error, t("admin.contentManagement.overrideUi.requestFailed"))} <Button size="sm" variant="outline" onClick={() => previewMutation.mutate({ pairKey: key, orgId, scenarioId, draft })}>{t("admin.contentManagement.overrideUi.retry")}</Button></AlertDescription></Alert> : preview ? <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>{t("admin.contentManagement.overrideUi.dimension")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.baseWeight")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.finalWeight")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.normalizedWeight")}</TableHead></TableRow></TableHeader><TableBody>{preview.dimensions.map(item => <TableRow key={item.key}><TableCell>{rubricDimensionName(item)}</TableCell><TableCell>{item.baseWeight}</TableCell><TableCell>{item.weight}</TableCell><TableCell>{Number.isFinite(item.normalizedPercent) ? `${item.normalizedPercent.toFixed(1)}%` : t("admin.contentManagement.overrideUi.notApplicable")}</TableCell></TableRow>)}</TableBody></Table><p className="mt-2 text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.baseRelativeTotal", { sum: baseSum.toFixed(2) })}</p></div> : <p className="text-sm text-muted-foreground">{t("admin.contentManagement.overrideUi.previewPreparing")}</p>}
              </CardContent></Card>
              {previewMutation.isError && <Alert variant="destructive"><AlertDescription>{t("admin.contentManagement.overrideUi.previewCannotSave")}</AlertDescription></Alert>}
              {preview?.errors?.length ? <Alert variant="destructive"><AlertDescription>{t("admin.contentManagement.overrideUi.previewValidationErrors")}</AlertDescription></Alert> : null}
              {preview && <Card><CardHeader><CardTitle className="text-sm">{t("admin.contentManagement.overrideUi.previewTitle")}</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.previewDescription")}</p>
                <div className="grid gap-3 lg:grid-cols-3">{([
                  { title: t("admin.contentManagement.overrideUi.commonDefaults"), subtitle: t("admin.contentManagement.overrideUi.scenarioDefaults"), data: preview.base },
                  { title: t("admin.contentManagement.overrideUi.organizationDraft"), subtitle: t("admin.contentManagement.overrideUi.organizationDraftDescription"), data: preview.override },
                  { title: t("admin.contentManagement.overrideUi.finalApplied"), subtitle: t("admin.contentManagement.overrideUi.finalAppliedDescription"), data: preview.effective },
                ] as const).map(panel => <section key={panel.title} className="min-w-0 rounded-md border p-3"><h4 className="font-medium">{panel.title}</h4><p className="mb-2 text-[11px] text-muted-foreground">{panel.subtitle}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(panel.data, null, 2)}</pre></section>)}</div>
                {!preview.organizationActive && <p className="text-sm text-destructive">{t("admin.contentManagement.overrideUi.inactiveCannotApply")}</p>}
              </CardContent></Card>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                {record && <Button type="button" variant="destructive" disabled={!isAdmin || conflict || mutationsPending || detailQuery.isLoading || detailQuery.isError || key !== initializedKey} onClick={() => { if (window.confirm(t("admin.contentManagement.overrideUi.deleteConfirm"))) deleteMutation.mutate(); }}><Trash2 className="mr-2 h-4 w-4" />{deleteMutation.isPending ? t("admin.contentManagement.overrideUi.deleting") : t("admin.contentManagement.overrideUi.deleteOverride")}</Button>}
                <Button type="button" onClick={save} disabled={!isAdmin || conflict || mutationsPending || detailQuery.isLoading || detailQuery.isError || key !== initializedKey || !org?.isActive || !companyActive || !preview || previewMutation.isPending || previewMutation.isError || !!preview.errors.length || preview.organizationActive === false || !dirty || inputDirty || empty(draft)}><Save className="mr-2 h-4 w-4" />{saveMutation.isPending ? t("admin.contentManagement.overrideUi.saving") : record ? t("admin.contentManagement.overrideUi.saveChanges") : t("admin.contentManagement.overrideUi.saveNewOverride")}</Button>
              </div>
            </>}
          </div>}
        </>
      )}
      <AlertDialog
        open={pendingExampleTemplate !== null}
        onOpenChange={open => { if (!open) setPendingExampleTemplate(null); }}
      >
        {pendingExampleTemplate && (
          <AlertDialogContent className="max-h-[90vh] w-full max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-2xl">
            <AlertDialogHeader>
              <AlertDialogTitle>{t("admin.contentManagement.overrideUi.templateDiffTitle")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("admin.contentManagement.overrideUi.templateDiffDescription", { title: pendingExampleTemplate.title })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="space-y-2 rounded-md border p-3" aria-label={t("admin.contentManagement.overrideUi.currentDraft")}>
                  <h3 className="font-medium">{t("admin.contentManagement.overrideUi.currentDraft")}</h3>
                  {([
                    { title: t("admin.contentManagement.overrideUi.termGuidance"), values: Object.entries(draft.terminology ?? {}).map(([term, guidance]) => `${term} → ${guidance}`) },
                    ...arrayFields.map(field => ({ title: fieldLabel(field.key), values: [...(draft[field.key] ?? [])] })),
                    { title: t("admin.contentManagement.overrideUi.weight"), values: Object.entries(draft.evaluationWeights ?? {}).map(([keyName, value]) => `${dimensionLabel(keyName)}: ${value}`) },
                  ]).map(section => (
                    <div key={section.title}>
                      <h4 className="text-xs font-medium text-muted-foreground">{section.title}</h4>
                      {section.values.length ? <ul className="list-disc break-words pl-5 text-xs">{section.values.map((value, index) => <li key={`${section.title}-${index}`}>{value}</li>)}</ul> : <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.noSettings")}</p>}
                    </div>
                  ))}
                </section>
                <section className="space-y-2 rounded-md border p-3" aria-label={t("admin.contentManagement.overrideUi.selectedTemplate")}>
                  <h3 className="font-medium">{t("admin.contentManagement.overrideUi.selectedTemplate")}</h3>
                  {([
                    { title: t("admin.contentManagement.overrideUi.termGuidance"), values: Object.entries(pendingExampleTemplate.data.terminology ?? {}).map(([term, guidance]) => `${term} → ${guidance}`) },
                    ...arrayFields.map(field => ({ title: fieldLabel(field.key), values: [...(pendingExampleTemplate.data[field.key] ?? [])] })),
                    { title: t("admin.contentManagement.overrideUi.weight"), values: Object.entries(pendingExampleTemplate.data.evaluationWeights ?? {}).map(([keyName, value]) => `${dimensionLabel(keyName)}: ${value}`) },
                  ]).map(section => (
                    <div key={section.title}>
                      <h4 className="text-xs font-medium text-muted-foreground">{section.title}</h4>
                      {section.values.length ? <ul className="list-disc break-words pl-5 text-xs">{section.values.map((value, index) => <li key={`${section.title}-${index}`}>{value}</li>)}</ul> : <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.noSettings")}</p>}
                    </div>
                  ))}
                </section>
              </div>
              <section className="space-y-2">
                <h3 className="font-medium">{t("admin.contentManagement.overrideUi.changesOnApply")}</h3>
                {pendingExampleChanges.length ? <ul className="space-y-2">
                  {pendingExampleChanges.map(change => (
                    <li key={change.id} className="flex flex-col gap-1 rounded-md border p-2">
                      <div className="flex items-center gap-2"><Badge variant={change.status === "removed" ? "destructive" : "secondary"}>{t(`admin.contentManagement.overrideUi.status${change.status === "added" ? "Added" : change.status === "removed" ? "Removed" : "Changed"}`)}</Badge><span className="text-xs font-medium">{changeLabel(change)}</span></div>
                      {change.before !== undefined && <p className="break-words text-xs"><span className="text-muted-foreground">{t("admin.contentManagement.overrideUi.currentValue")} </span>{change.before}</p>}
                      {change.after !== undefined && <p className="break-words text-xs"><span className="text-muted-foreground">{t("admin.contentManagement.overrideUi.templateValue")} </span>{change.after}</p>}
                    </li>
                  ))}
                </ul> : <p className="text-xs text-muted-foreground">{t("admin.contentManagement.overrideUi.sameValues")}</p>}
              </section>
              {!!stagedExampleInputs.length && <section className="space-y-1 rounded-md border border-destructive/50 p-3">
                <h3 className="font-medium">{t("admin.contentManagement.overrideUi.stagedInputsRemoved")}</h3>
                <ul className="list-disc break-words pl-5 text-xs">{stagedExampleInputs.map((value, index) => <li key={`${index}-${value}`}>{value}</li>)}</ul>
              </section>}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("admin.contentManagement.overrideUi.cancel")}</AlertDialogCancel>
              <AlertDialogAction
                disabled={!isAdmin}
                onClick={event => {
                  event.preventDefault();
                  if (!isAdmin || !pendingExampleTemplate) return;
                  replaceDraftWithExample(pendingExampleTemplate);
                }}
              >
                {t("admin.contentManagement.overrideUi.applyTemplate")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}
