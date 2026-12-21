import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, BookOpen, ChevronDown, ChevronUp, Plus, RefreshCw, Save, Search, Trash2, X } from "lucide-react";
import { scenarioOverrideDataSchema, type ScenarioOverrideData } from "@shared/schema";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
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
const labels: Record<string, string> = { clarity: "명확성", empathy: "공감", logic: "논리", ownership: "책임감", actionPlan: "실행 계획" };
const exampleTemplates: ExampleTemplate[] = [
  {
    id: "b2b-delivery-delay",
    title: "B2B 납기 지연 응대",
    description: "영업·고객지원 조직에서 납기 지연 문의에 응대하는 예시입니다.",
    data: {
      terminology: { 고객: "고객사 담당자", 제품: "솔루션" },
      policyConstraints: ["확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다."],
      forbiddenPhrases: ["원래 규정이 그렇습니다", "저희 쪽 잘못은 아닙니다"],
      customIncidents: ["상대방이 계약 해지를 언급하면 먼저 불편에 공감하고, 확인된 대안 일정과 다음 안내 시점을 제시한다."],
    },
  },
  {
    id: "customer-product-inquiry",
    title: "제품·서비스 문의 응대",
    description: "고객의 기능, 이용 방법, 도입 가능 여부를 안내하는 예시입니다.",
    data: {
      terminology: { 사용자: "고객", 기능: "제공 기능", "무료 체험": "체험 이용" },
      policyConstraints: ["현재 공개된 안내 자료나 확인된 제품 정보만 설명한다. 미확정 기능, 출시 일정, 가격은 확정된 사실처럼 답하지 않고 담당자 확인을 안내한다."],
      forbiddenPhrases: ["당연히 됩니다", "아마 곧 나올 거예요"],
      customIncidents: ["문의 내용이 모호하면 사용 목적과 현재 겪는 문제를 먼저 한 가지씩 확인한 뒤 관련 안내만 제공한다."],
    },
  },
  {
    id: "service-outage",
    title: "서비스 장애 안내",
    description: "접속 오류나 기능 장애를 겪는 고객에게 상황과 다음 안내를 전하는 예시입니다.",
    data: {
      terminology: { 장애: "서비스 이용 문제", 복구: "정상화" },
      policyConstraints: ["장애 원인, 영향 범위, 복구 완료 시각은 확인된 내용만 안내한다. 확인되지 않은 정보는 추측하지 않고 다음 공지 예정 시점을 알린다."],
      forbiddenPhrases: ["금방 해결됩니다", "고객님 환경 문제입니다"],
      customIncidents: ["여러 고객에게 영향이 있는 것으로 보이면 개인 기기 설정 안내부터 반복하지 말고, 공지된 장애 상태와 공식 안내 경로를 먼저 공유한다."],
    },
  },
  {
    id: "refund-complaint",
    title: "환불·불만 접수 응대",
    description: "환불 요청이나 강한 불만을 차분히 접수하고 검토 절차를 안내하는 예시입니다.",
    data: {
      terminology: { 환불: "환불 검토", 민원: "고객 의견" },
      policyConstraints: ["환불 가능 여부와 처리 기한은 적용 정책과 담당자 확인 후 안내한다. 접수만으로 승인이나 처리 완료를 약속하지 않는다."],
      forbiddenPhrases: ["환불은 절대 안 됩니다", "그건 고객님 책임입니다"],
      customIncidents: ["고객이 화가 난 경우 먼저 불편을 인정하고 요청 사항을 요약해 확인한 뒤, 필요한 정보와 검토 후 회신 절차를 안내한다."],
    },
  },
  {
    id: "refund-inquiry",
    title: "환불 문의 응대",
    description: "구매 내역과 환불 조건을 확인한 뒤 가능한 절차와 일정을 안내합니다.",
    data: {
      terminology: { 고객: "고객님", "환불 요청": "환불 문의", 주문: "구매 내역" },
      policyConstraints: ["구매 내역과 적용되는 환불 조건을 확인하기 전에는 환불 가능 여부나 금액을 확답하지 않는다."],
      forbiddenPhrases: ["무조건 환불됩니다", "규정상 불가합니다"],
      customIncidents: ["고객이 환불을 강하게 요구하면 먼저 불편에 공감하고 주문 정보와 구매 경로를 확인해 담당 절차를 안내한다."],
    } satisfies ScenarioOverrideData,
  },
  {
    id: "schedule-change",
    title: "일정 변경 요청 응대",
    description: "변경 가능한 시간을 확인하고 확정 전에는 약속하지 않습니다.",
    data: {
      terminology: { 고객: "고객사 담당자", 일정: "미팅 일정", 담당자: "담당 팀" },
      policyConstraints: ["참석자와 담당 팀의 가능 시간을 확인하기 전에는 변경 일정을 확정하거나 약속하지 않는다."],
      forbiddenPhrases: ["그 시간은 안 됩니다", "무조건 가능합니다"],
      customIncidents: ["고객이 촉박한 변경을 요청하면 가능한 대안을 확인할 회신 시점을 먼저 안내하고, 확정된 일정은 다시 서면으로 공유한다."],
    } satisfies ScenarioOverrideData,
  },
  {
    id: "product-outage",
    title: "제품 장애 문의 응대",
    description: "영향 범위를 확인하고 검증된 상태와 우회 방법을 공유합니다.",
    data: {
      terminology: { 고객: "고객사 담당자", 제품: "서비스", 장애: "서비스 이용 문제" },
      policyConstraints: ["장애 원인이나 복구 예상 시간을 확인하기 전에는 추측하거나 복구 시점을 확답하지 않는다."],
      forbiddenPhrases: ["문제없습니다", "곧 복구됩니다"],
      customIncidents: ["여러 사용자가 영향을 받는 경우 영향 범위와 발생 시각을 확인하고, 검증된 우회 방법 및 다음 상태 안내 시점을 공유한다."],
    } satisfies ScenarioOverrideData,
  },
];
const arrayFields = [
  {
    key: "policyConstraints",
    label: "정책 제약",
    note: "AI가 대화 중 반드시 지켜야 할 조직의 응대 원칙이나 안내 절차를 적습니다. AI 응답 참고 지침이며, 자동 감점이나 법적 준수를 보장하지 않고 기본 안전 규칙보다 우선할 수 없습니다.",
    example: "예: 보상 금액이나 할인율을 즉석에서 약속하지 말고 담당자 확인 후 안내한다.",
    placeholder: "예: 구체적인 보상 금액은 담당자 확인 후 회신하겠다고 안내한다.",
  },
  {
    key: "forbiddenPhrases",
    label: "금지 표현",
    note: "조직 문화나 브랜드 톤에 맞지 않아 AI 응답에서 피해야 할 말투·표현을 적습니다. AI 응답 작성 참고용이며, 학습자의 발화를 자동 감점하거나 차단하지 않습니다.",
    example: "예: “원래 규정이 그렇습니다”, “저희 쪽 잘못은 아닙니다”",
    placeholder: "예: 원래 규정이 그렇습니다",
  },
  {
    key: "customIncidents",
    label: "추가 상황 지침",
    note: "특정 민원·돌발 상황이나 조직 특유의 맥락이 나올 때 AI가 참고할 대응 안내를 적습니다. 대화 흐름에 참고할 배경 지침이며, 특정 사건을 자동으로 발생시키지는 않습니다.",
    example: "예: 상대방이 계약 해지를 언급하면 먼저 불편에 공감한 뒤 대안 일정을 제시한다.",
    placeholder: "예: 상대방이 계약 해지를 언급하면 먼저 공감한 뒤 대안 일정을 제시한다.",
  },
] as const;

function normalizeRecord(value: any): OverrideRecord | null {
  if (!value) return null;
  return value.override ? value : { ...value, override: value };
}
function empty(data: ScenarioOverrideData) {
  return !Object.keys(data.terminology ?? {}).length && !(data.policyConstraints ?? []).length &&
    !(data.forbiddenPhrases ?? []).length && !Object.keys(data.evaluationWeights ?? {}).length &&
    !(data.customIncidents ?? []).length;
}
function hierarchy(org: Organization) {
  return `${org.company?.name ?? "회사 미지정"} / ${org.name}${org.isActive ? "" : " · 비활성"}`;
}
function json(value: unknown) { return JSON.stringify(value ?? {}); }
function readError(error: unknown) { return error instanceof Error ? error.message : "요청을 완료하지 못했습니다."; }

type ExampleChange = { id: string; status: "추가" | "변경" | "제거"; label: string; before?: string; after?: string };
function exampleChanges(current: ScenarioOverrideData, template: ScenarioOverrideData): ExampleChange[] {
  const changes: ExampleChange[] = [];
  const compareMap = (field: string, before: Record<string, unknown>, after: Record<string, unknown>, format: (key: string, value: unknown) => string) => {
    for (const key of Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))) {
      const hasBefore = Object.prototype.hasOwnProperty.call(before, key);
      const hasAfter = Object.prototype.hasOwnProperty.call(after, key);
      if (hasBefore && hasAfter && json(before[key]) === json(after[key])) continue;
      changes.push({
        id: `${field}:${key}`,
        status: !hasBefore ? "추가" : !hasAfter ? "제거" : "변경",
        label: key,
        ...(hasBefore ? { before: format(key, before[key]) } : {}),
        ...(hasAfter ? { after: format(key, after[key]) } : {}),
      });
    }
  };
  compareMap("terminology", current.terminology ?? {}, template.terminology ?? {}, (key, value) => `${key} → ${String(value)}`);
  compareMap("evaluationWeights", current.evaluationWeights ?? {}, template.evaluationWeights ?? {}, (key, value) => `${labels[key] ?? key}: ${String(value)}`);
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
        changes.push({ id: `${field.key}:removed:${value}:${index}`, status: "제거", label: field.label, before: value });
      }
      for (let index = 0; index < Math.max(afterCount - beforeCount, 0); index++) {
        changes.push({ id: `${field.key}:added:${value}:${index}`, status: "추가", label: field.label, after: value });
      }
    }
  }
  return changes;
}

export function ScenarioOverrideManager() {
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
  const [pendingExampleTemplate, setPendingExampleTemplate] = useState<typeof exampleTemplates[number] | null>(null);
  const [weightKey, setWeightKey] = useState("");
  const [weightValue, setWeightValue] = useState("");
  const [filterOrg, setFilterOrg] = useState("");
  const [filterScenario, setFilterScenario] = useState("");
  const [filterSearch, setFilterSearch] = useState("");
  const [guideOpen, setGuideOpen] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState(exampleTemplates[0].id);

  const optionsQuery = useQuery<Options>({ queryKey: ["/api/admin/scenario-overrides/options"] });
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
    queryKey: ["/api/admin/scenario-overrides", orgId, scenarioId, "rubric"],
    enabled: validPair,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/admin/scenario-overrides/${encodeURIComponent(orgId)}/${encodeURIComponent(scenarioId)}/rubric`);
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
      const response = await apiRequest("POST", `/api/admin/scenario-overrides/${encodeURIComponent(request.orgId)}/${encodeURIComponent(request.scenarioId)}/preview`, request.draft);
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
  }, [validPair, key, orgId, scenarioId, initializedKey, detailQuery.isLoading, detailQuery.isError, json(draft)]);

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
      toast({ title: "최신 설정 조회 실패", description: readError(error), variant: "destructive" });
    } finally { setRefreshingConflict(false); }
  };
  const mutationError = (error: unknown, title: string) => {
    if (readError(error).includes('"OVERRIDE_CONFLICT"')) {
      setConflict(true);
      void refreshConflict();
      toast({ title: "다른 관리자의 변경과 충돌했습니다", description: "입력한 초안은 보존했습니다. 최신 설정을 확인한 뒤 다시 저장하거나 삭제하세요.", variant: "destructive" });
    } else toast({ title, description: readError(error), variant: "destructive" });
  };
  const resolveConflict = (keepDraft: boolean) => {
    if (latest === undefined || refreshingConflict) return;
    if (!keepDraft && !window.confirm("현재 초안과 추가 전 입력을 버리고 최신 설정으로 바꿀까요?")) return;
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
      toast({ title: "저장 완료", description: "선택한 조직의 새 실행부터 설정이 적용됩니다." });
    },
    onError: error => mutationError(error, "저장 실패"),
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
      toast({ title: "삭제 완료", description: "새 실행은 기본 설정으로 돌아갑니다. 기존 실행은 변경되지 않습니다." });
    },
    onError: error => mutationError(error, "삭제 실패"),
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
  const pendingExampleChanges = pendingExampleTemplate ? exampleChanges(draft, pendingExampleTemplate.data) : [];
  const stagedExampleInputs = [
    termKey.trim() || termValue.trim() ? `용어 지침: ${termKey.trim() || "(원래 용어 없음)"} → ${termValue.trim() || "(지침 없음)"}` : "",
    ...arrayFields.map(field => listInputs[field.key]?.trim() ? `${field.label}: ${listInputs[field.key].trim()}` : ""),
    weightKey || weightValue ? `평가 가중치: ${labels[weightKey] ?? (weightKey || "(항목 없음)")}${weightValue ? ` ${weightValue}` : ""}` : "",
  ].filter(Boolean);

  const choose = (nextOrg: string, nextScenario: string) => {
    if (mutationsPending) return;
    if (dirty && !window.confirm("저장되지 않은 변경 사항이 있습니다. 버리고 선택을 바꾸시겠습니까?")) return;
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
    if (!k || !v) { toast({ title: "용어와 대체 지침을 모두 입력하세요.", variant: "destructive" }); return; }
    const exists = Object.prototype.hasOwnProperty.call(draft.terminology ?? {}, k);
    if (exists && !window.confirm(`“${k}” 지침을 기존 값에서 새 값으로 교체하시겠습니까?`)) return;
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
      toast({ title: "평가 항목과 0~10 사이의 유한한 가중치를 입력하세요.", variant: "destructive" }); return;
    }
    if (!rubricQuery.data?.dimensions.some(item => item.key === weightKey)) {
      toast({ title: "이 시나리오의 실제 평가 항목이 아닙니다.", variant: "destructive" }); return;
    }
    setDraft(prev => ({ ...prev, evaluationWeights: { ...(prev.evaluationWeights ?? {}), [weightKey]: value } }));
    setWeightKey(""); setWeightValue("");
  };
  const applyExampleTemplate = (template: ExampleTemplate) => {
    if (!isAdmin || !validPair || key !== initializedKey || detailQuery.isLoading || detailQuery.isError || mutationsPending || conflict) return;
    setPendingExampleTemplate(template);
  };
  const replaceDraftWithExample = (template: typeof exampleTemplates[number]) => {
    setDraft(template.data);
    setTermKey(""); setTermValue(""); setWeightKey(""); setWeightValue(""); setListInputs({});
    setPendingExampleTemplate(null);
  };
  const selectedTemplate = exampleTemplates.find(template => template.id === selectedTemplateId) ?? exampleTemplates[0];
  const save = () => {
    if (conflict || key !== initializedKey) return;
    if (inputDirty) {
      toast({ title: "아직 추가하지 않은 입력이 있습니다.", description: "각 입력의 추가 버튼을 눌러 초안에 반영한 뒤 저장하세요.", variant: "destructive" }); return;
    }
    const parsed = scenarioOverrideDataSchema.safeParse(draft);
    const errors = preview?.errors ?? [];
    if (!parsed.success) {
      toast({ title: "설정을 확인하세요", description: parsed.error.issues.map(issue => issue.message).join(", "), variant: "destructive" }); return;
    }
    if (empty(parsed.data)) {
      toast({ title: record ? "기존 설정 전체 삭제는 명시적 삭제를 이용하세요." : "빈 설정은 저장할 수 없습니다.", variant: "destructive" }); return;
    }
    if (errors.length || preview?.dimensions.some(item => !Number.isFinite(item.normalizedPercent)) ||
      (preview?.dimensions.length && preview.dimensions.reduce((sum, item) => sum + item.weight, 0) <= 0)) {
      toast({ title: "미리보기 오류를 해결한 뒤 저장하세요.", description: errors.join(" "), variant: "destructive" }); return;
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
      const orgLabel = orgMap[row.organizationId] ? hierarchy(orgMap[row.organizationId]) : row.organizationId;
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
        <h2 className="text-xl font-semibold">조직별 시나리오 Override</h2>
        <p className="text-sm text-muted-foreground">기본 시나리오를 복제하거나 수정하지 않고, 조직별 맞춤 용어·응대 지침·평가 비중을 덧씌워 설정합니다.</p>
      </header>
      <Card className="border-primary/20 bg-muted/30">
        <CardHeader className="py-3">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
              처음 사용하시나요? 조직 Override 사용 가이드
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
                <>접기<ChevronUp className="ml-1 h-4 w-4" aria-hidden="true" /></>
              ) : (
                <>펼치기<ChevronDown className="ml-1 h-4 w-4" aria-hidden="true" /></>
              )}
            </Button>
          </div>
        </CardHeader>
        {guideOpen && (
          <CardContent id="override-beginner-guide" className="space-y-4 pt-0 text-xs leading-relaxed text-muted-foreground">
            <div className="space-y-1">
              <p className="font-medium text-foreground">조직 Override란?</p>
              <p>
                기본 시나리오를 복제하거나 원본을 바꾸지 않고, 선택한 조직에만 적용되는 맞춤 설정 레이어를 얹는 기능입니다.
                필요한 항목만 입력하면 나머지 항목은 시나리오의 공통 기본값을 그대로 유지합니다.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">4단계 설정 순서</p>
              <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">1. 대상 선택</span>
                  <p className="mt-1">설정을 적용할 회사/조직과 시나리오를 고릅니다.</p>
                </li>
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">2. 항목 추가</span>
                  <p className="mt-1">원하는 항목을 입력하고 각 카드의 추가 버튼으로 초안에 반영합니다.</p>
                </li>
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">3. 미리보기 확인</span>
                  <p className="mt-1">최종 적용 내용과 정규화된 평가 비중(%)을 확인합니다.</p>
                </li>
                <li className="rounded-md border bg-background p-2.5">
                  <span className="font-medium text-foreground">4. 저장</span>
                  <p className="mt-1">저장하면 선택한 조직의 새로 시작하는 실행부터 반영됩니다.</p>
                </li>
              </ol>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">실제 설정 종합 예시 (B2B 납기 지연 응대 · 영업1팀)</p>
              <dl className="grid gap-2 rounded-md border bg-background p-3 sm:grid-cols-2">
                <div>
                  <dt className="font-medium text-foreground">용어 사용 지침</dt>
                  <dd>고객 → 고객사 담당자 / 제품 → 솔루션</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">정책 제약</dt>
                  <dd>확인되지 않은 출고일이나 보상 금액을 약속하지 않는다. 담당 팀에 확인한 뒤 회신 시점과 함께 안내한다.</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">금지 표현</dt>
                  <dd>“원래 규정이 그렇습니다”, “저희 쪽 잘못은 아닙니다”</dd>
                </div>
                <div>
                  <dt className="font-medium text-foreground">추가 상황 지침</dt>
                  <dd>상대방이 계약 해지를 언급하면 먼저 불편에 공감하고, 확인된 대안 일정과 다음 안내 시점을 제시한다.</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-medium text-foreground">평가 가중치</dt>
                  <dd>공감 4, 실행 계획 4 (입력하지 않은 항목은 기본 상대값 유지 · 합계 기준으로 최종 100% 자동 환산)</dd>
                </div>
              </dl>
            </div>
            <div className="space-y-1">
              <p className="font-medium text-foreground">핵심 주의사항</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>저장하거나 삭제한 설정은 <strong className="font-medium text-foreground">새로 시작하는 실행부터</strong> 적용되며, 이미 진행 중이거나 완료된 실행 기록은 변경되지 않습니다.</li>
                <li>용어·정책 제약·금지 표현·추가 상황 지침은 AI 응답 작성 시 참고하는 안내 지침입니다. 자동 치환·자동 감점·차단 기능이 아니며 기본 안전 규칙보다 우선할 수 없습니다.</li>
                <li>평가 가중치는 백분율(%)이 아니라 <strong className="font-medium text-foreground">0~10 상대값</strong>으로 입력하며, 전체 항목 합계를 기준으로 최종 비중(%)이 자동 계산됩니다.</li>
              </ul>
            </div>
          </CardContent>
        )}
      </Card>
      {!isAdmin && <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>운영자 읽기 전용입니다. 위임 조직의 기존 설정만 확인할 수 있으며 변경·저장·삭제할 수 없습니다.</AlertDescription></Alert>}
      {optionsQuery.isError && <Alert variant="destructive"><AlertDescription>조직 및 시나리오 목록을 불러오지 못했습니다. {readError(optionsQuery.error)} <Button variant="outline" size="sm" onClick={() => optionsQuery.refetch()}>다시 시도</Button></AlertDescription></Alert>}
      {optionsQuery.isLoading && <div className="space-y-3"><div className="h-10 animate-pulse rounded bg-muted" /><div className="h-24 animate-pulse rounded bg-muted" /></div>}
      {!optionsQuery.isLoading && !optionsQuery.isError && (
        <>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><BarChart3 className="h-4 w-4" />적용 현황</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="min-w-[200px] flex-1 text-xs text-muted-foreground">검색
                  <div className="relative mt-1">
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={filterSearch}
                      onChange={(e) => setFilterSearch(e.target.value)}
                      placeholder="조직명, 시나리오, 용어/제약 검색..."
                      className="pl-9 pr-8"
                      data-testid="override-filter-search"
                    />
                    {filterSearch && (
                      <button
                        type="button"
                        onClick={() => setFilterSearch("")}
                        aria-label="검색어 지우기"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </label>
                <label className="min-w-[180px] flex-1 text-xs text-muted-foreground">회사 / 조직
                  <Select value={filterOrg || "all"} onValueChange={value => setFilterOrg(value === "all" ? "" : value)}>
                    <SelectTrigger><SelectValue placeholder="전체 조직" /></SelectTrigger><SelectContent><SelectItem value="all">전체 조직</SelectItem>{orgs.map(item => <SelectItem key={item.id} value={item.id}>{hierarchy(item)}</SelectItem>)}</SelectContent>
                  </Select>
                </label>
                <label className="min-w-[180px] flex-1 text-xs text-muted-foreground">시나리오
                  <Select value={filterScenario || "all"} onValueChange={value => setFilterScenario(value === "all" ? "" : value)}>
                    <SelectTrigger><SelectValue placeholder="전체 시나리오" /></SelectTrigger><SelectContent><SelectItem value="all">전체 시나리오</SelectItem>{scenarios.map(item => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}</SelectContent>
                  </Select>
                </label>
                {(filterOrg || filterScenario || filterSearch) && <Button variant="ghost" size="sm" onClick={() => { setFilterOrg(""); setFilterScenario(""); setFilterSearch(""); }}>필터 초기화</Button>}
              </div>
              {!reportQuery.isLoading && !reportQuery.isError && (
                <p className="text-xs text-muted-foreground">
                  {filterOrg || filterScenario || filterSearch
                    ? `검색 결과 ${filteredReportRows.length} / ${reportRows.length}개`
                    : `전체 ${reportRows.length}개`}
                </p>
              )}
              {reportQuery.isLoading ? <div className="h-20 animate-pulse rounded bg-muted" /> :
                reportQuery.isError ? <Alert variant="destructive"><AlertDescription>현황을 불러오지 못했습니다. {readError(reportQuery.error)} <Button size="sm" variant="outline" onClick={() => reportQuery.refetch()}>다시 시도</Button></AlertDescription></Alert> :
                filteredReportRows.length === 0 ? <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {filterOrg || filterScenario || filterSearch ? (
                    "선택한 조건에 해당하는 설정이 없습니다."
                  ) : (
                    <>
                      <p className="font-medium text-foreground">아직 등록된 조직 Override가 없습니다.</p>
                      <p className="mt-1 text-xs">아래 ‘대상 선택’에서 회사/조직과 시나리오를 고른 뒤 원하는 항목을 추가해 첫 설정을 시작해 보세요.</p>
                    </>
                  )}
                </div> : <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>회사 / 조직</TableHead><TableHead>시나리오</TableHead><TableHead>설정 수</TableHead><TableHead>최종 수정</TableHead></TableRow></TableHeader><TableBody>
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
                        <TableCell>{orgMap[row.organizationId] ? hierarchy(orgMap[row.organizationId]) : row.organizationId}</TableCell>
                        <TableCell>{scenarioMap[row.scenarioId] ?? row.scenarioId}</TableCell>
                        <TableCell>{count === 0 ? <Badge variant="outline" className="text-amber-700">과거 빈 설정</Badge> : `${count}개`}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{row.updatedAt ? new Date(row.updatedAt).toLocaleString("ko-KR") : "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody></Table></div>}
            </CardContent>
          </Card>
          <div id="override-editor-section">
            <Card>
              <CardHeader className="space-y-1">
                <CardTitle className="text-base">대상 선택</CardTitle>
                <p className="text-xs text-muted-foreground">맞춤 설정을 적용할 회사/조직과 시나리오를 선택하세요. 저장된 설정이 있으면 자동으로 불러와 편집할 수 있고, 없으면 새 설정을 작성합니다.</p>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <label className="text-sm font-medium">회사 / 조직<Select value={orgId} onValueChange={chooseOrg} disabled={mutationsPending}><SelectTrigger><SelectValue placeholder="조직 선택" /></SelectTrigger><SelectContent>{orgs.map(item => <SelectItem key={item.id} value={item.id}>{hierarchy(item)}</SelectItem>)}</SelectContent></Select></label>
                <label className="text-sm font-medium">시나리오<Select value={scenarioId} onValueChange={chooseScenario} disabled={mutationsPending}><SelectTrigger><SelectValue placeholder="시나리오 선택" /></SelectTrigger><SelectContent>{eligibleScenarios.map(item => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}</SelectContent></Select></label>
              </CardContent>
            </Card>
          </div>
          {orgId && <ScenarioOverrideHistory key={`${orgId}:${scenarioId}`} organizationId={orgId} scenarioId={scenarioId} />}
          {validPair && <div className="space-y-4">
            {conflict && <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>
              <p>다른 관리자가 설정을 변경하거나 삭제했습니다. 내 초안과 추가 전 입력은 보존되어 있습니다. 최신 설정과 비교한 후 처리 방법을 선택하세요.</p>
              {latest !== undefined && <section className="my-3"><h4 className="font-medium">최신 저장 설정</h4><p className="text-xs">{latest ? `수정시각: ${new Date(latest.updatedAt).toLocaleString("ko-KR")}` : "현재 저장된 설정이 없습니다."}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(latest?.override ?? {}, null, 2)}</pre></section>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={refreshingConflict} onClick={() => void refreshConflict()}>{refreshingConflict ? "조회 중…" : "최신 설정 다시 조회"}</Button>
                <Button variant="outline" size="sm" disabled={latest === undefined || refreshingConflict} onClick={() => resolveConflict(true)}>최신 설정 확인 · 내 초안 유지</Button>
                <Button variant="outline" size="sm" disabled={latest === undefined || refreshingConflict} onClick={() => resolveConflict(false)}>초안 버리고 최신 설정 사용</Button>
              </div>
            </AlertDescription></Alert>}
            {detailQuery.isLoading && <Card><CardContent className="space-y-3 p-6"><div className="h-5 w-1/3 animate-pulse rounded bg-muted" /><div className="h-20 animate-pulse rounded bg-muted" /></CardContent></Card>}
            {detailQuery.isError && <Alert variant="destructive"><AlertDescription>설정 조회에 실패했습니다. 빈 설정으로 처리하지 않았습니다. {readError(detailQuery.error)} <Button size="sm" variant="outline" onClick={() => detailQuery.refetch()}><RefreshCw className="mr-2 h-4 w-4" />다시 시도</Button></AlertDescription></Alert>}
            {!detailQuery.isLoading && !detailQuery.isError && <>
              {org && (!org.isActive || !companyActive) && <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>조직 또는 소속 회사가 비활성 상태입니다. 기존 설정은 조회할 수 있지만 신규 적용·저장은 차단됩니다.</AlertDescription></Alert>}
              {record && empty(record.override) && <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>과거의 빈 설정입니다. 항목을 추가하거나 명시적으로 삭제하세요.</AlertDescription></Alert>}
              <Card>
              <CardHeader className="space-y-1">
                  <CardTitle className="text-sm">예시 템플릿으로 시작하기</CardTitle>
                  <p className="text-xs text-muted-foreground">업무 상황에 맞는 예시를 골라 전체 내용을 먼저 확인하세요. 적용을 확정하면 현재 초안과 추가 전 입력을 대체합니다. 평가 가중치는 시나리오별 루브릭을 확인한 뒤 따로 설정하세요.</p>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                      <SelectTrigger aria-label="업무 상황 템플릿" className="min-w-64 flex-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {exampleTemplates.map(template => <SelectItem key={template.id} value={template.id}>{template.title}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`${selectedTemplate.title} 내용 미리보기`}
                      disabled={!isAdmin || !validPair || key !== initializedKey || detailQuery.isLoading || detailQuery.isError || mutationsPending || conflict}
                      onClick={() => applyExampleTemplate(selectedTemplate)}
                    >
                      내용 미리보기
                    </Button>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-sm font-medium">{selectedTemplate.title}</p>
                    <p className="text-xs text-muted-foreground">{selectedTemplate.description}</p>
                  </div>
                </CardContent>
              </Card>
              <Card><CardHeader><CardTitle className="text-sm">용어 사용 지침</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">조직에서 쓰는 공식 명칭이나 호칭을 AI가 응답할 때 우선 사용하도록 안내합니다. 원본 시나리오나 학습자가 말한 내용을 강제로 바꾸지는 않습니다.</p>
                <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">예시: 원래 용어 “고객” → 권장 용어 “고객사 담당자” / “제품” → “솔루션”</p>
                <div className="flex flex-wrap gap-2">{Object.entries(draft.terminology ?? {}).map(([from, to]) => <Badge key={from} variant="secondary" className="gap-2 py-1">{from}<span aria-hidden="true">→</span>{to}<button type="button" aria-label={`${from} 지침 삭제`} disabled={!isAdmin || mutationsPending} onClick={() => setDraft(prev => { const next = { ...(prev.terminology ?? {}) }; delete next[from]; return { ...prev, terminology: next }; })}><X className="h-3 w-3" /></button></Badge>)}</div>
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><Input aria-label="원래 용어" placeholder="원래 용어 (예: 고객, 제품)" value={termKey} onChange={event => setTermKey(event.target.value)} disabled={!isAdmin || mutationsPending} /><Input aria-label="조직 용어 지침" placeholder="조직 권장 용어 (예: 고객사 담당자, 솔루션)" value={termValue} onChange={event => setTermValue(event.target.value)} disabled={!isAdmin || mutationsPending} /><Button type="button" variant="outline" onClick={addTerm} disabled={!isAdmin || mutationsPending}><Plus className="mr-1 h-4 w-4" />추가 / 교체</Button></div>
              </CardContent></Card>
              {arrayFields.map(field => <Card key={field.key}><CardHeader><CardTitle className="text-sm">{field.label}</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">{field.note}</p>
                <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{field.example}</p>
                <ul className="space-y-2">{(draft[field.key] ?? []).map((value, index) => <li key={`${value}-${index}`} className="flex items-start gap-2 rounded bg-muted/40 px-3 py-2 text-sm"><span className="flex-1">{value}</span><button type="button" aria-label={`${field.label} 항목 삭제`} disabled={!isAdmin || mutationsPending} onClick={() => setDraft(prev => ({ ...prev, [field.key]: (prev[field.key] ?? []).filter((_, i) => i !== index) }))}><X className="h-4 w-4" /></button></li>)}</ul>
                <div className="flex gap-2"><Input placeholder={field.placeholder} value={listInputs[field.key] ?? ""} onChange={event => setListInputs(prev => ({ ...prev, [field.key]: event.target.value }))} disabled={!isAdmin || mutationsPending} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addList(field.key); } }} /><Button type="button" variant="outline" onClick={() => addList(field.key)} disabled={!isAdmin || mutationsPending}><Plus className="mr-1 h-4 w-4" />추가</Button></div>
              </CardContent></Card>)}
              <Card><CardHeader><CardTitle className="text-sm">평가 가중치</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-sm font-medium">선택 시나리오 루브릭: {rubricQuery.data?.name ?? "불러오는 중…"}{rubricQuery.data?.version != null ? ` · v${rubricQuery.data.version}` : ""}</p>
                {rubricQuery.isError && <Alert variant="destructive"><AlertDescription>평가 루브릭을 불러오지 못했습니다. {readError(rubricQuery.error)} <Button size="sm" variant="outline" onClick={() => rubricQuery.refetch()}>다시 시도</Button></AlertDescription></Alert>}
                <p className="text-xs text-muted-foreground">조직에서 중요하게 평가하고 싶은 항목의 비중을 조절합니다. 백분율(%)이 아니라 0~10 사이의 상대값으로 입력하며, 입력하지 않은 항목은 기본 상대값을 유지합니다. 모든 항목의 합계가 0이거나 이 시나리오의 실제 평가 항목에 없는 항목은 저장할 수 없습니다.</p>
                <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  계산 예시: 평가 항목 3개의 상대값이 명확성 2, 공감 4, 실행 계획 4라면 합계는 10이며, 최종 비중은 명확성 20%(2÷10), 공감 40%(4÷10), 실행 계획 40%(4÷10)로 자동 환산됩니다. 특정 항목을 0으로 두면 해당 항목 비중은 0%가 됩니다.
                </p>
                <div className="flex flex-wrap gap-2">{Object.entries(draft.evaluationWeights ?? {}).map(([keyName, value]) => <Badge key={keyName} variant="outline" className="gap-2">{labels[keyName] ?? keyName}: {value}<button type="button" aria-label={`${labels[keyName] ?? keyName} 가중치 삭제`} disabled={!isAdmin || mutationsPending} onClick={() => setDraft(prev => { const next = { ...(prev.evaluationWeights ?? {}) }; delete next[keyName]; return { ...prev, evaluationWeights: next }; })}><X className="h-3 w-3" /></button></Badge>)}</div>
                <div className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                  <Select value={weightKey} onValueChange={setWeightKey} disabled={!isAdmin || mutationsPending || !rubricQuery.data?.dimensions.length}><SelectTrigger aria-label="시나리오 루브릭 평가 항목"><SelectValue placeholder="시나리오 루브릭 항목 선택" /></SelectTrigger><SelectContent>{(rubricQuery.data?.dimensions ?? []).map(item => <SelectItem key={item.key} value={item.key}>{item.name || item.key}</SelectItem>)}</SelectContent></Select>
                  <Input type="number" min="0" max="10" step="0.1" value={weightValue} onChange={event => setWeightValue(event.target.value)} placeholder="예: 4 (0~10)" disabled={!isAdmin || mutationsPending} />
                  <Button type="button" variant="outline" onClick={addWeight} disabled={!isAdmin || mutationsPending}><Plus className="mr-1 h-4 w-4" />추가 / 교체</Button>
                </div>
                {previewMutation.isPending ? <div className="h-10 animate-pulse rounded bg-muted" /> : previewMutation.isError && !preview ? <Alert variant="destructive"><AlertDescription>적용 미리보기를 불러오지 못했습니다. {readError(previewMutation.error)} <Button size="sm" variant="outline" onClick={() => previewMutation.mutate({ pairKey: key, orgId, scenarioId, draft })}>다시 시도</Button></AlertDescription></Alert> : preview ? <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>평가 항목</TableHead><TableHead>기본 상대값</TableHead><TableHead>최종 상대값</TableHead><TableHead>최종 비중</TableHead></TableRow></TableHeader><TableBody>{preview.dimensions.map(item => <TableRow key={item.key}><TableCell>{item.name || labels[item.key] || item.key}</TableCell><TableCell>{item.baseWeight}</TableCell><TableCell>{item.weight}</TableCell><TableCell>{Number.isFinite(item.normalizedPercent) ? `${item.normalizedPercent.toFixed(1)}%` : "적용 불가"}</TableCell></TableRow>)}</TableBody></Table><p className="mt-2 text-xs text-muted-foreground">기본 상대 가중치 합계 {baseSum.toFixed(2)} · 최종 비중은 전체 상대값을 기준으로 정규화됩니다.</p></div> : <p className="text-sm text-muted-foreground">현재 초안의 평가 미리보기를 준비 중입니다.</p>}
              </CardContent></Card>
              {previewMutation.isError && <Alert variant="destructive"><AlertDescription>최종 적용 내용을 확인할 수 없어 저장할 수 없습니다.</AlertDescription></Alert>}
              {preview?.errors?.length ? <Alert variant="destructive"><AlertDescription>{preview.errors.join(" ")}</AlertDescription></Alert> : null}
              {preview && <Card><CardHeader><CardTitle className="text-sm">최종 적용 내용 미리보기</CardTitle></CardHeader><CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">저장하기 전에 실제로 적용될 설정을 비교해 보세요. 입력하지 않은 항목은 공통 기본값이 유지되며, 저장·삭제 내용은 새로 시작하는 실행부터 반영됩니다. 기존 실행에는 영향이 없고, 지침은 AI 응답 참고용으로 실제 모델의 완전한 준수를 보장하지 않습니다.</p>
                <div className="grid gap-3 lg:grid-cols-3">{([
                  { title: "공통 기본값", subtitle: "시나리오에 기본으로 설정된 값", data: preview.base },
                  { title: "조직 설정", subtitle: "이 조직에 추가로 입력한 초안", data: preview.override },
                  { title: "최종 적용", subtitle: "기본값과 조직 설정이 합쳐진 실제 적용 결과", data: preview.effective },
                ] as const).map(panel => <section key={panel.title} className="min-w-0 rounded-md border p-3"><h4 className="font-medium">{panel.title}</h4><p className="mb-2 text-[11px] text-muted-foreground">{panel.subtitle}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(panel.data, null, 2)}</pre></section>)}</div>
                {!preview.organizationActive && <p className="text-sm text-destructive">비활성 조직에는 신규 적용할 수 없습니다.</p>}
              </CardContent></Card>}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                {record && <Button type="button" variant="destructive" disabled={!isAdmin || conflict || mutationsPending || detailQuery.isLoading || detailQuery.isError || key !== initializedKey} onClick={() => { if (window.confirm("이 조직 Override를 삭제할까요? 새 실행은 기본 설정을 사용하며 기존 실행은 변경되지 않습니다.")) deleteMutation.mutate(); }}><Trash2 className="mr-2 h-4 w-4" />{deleteMutation.isPending ? "삭제 중…" : "Override 삭제"}</Button>}
                <Button type="button" onClick={save} disabled={!isAdmin || conflict || mutationsPending || detailQuery.isLoading || detailQuery.isError || key !== initializedKey || !org?.isActive || !companyActive || !preview || previewMutation.isPending || previewMutation.isError || !!preview.errors.length || preview.organizationActive === false || !dirty || inputDirty || empty(draft)}><Save className="mr-2 h-4 w-4" />{saveMutation.isPending ? "저장 중…" : record ? "변경 사항 저장" : "새 Override 저장"}</Button>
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
              <AlertDialogTitle>현재 초안과 템플릿 차이를 확인하세요</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingExampleTemplate.title}을 적용하면 현재 초안을 템플릿 값으로 교체합니다. 취소하면 초안과 추가 전 입력을 그대로 유지합니다.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="space-y-2 rounded-md border p-3" aria-label="현재 초안">
                  <h3 className="font-medium">현재 초안</h3>
                  {([
                    { title: "용어 사용 지침", values: Object.entries(draft.terminology ?? {}).map(([term, guidance]) => `${term} → ${guidance}`) },
                    ...arrayFields.map(field => ({ title: field.label, values: [...(draft[field.key] ?? [])] })),
                    { title: "평가 가중치", values: Object.entries(draft.evaluationWeights ?? {}).map(([keyName, value]) => `${labels[keyName] ?? keyName}: ${value}`) },
                  ]).map(section => (
                    <div key={section.title}>
                      <h4 className="text-xs font-medium text-muted-foreground">{section.title}</h4>
                      {section.values.length ? <ul className="list-disc break-words pl-5 text-xs">{section.values.map((value, index) => <li key={`${section.title}-${index}`}>{value}</li>)}</ul> : <p className="text-xs text-muted-foreground">설정 없음</p>}
                    </div>
                  ))}
                </section>
                <section className="space-y-2 rounded-md border p-3" aria-label="선택한 템플릿">
                  <h3 className="font-medium">선택한 템플릿</h3>
                  {([
                    { title: "용어 사용 지침", values: Object.entries(pendingExampleTemplate.data.terminology ?? {}).map(([term, guidance]) => `${term} → ${guidance}`) },
                    ...arrayFields.map(field => ({ title: field.label, values: [...(pendingExampleTemplate.data[field.key] ?? [])] })),
                    { title: "평가 가중치", values: Object.entries(pendingExampleTemplate.data.evaluationWeights ?? {}).map(([keyName, value]) => `${labels[keyName] ?? keyName}: ${value}`) },
                  ]).map(section => (
                    <div key={section.title}>
                      <h4 className="text-xs font-medium text-muted-foreground">{section.title}</h4>
                      {section.values.length ? <ul className="list-disc break-words pl-5 text-xs">{section.values.map((value, index) => <li key={`${section.title}-${index}`}>{value}</li>)}</ul> : <p className="text-xs text-muted-foreground">설정 없음</p>}
                    </div>
                  ))}
                </section>
              </div>
              <section className="space-y-2">
                <h3 className="font-medium">적용 시 달라지는 항목</h3>
                {pendingExampleChanges.length ? <ul className="space-y-2">
                  {pendingExampleChanges.map(change => (
                    <li key={change.id} className="flex flex-col gap-1 rounded-md border p-2">
                      <div className="flex items-center gap-2"><Badge variant={change.status === "제거" ? "destructive" : "secondary"}>{change.status}</Badge><span className="text-xs font-medium">{change.label}</span></div>
                      {change.before !== undefined && <p className="break-words text-xs"><span className="text-muted-foreground">현재: </span>{change.before}</p>}
                      {change.after !== undefined && <p className="break-words text-xs"><span className="text-muted-foreground">템플릿: </span>{change.after}</p>}
                    </li>
                  ))}
                </ul> : <p className="text-xs text-muted-foreground">현재 초안과 템플릿의 값이 같습니다.</p>}
              </section>
              {!!stagedExampleInputs.length && <section className="space-y-1 rounded-md border border-destructive/50 p-3">
                <h3 className="font-medium">적용 시 함께 제거되는 추가 전 입력</h3>
                <ul className="list-disc break-words pl-5 text-xs">{stagedExampleInputs.map((value, index) => <li key={`${index}-${value}`}>{value}</li>)}</ul>
              </section>}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>취소</AlertDialogCancel>
              <AlertDialogAction
                disabled={!isAdmin}
                onClick={event => {
                  event.preventDefault();
                  if (!isAdmin || !pendingExampleTemplate) return;
                  replaceDraftWithExample(pendingExampleTemplate);
                }}
              >
                템플릿 적용
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}
