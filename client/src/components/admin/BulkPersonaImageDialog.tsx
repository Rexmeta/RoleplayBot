import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient } from '@/lib/queryClient';
import {
  BUILTIN_PERSONA_IMAGE_TEMPLATES,
  BULK_IMAGE_TEMPLATE_KEYS,
  type BulkImageTemplateKey,
  type BulkPersonaTarget,
  type BulkPersonaTemplatePlan,
  type PersonaBulkGenderOption,
} from '@shared/personaImageTemplates';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Images,
  Loader2,
  RefreshCw,
  RotateCcw,
  StopCircle,
  XCircle,
} from 'lucide-react';

type BulkPlanResponse = BulkPersonaTemplatePlan & { imageModel: string };

interface BulkJobItem {
  key: string;
  personaId: string;
  mbti: string;
  gender: 'male' | 'female';
  status: 'pending' | 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled';
  totalImages: number;
  completedImages: number;
  failedImages: number;
  diversityPresetLabelKo?: string;
  currentStep?: string;
  failedEmotions: Array<{ emotion: string; error: string }>;
  error?: string;
}

interface BulkJobSnapshot {
  id: string;
  templateKey: BulkImageTemplateKey;
  genderOption: PersonaBulkGenderOption;
  regenerateAll: boolean;
  imageModel: string;
  estimatedCostPerImageUsd: number;
  totalEstimatedCostUsd: number;
  status: 'running' | 'completed' | 'completed_with_errors' | 'cancelled';
  createdAt: string;
  startedAt: string;
  finishedAt?: string;
  totalItems: number;
  completedItems: number;
  succeededItems: number;
  failedItems: number;
  totalImages: number;
  generatedImages: number;
  failedImages: number;
  cancelRequested: boolean;
  items: BulkJobItem[];
}

interface PendingConfirmBatch {
  mode: 'initial' | 'retry';
  templateKey: BulkImageTemplateKey;
  gender: PersonaBulkGenderOption;
  regenerateAll: boolean;
  targets?: BulkPersonaTarget[];
  plan: BulkPlanResponse;
}

interface BulkPersonaImageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const BULK_TEMPLATES = BUILTIN_PERSONA_IMAGE_TEMPLATES.filter((t) =>
  (BULK_IMAGE_TEMPLATE_KEYS as readonly string[]).includes(t.key),
);

const GENDER_OPTION_LABELS: Record<PersonaBulkGenderOption, string> = {
  both: '남성 + 여성 모두',
  male: '남성만',
  female: '여성만',
};

function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

function getTemplateLabel(key: BulkImageTemplateKey): string {
  return BULK_TEMPLATES.find((t) => t.key === key)?.labelKo || key.toUpperCase();
}

function getItemStatusBadge(status: BulkJobItem['status']) {
  switch (status) {
    case 'succeeded':
      return (
        <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-700 gap-1">
          <CheckCircle2 className="h-3 w-3" />
          완료
        </Badge>
      );
    case 'running':
      return (
        <Badge variant="outline" className="border-blue-300 bg-blue-50 text-blue-700 gap-1">
          <Loader2 className="h-3 w-3 animate-spin" />
          생성 중
        </Badge>
      );
    case 'partial':
      return (
        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 gap-1">
          <AlertTriangle className="h-3 w-3" />
          부분 실패
        </Badge>
      );
    case 'failed':
      return (
        <Badge variant="outline" className="border-red-300 bg-red-50 text-red-700 gap-1">
          <XCircle className="h-3 w-3" />
          실패
        </Badge>
      );
    case 'cancelled':
      return (
        <Badge variant="outline" className="border-slate-300 bg-slate-100 text-slate-600 gap-1">
          <StopCircle className="h-3 w-3" />
          중단됨
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-500 gap-1">
          <Clock className="h-3 w-3" />
          대기
        </Badge>
      );
  }
}

export function BulkPersonaImageDialog({ open, onOpenChange }: BulkPersonaImageDialogProps) {
  const { toast } = useToast();
  const [templateKey, setTemplateKey] = useState<BulkImageTemplateKey>('en');
  const [genderOption, setGenderOption] = useState<PersonaBulkGenderOption>('both');
  const [regenerateAll, setRegenerateAll] = useState(true);
  const [plan, setPlan] = useState<BulkPlanResponse | null>(null);
  const [isLoadingPlan, setIsLoadingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const [activeJob, setActiveJob] = useState<BulkJobSnapshot | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isPreparingRetry, setIsPreparingRetry] = useState(false);
  const [confirmBatch, setConfirmBatch] = useState<PendingConfirmBatch | null>(null);

  const prevJobStatusRef = useRef<string | null>(null);

  const fetchPlan = async (
    nextTemplate: BulkImageTemplateKey = templateKey,
    nextGender: PersonaBulkGenderOption = genderOption,
    targets?: BulkPersonaTarget[],
  ): Promise<BulkPlanResponse | null> => {
    setIsLoadingPlan(true);
    setPlanError(null);
    try {
      const res = await apiRequest('POST', '/api/image/bulk-persona-templates/plan', {
        templateKey: nextTemplate,
        gender: nextGender,
        regenerateAll: nextTemplate === 'en' && regenerateAll,
        ...(targets && targets.length > 0 ? { targets } : {}),
      });
      const data = await res.json();
      if (!data?.success || !data.plan) {
        throw new Error(data?.error || '일괄 생성 계획을 불러오지 못했습니다.');
      }
      if (!targets) {
        setPlan(data.plan);
      }
      return data.plan as BulkPlanResponse;
    } catch (err: any) {
      const message = err?.message || '일괄 생성 계획을 불러오지 못했습니다.';
      if (!targets) {
        setPlanError(message);
      } else {
        toast({ title: '재시도 계획 조회 실패', description: message, variant: 'destructive' });
      }
      return null;
    } finally {
      setIsLoadingPlan(false);
    }
  };

  // On open, check if there is a currently running job and also load the plan
  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    (async () => {
      try {
        const res = await apiRequest('GET', '/api/image/bulk-persona-templates/active');
        const data = await res.json();
        if (!cancelled && data?.job && data.job.status === 'running') {
          setActiveJob(data.job);
          setTemplateKey(data.job.templateKey);
          setGenderOption(data.job.genderOption);
          setRegenerateAll(data.job.regenerateAll);
        }
      } catch {
        // Ignore active job lookup errors; user can still configure a new run
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  // Reload plan whenever dialog is open in config mode and selection changes
  useEffect(() => {
    if (!open || activeJob) return;
    fetchPlan(templateKey, genderOption);
  }, [open, templateKey, genderOption, regenerateAll, activeJob]);

  // Poll running job progress
  useEffect(() => {
    if (!open || !activeJob || activeJob.status !== 'running') return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await apiRequest('GET', `/api/image/bulk-persona-templates/${activeJob.id}`);
        const data = await res.json();
        if (!cancelled && data?.job) {
          setActiveJob(data.job);
        }
      } catch {
        // Transient network error; retry on next interval
      }
    };

    const timer = window.setInterval(poll, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, activeJob?.id, activeJob?.status]);

  // Refresh persona list in PersonaManager when a running job finishes
  useEffect(() => {
    const prev = prevJobStatusRef.current;
    const curr = activeJob?.status ?? null;
    prevJobStatusRef.current = curr;

    if (prev === 'running' && curr && curr !== 'running') {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/personas'] });
      if (curr === 'completed') {
        toast({
          title: '일괄 이미지 생성 완료',
          description: `${activeJob?.generatedImages ?? 0}장의 페르소나 템플릿 이미지가 생성되어 저장되었습니다.`,
        });
      } else if (curr === 'completed_with_errors') {
        toast({
          title: '일부 항목 생성 실패',
          description: `성공 ${activeJob?.succeededItems ?? 0}건 / 실패·부분실패 ${activeJob?.failedItems ?? 0}건 — 실패 항목만 재시도할 수 있습니다.`,
          variant: 'destructive',
        });
      } else if (curr === 'cancelled') {
        toast({
          title: '일괄 생성 중단됨',
          description: `중단 전까지 생성된 ${activeJob?.generatedImages ?? 0}장은 저장되었습니다.`,
        });
      }
    }
  }, [activeJob?.status]);

  const retryableItems = useMemo(() => {
    if (!activeJob) return [];
    return activeJob.items.filter(
      (item) => item.status === 'failed' || item.status === 'partial' || item.status === 'cancelled',
    );
  }, [activeJob]);

  const handleOpenInitialConfirm = () => {
    if (!plan || plan.totalImagesToGenerate === 0) return;
    setConfirmBatch({
      mode: 'initial',
      templateKey,
      gender: genderOption,
      regenerateAll: regenerateAll && templateKey === 'en',
      plan,
    });
  };

  const handleOpenRetryConfirm = async () => {
    if (!activeJob || retryableItems.length === 0) return;
    setIsPreparingRetry(true);
    try {
      const targets: BulkPersonaTarget[] = retryableItems.map((item) => ({
        personaId: item.personaId,
        gender: item.gender,
      }));
      const retryPlan = await fetchPlan(activeJob.templateKey, 'both', targets);
      if (!retryPlan) return;
      if (retryPlan.totalImagesToGenerate === 0) {
        toast({
          title: '재시도할 미생성 이미지가 없습니다',
          description: '선택된 항목의 이미지가 모두 이미 생성되었습니다.',
        });
        queryClient.invalidateQueries({ queryKey: ['/api/admin/personas'] });
        return;
      }
      setConfirmBatch({
        mode: 'retry',
        templateKey: activeJob.templateKey,
        gender: 'both',
        regenerateAll: activeJob.regenerateAll,
        targets,
        plan: retryPlan,
      });
    } finally {
      setIsPreparingRetry(false);
    }
  };

  const handleConfirmedStart = async () => {
    if (!confirmBatch) return;
    const batch = confirmBatch;
    setConfirmBatch(null);
    setIsStarting(true);

    try {
      const res = await apiRequest('POST', '/api/image/bulk-persona-templates/start', {
        templateKey: batch.templateKey,
        gender: batch.gender,
        regenerateAll: batch.regenerateAll,
        confirmed: true,
        ...(batch.targets && batch.targets.length > 0 ? { targets: batch.targets } : {}),
      });
      const data = await res.json();

      if (data?.nothingToGenerate) {
        toast({
          title: '생성할 이미지가 없습니다',
          description: '모든 대상 페르소나의 템플릿 이미지가 이미 완료되었습니다.',
        });
        fetchPlan(batch.templateKey, batch.gender);
        return;
      }

      if (data?.job) {
        setActiveJob(data.job);
        toast({
          title: batch.mode === 'retry' ? '실패 항목 재시도 시작' : '일괄 생성 시작',
          description: `${data.job.totalItems}개 대상(총 ${data.job.totalImages}장) 이미지 생성을 시작합니다.`,
        });
      }
    } catch (err: any) {
      toast({
        title: '일괄 생성 시작 실패',
        description: err?.message || '작업을 시작할 수 없습니다.',
        variant: 'destructive',
      });
    } finally {
      setIsStarting(false);
    }
  };

  const handleCancelJob = async () => {
    if (!activeJob || activeJob.status !== 'running') return;
    setIsCancelling(true);
    try {
      const res = await apiRequest('POST', `/api/image/bulk-persona-templates/${activeJob.id}/cancel`);
      const data = await res.json();
      if (data?.job) {
        setActiveJob(data.job);
      }
      toast({
        title: '중단 요청됨',
        description: '현재 생성 중인 이미지가 마무리된 뒤 작업을 안전하게 중단합니다.',
      });
    } catch (err: any) {
      toast({
        title: '중단 요청 실패',
        description: err?.message || '작업을 중단하지 못했습니다.',
        variant: 'destructive',
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const progressPercent = activeJob && activeJob.totalImages > 0
    ? Math.min(100, Math.round(((activeJob.generatedImages + activeJob.failedImages) / activeJob.totalImages) * 100))
    : 0;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
          data-testid="bulk-persona-image-dialog"
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Images className="h-5 w-5 text-blue-600" />
              페르소나 템플릿 이미지 일괄 생성
            </DialogTitle>
            <DialogDescription>
              영어(미국) 전체 재생성을 선택하면 한국어 세트와 분리된 새 이미지를 만들고, 성공한 페르소나만 영어 참조를 교체합니다.
            </DialogDescription>
          </DialogHeader>

          {!activeJob ? (
            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
              {/* 설정 선택 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700" htmlFor="bulk-template-select">
                    대상 언어·지역 템플릿
                  </label>
                  <Select
                    value={templateKey}
                    onValueChange={(v) => {
                      setTemplateKey(v as BulkImageTemplateKey);
                      if (v !== 'en') setRegenerateAll(false);
                    }}
                  >
                    <SelectTrigger id="bulk-template-select" data-testid="select-bulk-template" className="bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BULK_TEMPLATES.map((tpl) => (
                        <SelectItem key={tpl.key} value={tpl.key}>
                          {tpl.labelKo} ({tpl.key})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700" htmlFor="bulk-gender-select">
                    생성 성별 범위
                  </label>
                  <Select
                    value={genderOption}
                    onValueChange={(v) => setGenderOption(v as PersonaBulkGenderOption)}
                  >
                    <SelectTrigger id="bulk-gender-select" data-testid="select-bulk-gender" className="bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="both">{GENDER_OPTION_LABELS.both}</SelectItem>
                      <SelectItem value="male">{GENDER_OPTION_LABELS.male}</SelectItem>
                      <SelectItem value="female">{GENDER_OPTION_LABELS.female}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {templateKey === 'en' && (
                <label className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={regenerateAll}
                    onChange={(event) => setRegenerateAll(event.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-600"
                    data-testid="checkbox-regenerate-all-english"
                  />
                  <span>
                    <span className="block font-semibold text-blue-900">영어(미국) 이미지 전체 새로 생성</span>
                    <span className="mt-0.5 block text-xs text-slate-600">
                      남성·여성 각각 중립 포함 10종 이미지를 새 경로에 생성합니다. 한국어 이미지는 변경하지 않으며, 성별별 10장 세트가 완성된 경우에만 해당 영어 참조를 교체합니다.
                    </span>
                  </span>
                </label>
              )}

              {/* 계획 및 예상 비용 요약 */}
              {isLoadingPlan ? (
                <div className="flex items-center justify-center py-10 text-sm text-slate-500 gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  미생성 페르소나 및 예상 비용을 계산하고 있습니다...
                </div>
              ) : planError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 flex items-center justify-between gap-3">
                  <span>{planError}</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => fetchPlan()}>
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                    다시 조회
                  </Button>
                </div>
              ) : plan ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" data-testid="bulk-plan-summary">
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="text-[11px] text-slate-500">{plan.regenerateAll ? '재생성 대상 성별' : '이미 완료됨'}</div>
                      <div className="text-lg font-bold text-emerald-700 mt-0.5">
                        {plan.regenerateAll ? plan.totalPersonaGenderPairs : plan.alreadyCompleteCount}
                        <span className="text-xs font-normal text-slate-400">
                          {' '}/ {plan.totalPersonaGenderPairs}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="text-[11px] text-slate-500">{plan.regenerateAll ? '새로 교체할 페어' : '미생성·미완료 대상'}</div>
                      <div className="text-lg font-bold text-slate-900 mt-0.5">
                        {plan.pendingItems.length}건
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="text-[11px] text-slate-500">생성 예정 이미지</div>
                      <div className="text-lg font-bold text-blue-700 mt-0.5">
                        {plan.totalImagesToGenerate}장
                      </div>
                    </div>
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3">
                      <div className="text-[11px] text-amber-800">예상 비용 (추정)</div>
                      <div className="text-lg font-bold text-amber-900 mt-0.5" data-testid="bulk-estimated-cost">
                        약 {formatUsd(plan.totalEstimatedCostUsd)}
                      </div>
                      <div className="text-[10px] text-amber-700 mt-0.5 truncate" title={plan.imageModel}>
                        {plan.imageModel} · 장당 ~{formatUsd(plan.estimatedCostPerImageUsd)}
                      </div>
                    </div>
                  </div>

                  {plan.pendingItems.length === 0 ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-center">
                      <CheckCircle2 className="h-7 w-7 text-emerald-600 mx-auto mb-2" />
                      <p className="text-sm font-medium text-emerald-900">
                          {plan.regenerateAll
                            ? '재생성할 페르소나가 없습니다.'
                            : '선택한 조건의 모든 페르소나 이미지가 이미 생성되어 있습니다.'}
                      </p>
                      <p className="text-xs text-emerald-700 mt-1">
                        다른 언어·지역 템플릿이나 성별 범위를 선택해 확인해보세요.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">
                          생성 대상 목록 ({plan.pendingItems.length}건 · {plan.regenerateAll ? '영어 세트 전체 재생성' : '미생성 슬롯만 생성'})
                        </span>
                        <span className="text-slate-500">
                          {plan.regenerateAll ? '성별별 새 세트가 완성되면 해당 영어 참조만 교체합니다' : '완료된 페르소나는 자동으로 건너뜁니다'}
                        </span>
                      </div>
                      <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
                        {plan.pendingItems.map((item) => (
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-bold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">
                                {item.mbti}
                              </span>
                              <span className="font-medium text-slate-800 truncate">{item.personaId}</span>
                              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                {item.gender === 'male' ? '남성' : '여성'}
                              </Badge>
                              {item.diversityPresetLabelKo && (
                                <span className="text-[11px] text-slate-500 truncate">
                                  · {item.diversityPresetLabelKo}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-slate-500">
                                {plan.regenerateAll ? `기존 ${item.existingCount}/10 보존` : `기존 ${item.existingCount}/10`}
                              </span>
                              <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700 text-[10px]">
                                +{item.missingImageCount}장
                              </Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          ) : (
            /* 진행 상태 및 실패 항목 상세 뷰 */
            <div className="flex-1 overflow-y-auto space-y-4 pr-1" data-testid="bulk-job-progress-view">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {getTemplateLabel(activeJob.templateKey)}
                    </span>
                    <Badge variant="secondary" className="text-xs">
                      {GENDER_OPTION_LABELS[activeJob.genderOption]}
                    </Badge>
                    {activeJob.status === 'running' ? (
                      <Badge className="bg-blue-600 text-white gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        {activeJob.cancelRequested ? '중단 대기 중' : '생성 진행 중'}
                      </Badge>
                    ) : activeJob.status === 'completed' ? (
                      <Badge className="bg-emerald-600 text-white">전체 완료</Badge>
                    ) : activeJob.status === 'cancelled' ? (
                      <Badge variant="secondary">중단됨</Badge>
                    ) : (
                      <Badge className="bg-amber-600 text-white">일부 실패</Badge>
                    )}
                  </div>
                  <div className="text-xs text-slate-600">
                    이미지 {activeJob.generatedImages + activeJob.failedImages} / {activeJob.totalImages}장 ({progressPercent}%)
                  </div>
                </div>

                <Progress value={progressPercent} className="h-2.5" />

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded bg-white border border-slate-200 px-3 py-2">
                    <span className="text-slate-500">처리 완료 대상</span>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {activeJob.completedItems} / {activeJob.totalItems}건
                    </div>
                  </div>
                  <div className="rounded bg-white border border-emerald-200 px-3 py-2">
                    <span className="text-emerald-700">생성 성공</span>
                    <div className="font-bold text-emerald-700 mt-0.5">
                      {activeJob.succeededItems}건 ({activeJob.generatedImages}장)
                    </div>
                  </div>
                  <div className="rounded bg-white border border-red-200 px-3 py-2">
                    <span className="text-red-700">실패 · 부분실패</span>
                    <div className="font-bold text-red-700 mt-0.5">
                      {activeJob.failedItems}건 ({activeJob.failedImages}장)
                    </div>
                  </div>
                </div>
              </div>

              {/* 개별 항목 진행 및 실패 내역 */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-800">항목별 상태</div>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
                  {activeJob.items.map((item) => (
                    <div key={item.key} className="px-3 py-2.5 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">
                            {item.mbti}
                          </span>
                          <span className="font-medium text-slate-800 truncate">{item.personaId}</span>
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                            {item.gender === 'male' ? '남성' : '여성'}
                          </Badge>
                          {item.currentStep && (
                            <span className="text-blue-600 truncate">· {item.currentStep}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-slate-500">
                            {item.completedImages}/{item.totalImages}장
                          </span>
                          {getItemStatusBadge(item.status)}
                        </div>
                      </div>

                      {item.failedEmotions.length > 0 && (
                        <div className="rounded bg-red-50 border border-red-100 px-2.5 py-1.5 text-[11px] text-red-700 space-y-0.5">
                          {item.failedEmotions.map((fe, idx) => (
                            <div key={`${item.key}-${fe.emotion}-${idx}`}>
                              <span className="font-semibold">{fe.emotion}:</span> {fe.error}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2 border-t border-slate-100 pt-3">
            {!activeJob ? (
              <>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  닫기
                </Button>
                <Button
                  type="button"
                  disabled={!plan || plan.totalImagesToGenerate === 0 || isLoadingPlan || isStarting}
                  onClick={handleOpenInitialConfirm}
                  className="bg-corporate-600 hover:bg-corporate-700"
                  data-testid="button-start-bulk-persona-images"
                >
                  {isStarting ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                      시작 중...
                    </>
                  ) : (
                    <>
                      <Images className="h-4 w-4 mr-1.5" />
                      {plan?.regenerateAll ? '영어(미국) 전체 새로 생성' : '미생성 페르소나 일괄 생성'} ({plan?.totalImagesToGenerate ?? 0}장)
                    </>
                  )}
                </Button>
              </>
            ) : activeJob.status === 'running' ? (
              <>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  창 닫기 (백그라운드 유지)
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isCancelling || activeJob.cancelRequested}
                  onClick={handleCancelJob}
                  data-testid="button-cancel-bulk-persona-images"
                >
                  <StopCircle className="h-4 w-4 mr-1.5" />
                  {activeJob.cancelRequested ? '중단 요청됨...' : '생성 중단'}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setActiveJob(null);
                  }}
                >
                  새 설정으로 돌아가기
                </Button>
                {retryableItems.length > 0 && (
                  <Button
                    type="button"
                    disabled={isPreparingRetry || isStarting}
                    onClick={handleOpenRetryConfirm}
                    className="bg-amber-600 hover:bg-amber-700 text-white"
                    data-testid="button-retry-failed-bulk-images"
                  >
                    {isPreparingRetry ? (
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4 mr-1.5" />
                    )}
                    실패 항목만 재시도 ({retryableItems.length}건)
                  </Button>
                )}
                <Button type="button" onClick={() => onOpenChange(false)}>
                  완료
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 유료 AI 이미지 생성 전 최종 확인 다이얼로그 */}
      <AlertDialog open={!!confirmBatch} onOpenChange={(nextOpen) => !nextOpen && setConfirmBatch(null)}>
        <AlertDialogContent data-testid="bulk-image-cost-confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              {confirmBatch?.mode === 'retry'
                ? '실패 항목 유료 AI 이미지 재시도 확인'
                : '유료 AI 이미지 일괄 생성 확인'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-1 text-slate-600">
                <p>
                  {confirmBatch?.regenerateAll
                    ? '영어(미국) 이미지 전체를 새 경로에 생성합니다. 한국어 이미지와 기존 파일은 보존하며, 각 남성·여성 10장 세트가 성공한 경우에만 해당 영어 참조를 교체합니다.'
                    : '아래 범위의 미생성 템플릿 이미지를 Gemini 유료 AI 이미지 모델로 일괄 생성합니다.'}
                  {' '}생성된 모든 이미지는 AI 사용량 로그에 자동 기록됩니다.
                </p>
                {confirmBatch && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-slate-800 space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-600">대상 템플릿</span>
                      <span className="font-semibold">{getTemplateLabel(confirmBatch.templateKey)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">생성 대상</span>
                      <span className="font-semibold">
                        {confirmBatch.plan.pendingItems.length}건 ({confirmBatch.plan.totalImagesToGenerate}장)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">사용 모델</span>
                      <span className="font-mono font-medium">{confirmBatch.plan.imageModel}</span>
                    </div>
                    <div className="flex justify-between border-t border-amber-200 pt-1.5">
                      <span className="font-semibold text-amber-900">예상 비용 (추정)</span>
                      <span className="font-bold text-amber-900">
                        약 {formatUsd(confirmBatch.plan.totalEstimatedCostUsd)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmedStart}
              className="bg-corporate-600 hover:bg-corporate-700"
              data-testid="button-confirm-bulk-persona-images"
            >
              확인 후 생성 시작
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
