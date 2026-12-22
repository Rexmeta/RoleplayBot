import { useCreateRequest } from "@/hooks/useCreateRequest";
import { useLocalizedQuery } from "@/hooks/useLocalizedQuery";
import React, { useState, useMemo, useRef } from 'react';
import { useDefaultSourceLocale } from '@/lib/localeUtils';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { AutoResizeTextarea } from '@/components/ui/auto-resize-textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient, streamApiRequest } from '@/lib/queryClient';
import { ComplexScenario } from '@/lib/scenario-system';
import { flowGraphSchema, personaSwitchRulesSchema, evaluationHarnessSchema, terminationRulesSchema, simulationHarnessSchema, playerConstraintsSchema, difficultyProfileSchema, analyticsSpecSchema, TRACKED_METRICS, REPORT_SECTIONS } from '@shared/schema/scenarios';
import type { TrackedMetricKey, ReportSectionKey, EvaluationHarness, TerminationRules, TerminationConditionGroup, FlowGraph, PersonaSwitchRules, PlayerConstraints, DifficultyProfile, NpcBehaviorHarness } from '@shared/schema/scenarios';
import { PlayerConstraintsBuilder } from './PlayerConstraintsBuilder';
import { NpcBehaviorHarnessBuilder } from './NpcBehaviorHarnessBuilder';
import { DifficultyProfileBuilder } from './DifficultyProfileBuilder';
import { toMediaUrl } from '@/lib/mediaUrl';
import { useAuth } from '@/hooks/useAuth';
import { Loader2, MoreVertical, ChevronDown, Clock, Users, Target, Languages, Search, Sparkles, Eye, Copy, Download, Upload, ImageOff, UserX, ListX, BarChart2, Star, Folder, AlertTriangle, CheckCircle, XCircle, Info, Plus, Trash2, Film, Video, VideoOff } from 'lucide-react';
import { validateScenario } from '@shared/scenarioValidator';
import { FlowGraphBuilder, TerminationRulesBuilder, PersonaSwitchRulesBuilder, EvaluationHarnessBuilder } from './StateMachineBuilders';
import { AIScenarioGenerator } from './AIScenarioGenerator';
import { ScenarioTranslationEditor } from './ScenarioTranslationEditor';
import { ScenarioVersionHistory } from './ScenarioVersionHistory';
import { ScenarioCriteriaPreview } from './ScenarioCriteriaPreview';
import {
  createScenariosZip,
  normalizeScenarioImport,
  parseScenarioImportFile,
  safeScenarioFileName,
  scenarioJson,
  serializeScenario,
} from '@/lib/scenarioExport';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ActorCultureEditor } from '@/components/admin/cultureMap/ActorCultureEditor';
import { ScenarioLiveAvatarPolicy } from '@/components/admin/ScenarioLiveAvatarPolicy';
import type { ActorCulture } from '@shared/cultureMap';
import { getScenarioPersonaTemplateId, stableActorIdForTemplate } from '@/components/admin/cultureMap/actorIdentity';
import { EditorGroup, Field, FieldGrid, ToggleRow, AdvancedDisclosure, AiGenerateButton, aiBlockedReason } from './scenarioEditor/EditorPrimitives';
import { ConversationLengthGroup } from './scenarioEditor/ConversationLengthGroup';
import { PersonaMediaPreview, PersonaPortrait, type ScenarioPersonaMedia } from './scenarioEditor/PersonaMediaPreview';
import { ScenarioEditor, ScenarioEditorRegion, useScenarioEditorNavigation, revealScenarioEditorTarget } from './scenarioEditor/ScenarioEditor';
import { AdminListFilterBar } from './contentEditor';

interface ScenarioPersona {
  id: string;
  name: string;
  gender: 'male' | 'female'; // 성별 필드 추가
  mbti: string; // MBTI 필드 추가
  department: string;
  position: string;
  experience: string;
  personaRef: string;
  stance: string;
  goal: string;
  tradeoff: string;
  isPrimary?: boolean;
  voiceId?: string;
  entryLine?: string;
  triggerHints?: string[];
  npcBehaviorHarness?: NpcBehaviorHarness;
  culture?: ActorCulture;
}

interface ScenarioFormData {
  title: string;
  description: string;
  difficulty: number;
  estimatedTime: string;
  skills: string[];
  theme?: string;
  industry?: string;
  categoryId?: string; // 카테고리 ID 필드 추가
  evaluationCriteriaSetId?: string; // 평가 기준 세트 ID 필드 추가
  image?: string; // 시나리오 이미지 URL 필드 추가
  imagePrompt?: string; // 이미지 생성 프롬프트 필드 추가
  introVideoUrl?: string; // 인트로 비디오 URL 필드 추가
  introVideoMode?: 'none' | 'default' | 'custom'; // 인트로 비디오 모드
  introVideoModel?: string; // 생성에 사용된 비디오 모델
  modelVideoOverride?: string; // 비디오 모델 오버라이드 (전역 설정 우선순위 최상위)
  videoPrompt?: string; // 비디오 생성 프롬프트 필드 추가
  objectiveType?: string; // 목표 유형 추가
  targetDurationMinutes?: number; // 시나리오별 목표 대화 시간(분)
  targetTurns?: number; // 시나리오별 목표 턴 수
  minValidTurns?: number; // 최소 유효 턴 수
  isDemo?: boolean; // 게스트 데모용 시나리오 여부
  isPublic?: boolean; // 공개 여부
  authoredByAgent?: { agentKeyId: string; agentKeyName: string; ownerUserId: string } | null; // 에이전트 작성 표시
  useVideoAvatar?: boolean; // 비디오 아바타 사용 여부
  autoTranslate?: boolean; // AI 자동 번역 여부
  storeListed?: boolean;
  storePriceUsd?: number | null;
  storePackId?: string | null;
  personaSwitchMode?: 'replace' | 'join' | 'none'; // 다중 페르소나 전환 방식
  context: {
    situation: string;
    timeline: string;
    stakes: string;
    playerRole: {
      position: string;
      department: string;
      experience: string;
      responsibility: string;
    };
  };
  objectives: string[];
  successCriteria: {
    optimal: string;
    good: string;
    acceptable: string;
    failure: string;
  };
  personas: ScenarioPersona[];
  recommendedFlow: string[];
  flowGraph?: any;
  personaSwitchRules?: any;
  simulationHarness?: any;
  playerConstraints?: any;
  difficultyProfile?: any;
  analyticsSpec?: any;
}

interface ScenarioManagerProps {
  onGoToPersonas?: () => void;
}

const VIDEO_MODELS = [
  { value: 'veo-3.1-lite-generate-preview', label: 'Veo 3.1 Lite (720p)' },
  { value: 'veo-3.1-fast-generate-preview', label: 'Veo 3.1 Fast (720p)' },
  { value: 'veo-3.1-generate-preview', label: 'Veo 3.1 (1080p)', recommended: true, audioIncluded: true },
] as const;

const OBJECTIVE_TYPES: [string, string][] = [
  ['역할책임명확화', '역할 및 책임 명확화'], ['우선순위협의', '우선순위 협의 및 합의'], ['공정평가기준수립', '공정한 평가 기준 수립'],
  ['세대간이해증진', '세대 간 상호 이해 증진'], ['효과적소통정보공유', '효과적 소통 및 정보 공유'], ['의사결정표준화', '의사결정 프로세스 표준화'],
  ['리더십스타일조정', '리더십 스타일 조정'], ['공로분배팀워크', '공로 분배 및 팀워크 강화'], ['정보투명성공유', '정보 투명성 및 공유'],
  ['책임소재명확화', '책임 소재 명확화'], ['업무프로세스조정', '업무 프로세스 조정'], ['목표정렬', '목표 정렬 및 방향성 통일'],
  ['전문성존중학습', '전문성 존중 및 학습'], ['업무경계협력', '업무 경계 설정 및 협력'], ['공정한조직문화', '공정한 조직 문화 조성'],
  ['신뢰회복감정해소', '신뢰 회복 및 감정 해소'], ['기여도인정동기부여', '기여도 인정 및 동기 부여'], ['신뢰관계재구축', '신뢰 관계 재구축'],
  ['리소스배분협의', '리소스 배분 협의 및 최적화'], ['다양성포용성증진', '다양성 이해 및 포용성 증진'],
];

const HARNESS_ALL_INCIDENT_TYPES = [
  'executive_join', 'customer_escalation', 'deadline_pressure',
  'new_evidence', 'competitor_offer', 'policy_constraint',
  'quality_issue', 'manager_interrupt', 'budget_cut', 'compliance_warning',
] as const;

const OPERATOR_LABELS: Record<string, string> = {
  gte: '≥', lte: '≤', gt: '>', lt: '<', eq: '=',
};

const DIMENSION_LABELS: Record<string, string> = {
  clarity: 'Clarity', empathy: 'Empathy', logic: 'Logic',
  ownership: 'Ownership', actionPlan: 'Action Plan',
};

function ConditionGroupSummary({ group, label }: { group: TerminationConditionGroup; label: string }) {
  const items: string[] = [];
  if (group.currentScore) {
    items.push(`Score ${OPERATOR_LABELS[group.currentScore.operator] ?? group.currentScore.operator} ${group.currentScore.value}`);
  }
  if (group.stage) items.push(`Stage = "${group.stage}"`);
  if (group.totalTurns) {
    items.push(`Total turns ${OPERATOR_LABELS[group.totalTurns.operator] ?? group.totalTurns.operator} ${group.totalTurns.value}`);
  }
  if (group.consecutiveTurnsBelow) {
    items.push(`${group.consecutiveTurnsBelow.turns} consecutive turns below score ${group.consecutiveTurnsBelow.scoreThreshold}`);
  }
  if (items.length === 0) return null;
  const logic = group.logic === 'any' ? 'ANY' : 'ALL';
  return (
    <div className="space-y-1">
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      <div className="flex flex-wrap gap-1 mt-0.5">
        {items.map((item, i) => (
          <Badge key={i} variant="outline" className="text-xs font-mono px-1.5 py-0">{item}</Badge>
        ))}
        {items.length > 1 && (
          <Badge variant="secondary" className="text-xs px-1.5 py-0">{logic}</Badge>
        )}
      </div>
    </div>
  );
}


const CHECK_TO_SECTION: Record<number, string> = {
  1: 'section-personas',
  2: 'section-personas',
  3: 'section-turns',
  4: 'section-success-criteria',
  5: 'section-evaluation',
  6: 'section-persona-switch',
  7: 'section-simulation-harness',
  8: 'section-player-constraints',
  9: 'section-flow-graph',
  10: 'section-source-locale',
};

interface ValidationIssue {
  check: number;
  key: string;
  severity: string;
  message: string;
}

interface QualityValidation {
  score: number;
  issues: ValidationIssue[];
  hasFatalErrors: boolean;
}

function SectionIssueIcon({ sectionId, issuesBySectionId }: { sectionId: string; issuesBySectionId: Map<string, string> }) {
  const severity = issuesBySectionId.get(sectionId);
  if (!severity) return null;
  if (severity === 'error') return <XCircle className="inline h-3.5 w-3.5 text-red-500 ml-1 flex-shrink-0" />;
  if (severity === 'warning') return <AlertTriangle className="inline h-3.5 w-3.5 text-amber-500 ml-1 flex-shrink-0" />;
  return <Info className="inline h-3.5 w-3.5 text-blue-400 ml-1 flex-shrink-0" />;
}

function ScenarioQualityPanel({
  validation,
  isLive = false,
  savedScore,
}: {
  validation?: QualityValidation;
  isLive?: boolean;
  savedScore?: number;
}) {
  const { t } = useTranslation();
  const editorNavigation = useScenarioEditorNavigation();
  if (!validation) return null;

  const { score, issues } = validation;

  const scrollToSection = (sectionId: string) => {
    if (editorNavigation) { editorNavigation.reveal(sectionId); return; }
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const severityIcon = (severity: string) => {
    if (severity === 'error') return <XCircle className="h-3.5 w-3.5 text-red-500 flex-shrink-0 mt-0.5" />;
    if (severity === 'warning') return <AlertTriangle className="h-3.5 w-3.5 text-amber-500 flex-shrink-0 mt-0.5" />;
    return <Info className="h-3.5 w-3.5 text-blue-500 flex-shrink-0 mt-0.5" />;
  };

  const liveBadge = isLive ? (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 bg-blue-50 border border-blue-200 rounded-full px-2 py-0.5">
      <span className="relative flex h-1.5 w-1.5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-blue-500" />
      </span>
      {t('admin.contentManagement.scenario.live')}
    </span>
  ) : null;

  if (issues.length === 0) {
    return (
      <div id="scenario-quality-panel" className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-4 py-3">
        <CheckCircle className="h-4 w-4 text-green-500 flex-shrink-0" />
        <span className="text-sm font-semibold text-green-700">{t('admin.contentManagement.scenario.qualityPass')}</span>
        <span className="text-xs text-green-600 ml-1">{t('admin.contentManagement.scenario.scoreValue', { score })}</span>
        {liveBadge}
        {isLive && savedScore !== undefined && savedScore !== score && (
            <span className="text-xs text-slate-400 ml-auto">{t('admin.contentManagement.scenario.savedScore', { score: savedScore })}</span>
        )}
      </div>
    );
  }

  const panelColor =
    score >= 80 ? 'bg-green-50 border-green-200' :
    score >= 60 ? 'bg-amber-50 border-amber-200' :
                  'bg-red-50 border-red-200';
  const scoreColor =
    score >= 80 ? 'text-green-700' :
    score >= 60 ? 'text-amber-700' :
                  'text-red-700';

  return (
    <div id="scenario-quality-panel" className={`border rounded-lg p-4 space-y-2.5 ${panelColor}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AlertTriangle className={`h-4 w-4 flex-shrink-0 ${scoreColor}`} />
          <span className={`text-sm font-semibold ${scoreColor}`}>{t('admin.contentManagement.scenario.score', { score })}</span>
          {liveBadge}
        </div>
        <div className="flex items-center gap-3">
          {isLive && savedScore !== undefined && savedScore !== score && (
            <span className="text-xs text-slate-400">{t('admin.contentManagement.scenario.savedScore', { score: savedScore })}</span>
          )}
          <span className="text-xs text-slate-500">{t('admin.contentManagement.scenario.issues', { count: issues.length })}</span>
        </div>
      </div>
      <div className="space-y-1.5">
        {issues.map((issue) => {
          const sectionId = CHECK_TO_SECTION[issue.check];
          return (
            <div key={`${issue.check}-${issue.key}`} className="flex items-start gap-2 bg-white/80 rounded-md px-3 py-2">
              {severityIcon(issue.severity)}
              <span className="text-xs text-slate-700 flex-1 leading-relaxed">{t(`admin.contentManagement.scenario.managementUi.validationMessages.${issue.key}`, { defaultValue: issue.message })}</span>
              {sectionId && (
                <button
                  type="button"
                  onClick={() => scrollToSection(sectionId)}
                  className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap ml-2 flex-shrink-0"
                >
                  {t('admin.contentManagement.scenario.goToSection')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ScenarioManager({ onGoToPersonas }: ScenarioManagerProps = {}) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const currentLang = i18n.language;
  const defaultSourceLocale = useDefaultSourceLocale();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingScenario, setEditingScenario] = useState<ComplexScenario | null>(null);
  const [invalidCultureActors, setInvalidCultureActors] = useState<Set<number>>(new Set());
  const [flowGraphValue, setFlowGraphValue] = useState<FlowGraph | null>(null);
  const [personaSwitchRulesValue, setPersonaSwitchRulesValue] = useState<PersonaSwitchRules | null>(null);
  const [terminationRulesValue, setTerminationRulesValue] = useState<TerminationRules | null>(null);
  const [builderKey, setBuilderKey] = useState(0);
  const [evaluationHarnessValue, setEvaluationHarnessValue] = useState<EvaluationHarness | null>(null);
  const [playerConstraintsValue, setPlayerConstraintsValue] = useState<PlayerConstraints | null>(null);
  const [difficultyProfileValue, setDifficultyProfileValue] = useState<DifficultyProfile | null>(null);
  const [aiPreviewOpen, setAiPreviewOpen] = useState(false);
  const [aiPreviewType, setAiPreviewType] = useState<'evaluationHarness' | 'playerConstraints' | null>(null);
  const [aiPreviewData, setAiPreviewData] = useState<EvaluationHarness | PlayerConstraints | null>(null);
  const [aiPreviewExisting, setAiPreviewExisting] = useState<EvaluationHarness | PlayerConstraints | null>(null);
  const [aiPreviewEdited, setAiPreviewEdited] = useState<EvaluationHarness | PlayerConstraints | null>(null);
  const [analyticsTrackedMetrics, setAnalyticsTrackedMetrics] = useState<string[]>([]);
  const [analyticsReportSections, setAnalyticsReportSections] = useState<string[]>([]);
  const [analyticsBenchmarkGroup, setAnalyticsBenchmarkGroup] = useState('');
  // Structured simulation harness state
  const [harnessEnabled, setHarnessEnabled] = useState(false);
  const [harnessAffectiveAxes, setHarnessAffectiveAxes] = useState('affective.intensity,relational.trust,cognitive.confusion,motivational.interest');
  const [harnessMaxCallsPerTurn, setHarnessMaxCallsPerTurn] = useState('2');
  const [harnessMaxDeltaPerCall, setHarnessMaxDeltaPerCall] = useState('30');
  const [harnessAllowedTypes, setHarnessAllowedTypes] = useState<string[]>([...HARNESS_ALL_INCIDENT_TYPES]);
  const [harnessGlobalCooldownSec, setHarnessGlobalCooldownSec] = useState('60');
  const [harnessPerTypeCooldownSec, setHarnessPerTypeCooldownSec] = useState('120');
  const [harnessStateUpdatesEnabled, setHarnessStateUpdatesEnabled] = useState(true);
  const [harnessPreferredSignals, setHarnessPreferredSignals] = useState<{key: string; value: string}[]>([]);
  const [harnessShowRaw, setHarnessShowRaw] = useState(false);
  const [previewEmotionInput, setPreviewEmotionInput] = useState('');
  const [harnessRawJson, setHarnessRawJson] = useState('');
  const [harnessRawJsonError, setHarnessRawJsonError] = useState('');

  const harnessEffective = useMemo(() => {
    if (!harnessEnabled) return null;
    const DEF_AXES = ['affective.intensity', 'relational.trust', 'cognitive.confusion', 'motivational.interest'];
    const DEF_TYPES = [...HARNESS_ALL_INCIDENT_TYPES] as string[];
    if (harnessShowRaw) {
      if (!harnessRawJson.trim()) {
        return { valid: true, usingDefaults: true, affectiveAxes: DEF_AXES, maxCallsPerTurn: 2, maxDeltaPerCall: 30, allowedTypes: DEF_TYPES, globalCooldownSec: 60, perTypeCooldownSec: 120, stateUpdatesEnabled: true, preferredSignals: {} as Record<string, string>, fieldErrors: {} as Record<string, string> };
      }
      let raw: unknown;
      try { raw = JSON.parse(harnessRawJson); } catch { return { valid: false, parseError: true, fieldErrors: {} as Record<string, string> }; }
      const result = simulationHarnessSchema.safeParse(raw);
      if (!result.success) {
        const fieldErrors: Record<string, string> = {};
        result.error.issues.forEach(e => { const path = e.path.join('.'); fieldErrors[path] = e.message; });
        return { valid: false, fieldErrors };
      }
      const h = result.data;
      return {
        valid: true, usingDefaults: false,
        affectiveAxes: h.affectiveAxes ?? DEF_AXES,
        maxCallsPerTurn: h.toolPolicy?.npcAffectiveStateDelta?.maxCallsPerTurn ?? 2,
        maxDeltaPerCall: h.toolPolicy?.npcAffectiveStateDelta?.maxDeltaPerCall ?? 30,
        allowedTypes: h.toolPolicy?.triggerIncident?.allowedTypes ?? DEF_TYPES,
        globalCooldownSec: h.toolPolicy?.triggerIncident?.cooldownOverride?.globalCooldownSec ?? 60,
        perTypeCooldownSec: h.toolPolicy?.triggerIncident?.cooldownOverride?.perTypeCooldownSec ?? 120,
        stateUpdatesEnabled: h.toolPolicy?.updateScenarioState?.enabled ?? true,
        preferredSignals: h.preferredSignals ?? {} as Record<string, string>,
        fieldErrors: {} as Record<string, string>,
      };
    } else {
      const affectiveAxes = harnessAffectiveAxes.split(',').map(s => s.trim()).filter(Boolean);
      const preferredSignals: Record<string, string> = {};
      harnessPreferredSignals.forEach(({ key, value }) => { if (key.trim()) preferredSignals[key.trim()] = value; });
      return {
        valid: true, usingDefaults: false,
        affectiveAxes: affectiveAxes.length > 0 ? affectiveAxes : DEF_AXES,
        maxCallsPerTurn: parseInt(harnessMaxCallsPerTurn) || 2,
        maxDeltaPerCall: parseInt(harnessMaxDeltaPerCall) || 30,
        allowedTypes: harnessAllowedTypes,
        globalCooldownSec: parseInt(harnessGlobalCooldownSec) || 60,
        perTypeCooldownSec: parseInt(harnessPerTypeCooldownSec) || 120,
        stateUpdatesEnabled: harnessStateUpdatesEnabled,
        preferredSignals,
        fieldErrors: {} as Record<string, string>,
      };
    }
  }, [harnessEnabled, harnessShowRaw, harnessRawJson, harnessAffectiveAxes, harnessMaxCallsPerTurn, harnessMaxDeltaPerCall, harnessAllowedTypes, harnessGlobalCooldownSec, harnessPerTypeCooldownSec, harnessStateUpdatesEnabled, harnessPreferredSignals]);

  const harnessWarnings = useMemo(() => {
    if (!harnessEffective?.valid) return [];
    const warnings: string[] = [];
    if ((harnessEffective.allowedTypes?.length ?? 0) === 0) {
      warnings.push(t("admin.contentManagement.scenario.managementUi.harness.warningNoTypes"));
    }
    if (harnessEffective.maxCallsPerTurn === 0) {
      warnings.push(t("admin.contentManagement.scenario.managementUi.harness.warningNoCalls"));
    }
    if (harnessEffective.globalCooldownSec === 0) {
      warnings.push(t("admin.contentManagement.scenario.managementUi.harness.warningNoGlobalCooldown"));
    }
    if (harnessEffective.perTypeCooldownSec === 0) {
      warnings.push(t("admin.contentManagement.scenario.managementUi.harness.warningNoTypeCooldown"));
    }
    return warnings;
  }, [harnessEffective, t]);

  const [isGeneratingEvaluationHarness, setIsGeneratingEvaluationHarness] = useState(false);
  const [isGeneratingPlayerConstraints, setIsGeneratingPlayerConstraints] = useState(false);
  const [isGeneratingNpcBehaviorHarness, setIsGeneratingNpcBehaviorHarness] = useState<Record<number, boolean>>({});
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);
  const isAnyGenerating =
    isGeneratingImage ||
    isGeneratingVideo ||
    isGeneratingEvaluationHarness ||
    isGeneratingPlayerConstraints ||
    Object.values(isGeneratingNpcBehaviorHarness).some(Boolean);
  const [isUploadingDefaultVideo, setIsUploadingDefaultVideo] = useState(false);
  const defaultVideoInputRef = useRef<HTMLInputElement>(null);
  const videoJobPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [translatingScenario, setTranslatingScenario] = useState<ComplexScenario | null>(null);
  const [previewScenario, setPreviewScenario] = useState<ComplexScenario | null>(null);
  const [versionHistoryScenario, setVersionHistoryScenario] = useState<ComplexScenario | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [exportingScenarioId, setExportingScenarioId] = useState<string | number | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const [videoLoadFailed, setVideoLoadFailed] = useState(false);
  const [showImageSelector, setShowImageSelector] = useState(false);
  const [showVideoSelector, setShowVideoSelector] = useState(false);
  const [existingImages, setExistingImages] = useState<{ path: string; url: string; updatedAt: string }[]>([]);
  const [existingVideos, setExistingVideos] = useState<{ path: string; url: string; updatedAt: string }[]>([]);
  const [loadingImages, setLoadingImages] = useState(false);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [selectedImageSignedUrl, setSelectedImageSignedUrl] = useState<string | null>(null);
  const [selectedVideoSignedUrl, setSelectedVideoSignedUrl] = useState<string | null>(null);
  const [formData, setFormData] = useState<ScenarioFormData>({
    title: '',
    description: '',
    difficulty: 4, // 기본값을 4로 설정 (최고 난이도)
    estimatedTime: '',
    skills: [],
    categoryId: '', // 카테고리 ID 초기값 추가
    evaluationCriteriaSetId: '', // 평가 기준 세트 ID 초기값 추가
    image: '', // 이미지 초기값 추가
    imagePrompt: '', // 이미지 프롬프트 초기값 추가
    introVideoUrl: '', // 인트로 비디오 URL 초기값 추가
    introVideoMode: 'none', // 인트로 비디오 모드 초기값
    modelVideoOverride: '',
    videoPrompt: '', // 비디오 프롬프트 초기값 추가
    objectiveType: '', // 목표 유형 초기값 추가
    targetDurationMinutes: 7,
    targetTurns: 10,
    minValidTurns: 4,
    isDemo: false,
    isPublic: false,
    useVideoAvatar: false,
    autoTranslate: true,
    storeListed: false,
    storePriceUsd: null,
    storePackId: null,
    context: {
      situation: '',
      timeline: '',
      stakes: '',
      playerRole: {
        position: '',
        department: '',
        experience: '',
        responsibility: ''
      }
    },
    objectives: [],
    successCriteria: {
      optimal: '',
      good: '',
      acceptable: '',
      failure: ''
    },
    personas: [],
    recommendedFlow: []
  });

  const { data: scenarios, isLoading } = useQuery<ComplexScenario[]>({
    queryKey: ['/api/admin/scenarios', currentLang],
    queryFn: async () => {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const response = await fetch(`/api/admin/scenarios?lang=${currentLang}`, {
        headers,
        credentials: 'include',
      });
      if (!response.ok) {
        throw new Error('Failed to fetch scenarios');
      }
      return response.json();
    },
  });

  const { data: videoAvatarAccess } = useQuery<{ operatorEnabled: boolean }>({
    queryKey: ['/api/settings/video-avatar-access'],
    staleTime: 1000 * 60,
  });
  const canManageVideoAvatar = user?.role === 'admin' || videoAvatarAccess?.operatorEnabled === true;
  
  // 편집용 원본 데이터 조회 (번역 적용 안됨)
  const { data: originalScenarios, isLoading: isLoadingOriginalScenarios } = useQuery<ComplexScenario[]>({
    queryKey: ['/api/admin/scenarios', 'edit'],
    queryFn: async () => {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const response = await fetch(`/api/admin/scenarios?mode=edit`, {
        headers,
        credentials: 'include',
      });
      if (!response.ok) {
        throw new Error('Failed to fetch original scenarios');
      }
      return response.json();
    },
  });

  // 기본 인트로 비디오 정보 조회 (admin only)
  const { data: defaultVideoInfo, refetch: refetchDefaultVideo } = useQuery<{ hasCustomVideo: boolean; url: string; storagePath?: string }>({
    queryKey: ['/api/admin/default-intro-video'],
    queryFn: async () => {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/admin/default-intro-video', { headers, credentials: 'include' });
      if (!res.ok) return { hasCustomVideo: false, url: '/videos/intro_default.webm' };
      return res.json();
    },
    staleTime: 1000 * 60 * 5,
  });

  // 카테고리 목록 조회 (조직/회사 정보 포함)
  const { data: categories } = useLocalizedQuery<{ 
    id: string; 
    name: string; 
    description?: string;
    organization?: { id: string; name: string; code?: string } | null;
    company?: { id: string; name: string; code?: string } | null;
  }[]>('/api/admin/categories');

  // 평가 기준 세트 목록 조회
  const { data: evaluationCriteriaSets } = useQuery<{ id: string; name: string; description?: string; isDefault?: boolean }[]>({
    queryKey: ['/api/evaluation-criteria'],
  });

  // 등록된 페르소나 목록 조회
  const { data: availablePersonas = [] } = useQuery<(ScenarioPersonaMedia & { personality_traits?: string[]; communication_style?: string })[]>({
    queryKey: ['/api/admin/personas'],
  });
  const personaMediaById = useMemo(() => new Map(availablePersonas.map(persona => [persona.id.toLowerCase(), persona])), [availablePersonas]);

  // 시나리오 완료 통계 조회
  const { data: scenarioStats = [] } = useQuery<{ scenarioId: string; completionCount: number; averageScore: number | null }[]>({
    queryKey: ['/api/scenarios/stats'],
    queryFn: () => fetch('/api/scenarios/stats').then(res => res.json()),
    staleTime: 1000 * 60 * 10,
  });
  const statsMap = useMemo(() => new Map(scenarioStats.map(s => [s.scenarioId, s] as const)), [scenarioStats]);

  // 활성 지원 언어 목록 조회 (번역 상태 배지용)
  const { data: activeLanguages = [] } = useQuery<{ code: string; name: string; nativeName: string; isDefault: boolean }[]>({
    queryKey: ['/api/languages'],
  });

  // 시나리오 품질 검증 결과 조회
  const { data: validationData } = useQuery<Record<string, { score: number; issues: { check: number; key: string; severity: string; message: string }[]; hasFatalErrors: boolean }>>({
    queryKey: ['/api/admin/scenarios/validate'],
    queryFn: async () => {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const response = await fetch('/api/admin/scenarios/validate', { headers, credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch validation data');
      return response.json();
    },
    staleTime: 1000 * 60 * 5,
  });
  const validationMap = useMemo(() => validationData ?? {}, [validationData]);

  // 시나리오 목록 검색·필터 상태
  const [scenarioSearch, setScenarioSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [visibilityFilter, setVisibilityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const categoryNameById = useMemo(
    () => new Map((categories ?? []).map((c: any) => [String(c.id), c.name as string])),
    [categories],
  );

  const filteredScenarios = useMemo(() => {
    const list = scenarios ?? [];
    const q = scenarioSearch.trim().toLowerCase();
    return list.filter((scenario) => {
      if (categoryFilter !== 'all') {
        const catId = (scenario as any).categoryId ? String((scenario as any).categoryId) : '__none__';
        if (catId !== categoryFilter) return false;
      }
      if (difficultyFilter !== 'all') {
        if (String(scenario.difficulty ?? '') !== difficultyFilter) return false;
      }
      if (visibilityFilter === 'public' && !(scenario as any).isPublic) return false;
      if (visibilityFilter === 'private' && (scenario as any).isPublic) return false;
      if (visibilityFilter === 'demo' && !(scenario as any).isDemo) return false;
      if (visibilityFilter === 'store' && !(scenario as any).storeListed) return false;

      if (statusFilter !== 'all') {
        const stats = statsMap.get(String(scenario.id));
        const used = !!stats && stats.completionCount > 0;
        const validation = validationMap[String(scenario.id)];
        if (statusFilter === 'used' && !used) return false;
        if (statusFilter === 'unused' && used) return false;
        if (statusFilter === 'issues' && !(validation && (validation.hasFatalErrors || validation.score < 80))) return false;
        if (statusFilter === 'agent' && !scenario.authoredByAgent) return false;
      }

      if (q) {
        const catName = (scenario as any).categoryId ? (categoryNameById.get(String((scenario as any).categoryId)) ?? '') : '';
        const personaText = (scenario.personas ?? [])
          .map((p: any) => (typeof p === 'string' ? p : [p.name, p.department, p.position, p.mbti].filter(Boolean).join(' ')))
          .join(' ');
        const haystack = [
          scenario.title,
          scenario.description,
          (scenario as any).theme,
          (scenario as any).industry,
          ...(scenario.skills ?? []),
          catName,
          personaText,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [scenarios, scenarioSearch, categoryFilter, difficultyFilter, visibilityFilter, statusFilter, statsMap, validationMap, categoryNameById]);

  // 편집 중인 시나리오의 이슈를 섹션 ID 기준으로 집계 (SectionIssueIcon 용)
  const issuesBySectionId = useMemo(() => {
    const map = new Map<string, string>();
    if (!editingScenario) return map;
    const validation = validationMap[String(editingScenario.id)];
    if (!validation) return map;
    const SEVERITY_RANK: Record<string, number> = { error: 2, warning: 1, info: 0 };
    for (const issue of validation.issues) {
      const sectionId = CHECK_TO_SECTION[issue.check];
      if (!sectionId) continue;
      const existing = map.get(sectionId);
      if (!existing || (SEVERITY_RANK[issue.severity] ?? -1) > (SEVERITY_RANK[existing] ?? -1)) {
        map.set(sectionId, issue.severity);
      }
    }
    return map;
  }, [validationMap, editingScenario]);

  // 실시간 클라이언트 품질 검증 — 편집 폼 변경 시마다 재계산
  const liveValidation = useMemo((): QualityValidation | null => {
    if (!editingScenario) return null;

    const parsedEvalHarness: any = evaluationHarnessValue ?? null;

    const parsedPlayerConstraints: any = playerConstraintsValue ?? null;

    let simulationHarnessForValidation: any = null;
    if (harnessEffective?.valid && harnessEnabled) {
      simulationHarnessForValidation = {
        toolPolicy: {
          triggerIncident: { allowedTypes: harnessEffective.allowedTypes ?? [] },
        },
      };
    }

    const scenarioLike = {
      id: String(editingScenario.id),
      title: formData.title || editingScenario.title || '',
      personas: formData.personas,
      targetTurns: formData.targetTurns,
      minValidTurns: formData.minValidTurns,
      successCriteria: formData.successCriteria,
      objectives: formData.objectives,
      evaluationHarness: parsedEvalHarness,
      personaSwitchRules: personaSwitchRulesValue,
      simulationHarness: simulationHarnessForValidation,
      playerConstraints: parsedPlayerConstraints,
      flowGraph: flowGraphValue,
      sourceLocale: (editingScenario as any).sourceLocale ?? null,
    };

    const mbtiPersonaIds = new Set(availablePersonas.map(p => p.id));
    const result = validateScenario(scenarioLike, mbtiPersonaIds, [], []);
    return { score: result.score, issues: result.issues, hasFatalErrors: result.hasFatalErrors };
  }, [
    editingScenario,
    formData.personas, formData.title, formData.targetTurns, formData.minValidTurns,
    formData.successCriteria, formData.objectives,
    evaluationHarnessValue, playerConstraintsValue,
    flowGraphValue, personaSwitchRulesValue,
    harnessEffective, harnessEnabled,
    availablePersonas,
  ]);

  // 실시간 이슈를 섹션 ID 기준으로 집계 (SectionIssueIcon 용)
  const liveIssuesBySectionId = useMemo(() => {
    const map = new Map<string, string>();
    if (!liveValidation) return map;
    const SEVERITY_RANK: Record<string, number> = { error: 2, warning: 1, info: 0 };
    for (const issue of liveValidation.issues) {
      const sectionId = CHECK_TO_SECTION[issue.check];
      if (!sectionId) continue;
      const existing = map.get(sectionId);
      if (!existing || (SEVERITY_RANK[issue.severity] ?? -1) > (SEVERITY_RANK[existing] ?? -1)) {
        map.set(sectionId, issue.severity);
      }
    }
    return map;
  }, [liveValidation]);

  // Each Actor has an independent id; Persona templates may be reused by any slot.
  const getAvailablePersonasForSlot = () => availablePersonas;

  const handleAIGenerated = (result: any) => {
    // AI 생성 결과를 폼에 자동 입력 - 모든 필드 완전 복사
    const scenario = result.scenario || {};
    setFormData({
      title: scenario.title || '',
      description: scenario.description || '',
      difficulty: 4, // 기본값을 4로 설정 (최고 난이도)
      estimatedTime: scenario.estimatedTime || '',
      skills: scenario.skills || [],
      categoryId: scenario.categoryId ? String(scenario.categoryId) : '',
      evaluationCriteriaSetId: scenario.evaluationCriteriaSetId || '',
      image: scenario.image || '',
      imagePrompt: scenario.imagePrompt || '',
      introVideoUrl: scenario.introVideoUrl || '',
      introVideoMode: (scenario as any).introVideoMode || (scenario.introVideoUrl ? 'custom' : 'none'),
      introVideoModel: (scenario as any).introVideoModel || '',
      modelVideoOverride: (scenario as any).modelVideoOverride || '',
      videoPrompt: scenario.videoPrompt || '',
      objectiveType: scenario.objectiveType || '',
      isDemo: scenario.isDemo || false,
      isPublic: scenario.isPublic || false,
      useVideoAvatar: (scenario as any).useVideoAvatar || false,
      storeListed: (scenario as any).storeListed || false,
      storePriceUsd: (scenario as any).storePriceUsd ?? null,
      storePackId: (scenario as any).storePackId ?? null,
      context: scenario.context || {
        situation: '',
        timeline: '',
        stakes: '',
        playerRole: {
          position: '',
          department: '',
          experience: '',
          responsibility: ''
        }
      },
      objectives: scenario.objectives || [],
      successCriteria: scenario.successCriteria || {
        optimal: '',
        good: '',
        acceptable: '',
        failure: ''
      },
      personas: scenario.personas || [],
      recommendedFlow: scenario.recommendedFlow || [],
      targetDurationMinutes: scenario.targetDurationMinutes ?? 7,
      targetTurns: scenario.targetTurns ?? 10,
      minValidTurns: scenario.minValidTurns ?? 4,
    });
    
    setIsCreateOpen(true);
  };

  const autoTranslateMutation = useMutation({
    mutationFn: async (scenarioId: string) => {
      const response = await apiRequest('POST', `/api/admin/scenarios/${scenarioId}/auto-translate`, { sourceLocale: defaultSourceLocale });
      return response.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios', currentLang] });
      if (data.fatalError) {
        toast({
          title: t('admin.evaluationCriteria.translationFailed'),
          description: data.fatalError,
          variant: "destructive",
        });
        return;
      }
      const failed: { locale: string; reason: string }[] = data.failedLocales || [];
      if (failed.length > 0) {
        const failedList = failed.map((f) => `${f.locale}: ${f.reason}`).join('\n');
        toast({
          title: t('admin.evaluationCriteria.translationPartialFailure'),
          description: `${data.message}\n${t('admin.evaluationCriteria.translationFailedLocales')}: ${failedList}`,
          variant: "destructive",
        });
      } else if (data.translatedCount === 0) {
        toast({
          title: t('admin.evaluationCriteria.translationFailed'),
          description: t("admin.contentManagement.scenario.managementUi.translationTargetsMissing"),
          variant: "destructive",
        });
      } else {
        toast({ 
          title: t('admin.evaluationCriteria.translationSuccess'), 
          description: data.message 
        });
      }
    },
    onError: (error: any) => {
      toast({ 
        title: t('admin.evaluationCriteria.translationFailed'), 
        description: t("admin.contentManagement.common.requestFailed"),
        variant: "destructive" 
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: ScenarioFormData) => {
      const response = await apiRequest('POST', '/api/admin/scenarios', data);
      return response.json();
    },
    onSuccess: async (responseData: any) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
      setIsCreateOpen(false);
      
      if (formData.autoTranslate && responseData?.id) {
        autoTranslateMutation.mutate(responseData.id);
      }
      
      resetForm();
      toast({
        title: t('admin.scenarioManager.createSuccess'),
        description: t('admin.scenarioManager.saveSuccess'),
      });
    },
    onError: () => {
      toast({
        title: t('admin.scenarioManager.saveFailed'),
        description: t('admin.scenarioManager.saveFailed'),
        variant: "destructive",
      });
    }
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: ScenarioFormData }) => {
      const response = await apiRequest('PUT', `/api/admin/scenarios/${id}`, data);
      const result = await response.json();
      return result;
    },
    onSuccess: async (data) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios', currentLang] }),
        queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios', 'edit'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios/validate'] }),
      ]);
      setEditingScenario(null);
      resetForm();
      setIsCreateOpen(false);
      toast({
        title: t('admin.scenarioManager.updateSuccess'),
        description: t('admin.scenarioManager.saveSuccess'),
      });
    },
    onError: () => {
      toast({
        title: t('admin.scenarioManager.saveFailed'),
        description: t('admin.scenarioManager.saveFailed'),
        variant: "destructive",
      });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest('DELETE', `/api/admin/scenarios/${id}`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
      toast({
        title: t('admin.scenarioManager.deleteSuccess'),
        description: t('admin.scenarioManager.deleteSuccess'),
      });
    },
    onError: () => {
      toast({
        title: t('admin.scenarioManager.deleteFailed'),
        description: t('admin.scenarioManager.deleteFailed'),
        variant: "destructive",
      });
    }
  });

  const togglePublicMutation = useMutation({
    mutationFn: async ({ id, isPublic }: { id: string; isPublic: boolean }) => {
      const response = await apiRequest('PATCH', `/api/admin/scenarios/${id}/visibility`, { isPublic });
      return response.json();
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
      toast({
        title: variables.isPublic
          ? t("admin.contentManagement.scenario.managementUi.visibilityPublicSuccess")
          : t("admin.contentManagement.scenario.managementUi.visibilityPrivateSuccess"),
        description: variables.isPublic
          ? t("admin.contentManagement.scenario.managementUi.visibilityPublicDescription")
          : t("admin.contentManagement.scenario.managementUi.visibilityPrivateDescription"),
      });
    },
    onError: () => {
      toast({
        title: t("admin.contentManagement.scenario.managementUi.changeFailed"),
        description: t("admin.contentManagement.scenario.managementUi.visibilityFailed"),
        variant: 'destructive',
      });
    }
  });

  const duplicateMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest('POST', `/api/admin/scenarios/${id}/duplicate`, {});
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
      toast({ title: t("admin.contentManagement.scenario.managementUi.duplicateSuccess"), description: t("admin.contentManagement.scenario.managementUi.duplicateDescription") });
    },
    onError: () => {
      toast({ title: t("admin.contentManagement.scenario.managementUi.changeFailed"), description: t("admin.contentManagement.scenario.managementUi.duplicateFailed"), variant: 'destructive' });
    },
  });

  const resetForm = () => {
    setInvalidCultureActors(new Set());
    setFormData({
      title: '',
      description: '',
      difficulty: 4, // 기본값을 4로 설정 (최고 난이도)
      estimatedTime: '',
      skills: [],
      categoryId: '', // 카테고리 ID 초기화
      evaluationCriteriaSetId: '', // 평가 기준 세트 ID 초기화
      image: '', // 이미지 필드 초기화 추가
      imagePrompt: '', // 이미지 프롬프트 초기화 추가
      introVideoUrl: '', // 인트로 비디오 URL 초기화 추가
      introVideoMode: 'none', // 인트로 비디오 모드 초기화
      modelVideoOverride: '',
      videoPrompt: '', // 비디오 프롬프트 초기화 추가
      objectiveType: '', // 목표 유형 초기화
      targetDurationMinutes: 7,
      targetTurns: 10,
      minValidTurns: 4,
      isPublic: false,
      useVideoAvatar: false,
      autoTranslate: true,
      storeListed: false,
      storePriceUsd: null,
      storePackId: null,
      context: {
        situation: '',
        timeline: '',
        stakes: '',
        playerRole: {
          position: '',
          department: '',
          experience: '',
          responsibility: ''
        }
      },
      objectives: [],
      successCriteria: {
        optimal: '',
        good: '',
        acceptable: '',
        failure: ''
      },
      personas: [],
      recommendedFlow: []
    });
    setImageLoadFailed(false);
    setVideoLoadFailed(false);
    setSelectedImageSignedUrl(null);
    setSelectedVideoSignedUrl(null);
    setFlowGraphValue(null);
    setPersonaSwitchRulesValue(null);
    setTerminationRulesValue(null);
    setBuilderKey(k => k + 1);
    setEvaluationHarnessValue(null);
    setHarnessEnabled(false);
    setHarnessAffectiveAxes('affective.intensity,relational.trust,cognitive.confusion,motivational.interest');
    setHarnessMaxCallsPerTurn('2');
    setHarnessMaxDeltaPerCall('30');
    setHarnessAllowedTypes([...HARNESS_ALL_INCIDENT_TYPES]);
    setHarnessGlobalCooldownSec('60');
    setHarnessPerTypeCooldownSec('120');
    setHarnessStateUpdatesEnabled(true);
    setHarnessPreferredSignals([]);
    setHarnessShowRaw(false);
    setHarnessRawJson('');
    setHarnessRawJsonError('');
    setAnalyticsTrackedMetrics([]);
    setAnalyticsReportSections([]);
    setAnalyticsBenchmarkGroup('');
    setPlayerConstraintsValue(null);
    setDifficultyProfileValue(null);
  };

  const handleEdit = (scenario: ComplexScenario) => {
    setInvalidCultureActors(new Set());
    // 번역된 데이터 대신 원본 데이터 사용
    const originalScenario = originalScenarios?.find((s: any) => s.id === scenario.id)
      || (!(scenario as any)._translated ? scenario : null);
    if (!originalScenario) {
      toast({
        title: isLoadingOriginalScenarios
          ? t("admin.contentManagement.scenario.managementUi.sourceScenarioLoading")
          : t("admin.contentManagement.scenario.managementUi.sourceScenarioMissing"),
        description: t("admin.contentManagement.scenario.managementUi.retrySourceScenario"),
        variant: 'destructive',
      });
      return;
    }
    
    setEditingScenario(originalScenario);
    setImageLoadFailed(false);
    setVideoLoadFailed(false);
    setSelectedImageSignedUrl(null);
    setSelectedVideoSignedUrl(null);
    setFormData({
      title: originalScenario.title,
      description: originalScenario.description,
      difficulty: originalScenario.difficulty || 4, // 기존 난이도 사용 또는 기본값 4
      estimatedTime: originalScenario.estimatedTime,
      skills: originalScenario.skills,
      categoryId: (originalScenario as any).categoryId ? String((originalScenario as any).categoryId) : '', // 기존 시나리오의 카테고리 ID 로드
      evaluationCriteriaSetId: (originalScenario as any).evaluationCriteriaSetId || '', // 기존 시나리오의 평가 기준 세트 ID 로드
      image: originalScenario.image || '', // 기존 시나리오의 이미지 URL 로드
      imagePrompt: (originalScenario as any).imagePrompt || '', // 기존 시나리오의 이미지 프롬프트 로드
      introVideoUrl: (originalScenario as any).introVideoUrl || '', // 기존 시나리오의 인트로 비디오 URL 로드
      introVideoMode: (originalScenario as any).introVideoMode || ((originalScenario as any).introVideoUrl ? 'custom' : 'none'),
      introVideoModel: (originalScenario as any).introVideoModel || '',
      modelVideoOverride: (originalScenario as any).modelVideoOverride || '',
      videoPrompt: (originalScenario as any).videoPrompt || '', // 기존 시나리오의 비디오 프롬프트 로드
      objectiveType: (originalScenario as any).objectiveType || '', // 기존 시나리오의 목표 유형 로드
      targetDurationMinutes: (originalScenario as any).targetDurationMinutes ?? 7,
      targetTurns: (originalScenario as any).targetTurns ?? 10,
      minValidTurns: (originalScenario as any).minValidTurns ?? 4,
      isDemo: (originalScenario as any).isDemo || false,
      isPublic: (originalScenario as any).isPublic || false,
      useVideoAvatar: (originalScenario as any).useVideoAvatar || false,
      storeListed: (originalScenario as any).storeListed || false,
      storePriceUsd: (originalScenario as any).storePriceUsd ?? null,
      storePackId: (originalScenario as any).storePackId ?? null,
      context: originalScenario.context,
      objectives: originalScenario.objectives,
      successCriteria: originalScenario.successCriteria,
      // personas가 객체 배열인 경우 ID만 추출, 문자열 배열인 경우 그대로 사용
      personaSwitchMode: (originalScenario as any).personaSwitchMode ?? 'replace',
      personas: Array.isArray(originalScenario.personas) 
        ? originalScenario.personas.map((p: any) => {
            if (typeof p === 'string') {
              return {
                id: p,
                name: '',
                gender: 'male' as const,
                mbti: p.toUpperCase(),
                department: '',
                position: '',
                experience: '',
                personaRef: p + '.json',
                stance: '',
                goal: '',
                tradeoff: ''
              };
            }
            // 객체인 경우 mbti 필드가 없으면 id를 대문자로 변환해서 사용 (하위 호환성)
            return {
              ...p,
              mbti: p.mbti || p.id.toUpperCase()
            } as ScenarioPersona;
          })
        : [],
      recommendedFlow: originalScenario.recommendedFlow
    });
    const existingFlowGraph = (originalScenario as any).flowGraph;
    setFlowGraphValue(existingFlowGraph ?? null);
    const existingPSR = (originalScenario as any).personaSwitchRules;
    setPersonaSwitchRulesValue(existingPSR ?? null);
    const existingEH = (originalScenario as any).evaluationHarness;
    setEvaluationHarnessValue(existingEH ?? null);
    const existingTR = (originalScenario as any).terminationRules;
    setTerminationRulesValue(existingTR ?? null);
    setBuilderKey(k => k + 1);
    const existingHarness = (originalScenario as any).simulationHarness;
    if (existingHarness) {
      setHarnessEnabled(true);
      setHarnessAffectiveAxes((existingHarness.affectiveAxes ?? ['affective.intensity','relational.trust','cognitive.confusion','motivational.interest']).join(','));
      setHarnessMaxCallsPerTurn(String(existingHarness.toolPolicy?.npcAffectiveStateDelta?.maxCallsPerTurn ?? 2));
      setHarnessMaxDeltaPerCall(String(existingHarness.toolPolicy?.npcAffectiveStateDelta?.maxDeltaPerCall ?? 30));
      setHarnessAllowedTypes(existingHarness.toolPolicy?.triggerIncident?.allowedTypes ?? [...HARNESS_ALL_INCIDENT_TYPES]);
      setHarnessGlobalCooldownSec(String(existingHarness.toolPolicy?.triggerIncident?.cooldownOverride?.globalCooldownSec ?? 60));
      setHarnessPerTypeCooldownSec(String(existingHarness.toolPolicy?.triggerIncident?.cooldownOverride?.perTypeCooldownSec ?? 120));
      setHarnessStateUpdatesEnabled(existingHarness.toolPolicy?.updateScenarioState?.enabled ?? true);
      const sigs = existingHarness.preferredSignals ?? {};
      setHarnessPreferredSignals(Object.entries(sigs).map(([key, value]) => ({ key, value: String(value) })));
    } else {
      setHarnessEnabled(false);
      setHarnessAffectiveAxes('affective.intensity,relational.trust,cognitive.confusion,motivational.interest');
      setHarnessMaxCallsPerTurn('2');
      setHarnessMaxDeltaPerCall('30');
      setHarnessAllowedTypes([...HARNESS_ALL_INCIDENT_TYPES]);
      setHarnessGlobalCooldownSec('60');
      setHarnessPerTypeCooldownSec('120');
      setHarnessStateUpdatesEnabled(true);
      setHarnessPreferredSignals([]);
    }
    setHarnessShowRaw(false);
    setHarnessRawJson('');
    setHarnessRawJsonError('');
    const existingPC = (originalScenario as any).playerConstraints;
    setPlayerConstraintsValue(existingPC ?? null);
    const existingDP = (originalScenario as any).difficultyProfile;
    setDifficultyProfileValue(existingDP ?? null);
    const existingAS = (originalScenario as any).analyticsSpec;
    setAnalyticsTrackedMetrics(existingAS?.trackedMetrics ?? []);
    setAnalyticsReportSections(existingAS?.reportSections ?? []);
    setAnalyticsBenchmarkGroup(existingAS?.benchmarkGroup ?? '');
    setIsCreateOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    // 필수 필드 검증
    const normalizedTitle = formData.title.trim();
    if (!normalizedTitle) {
      revealScenarioEditorTarget('title');
      toast({
        title: t('admin.scenarioManager.toast.titleRequired'),
        description: t('admin.scenarioManager.toast.titleRequiredDesc'),
        variant: "destructive",
      });
      return;
    }
    
    if (!formData.categoryId) {
      revealScenarioEditorTarget('category');
      toast({
        title: t('admin.scenarioManager.toast.categoryRequired'),
        description: t('admin.scenarioManager.toast.categoryRequiredDesc'),
        variant: "destructive",
      });
      return;
    }
    if (invalidCultureActors.size > 0) {
      revealScenarioEditorTarget(`scenario-actor-${Math.min(...Array.from(invalidCultureActors))}`);
      toast({
        title: t("admin.contentManagement.scenario.managementUi.cultureActorInvalid"),
        description: t("admin.contentManagement.scenario.managementUi.cultureActorInvalidDescription"),
        variant: 'destructive',
      });
      return;
    }
    
    const submitData = buildSubmitPayload(normalizedTitle);
    if (!submitData) return;

    if (editingScenario) {
      updateMutation.mutate({ id: editingScenario.id, data: submitData });
    } else {
      createMutation.mutate(submitData);
    }
  };

  const buildSubmitPayload = (title = formData.title.trim()): (typeof formData & { flowGraph: any; personaSwitchRules: any; evaluationHarness: any; terminationRules: any; simulationHarness: any }) | null => {
    let parsedFlowGraph: any = flowGraphValue ?? null;
    let parsedPSR: any = personaSwitchRulesValue ?? null;
    let parsedHarness: any = null;

    if (parsedFlowGraph) {
      const result = flowGraphSchema.safeParse(parsedFlowGraph);
      if (!result.success) {
        toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.flowGraph"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
        return null;
      }
      parsedFlowGraph = result.data;
    }

    if (parsedPSR) {
      const result = personaSwitchRulesSchema.safeParse(parsedPSR);
      if (!result.success) {
        toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.personaSwitchRules"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
        return null;
      }
      parsedPSR = result.data;
    }

    let parsedEH: any = null;
    if (evaluationHarnessValue) {
      const result = evaluationHarnessSchema.safeParse(evaluationHarnessValue);
      if (!result.success) {
        toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.evaluationHarness"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
        return null;
      }
      parsedEH = result.data;
    }

    let parsedTR: any = terminationRulesValue ?? null;
    if (parsedTR) {
      const result = terminationRulesSchema.safeParse(parsedTR);
      if (!result.success) {
        toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.terminationRules"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
        return null;
      }
      parsedTR = result.data;
    }

    if (harnessEnabled) {
      if (harnessShowRaw) {
        if (harnessRawJson.trim()) {
          let raw: any;
          try {
            raw = JSON.parse(harnessRawJson);
          } catch {
            setHarnessRawJsonError(t("admin.contentManagement.scenario.managementUi.rawJsonInvalid"));
            toast({ title: t("admin.contentManagement.scenario.managementUi.rawJsonErrorTitle"), description: t("admin.contentManagement.scenario.managementUi.rawJsonInvalid"), variant: 'destructive' });
            return null;
          }
          const result = simulationHarnessSchema.safeParse(raw);
          if (!result.success) {
            setHarnessRawJsonError(t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"));
            toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.simulationHarness"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
            return null;
          }
          parsedHarness = result.data;
          setHarnessRawJsonError('');
        }
      } else {
        const affectiveAxes = harnessAffectiveAxes.split(',').map(s => s.trim()).filter(Boolean);
        const preferredSignals: Record<string, string> = {};
        harnessPreferredSignals.forEach(({ key, value }) => { if (key.trim()) preferredSignals[key.trim()] = value; });
        const built: any = { affectiveAxes, toolPolicy: {
          npcAffectiveStateDelta: { maxCallsPerTurn: parseInt(harnessMaxCallsPerTurn) || 2, maxDeltaPerCall: parseInt(harnessMaxDeltaPerCall) || 30 },
          triggerIncident: { allowedTypes: harnessAllowedTypes, cooldownOverride: { globalCooldownSec: parseInt(harnessGlobalCooldownSec) || 60, perTypeCooldownSec: parseInt(harnessPerTypeCooldownSec) || 120 } },
          updateScenarioState: { enabled: harnessStateUpdatesEnabled },
        }};
        if (Object.keys(preferredSignals).length > 0) built.preferredSignals = preferredSignals;
        const result = simulationHarnessSchema.safeParse(built);
        if (!result.success) {
          toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.simulationHarness"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
          return null;
        }
        parsedHarness = result.data;
      }
    }

    let parsedPC: any = null;
    if (playerConstraintsValue) {
      const result = playerConstraintsSchema.safeParse(playerConstraintsValue);
      if (!result.success) {
        toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.playerConstraints"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
        return null;
      }
      parsedPC = result.data;
    }

    let parsedDP: any = null;
    if (difficultyProfileValue) {
      const result = difficultyProfileSchema.safeParse(difficultyProfileValue);
      if (!result.success) {
        toast({ title: t("admin.contentManagement.scenario.managementUi.schemaErrors.difficultyProfile"), description: t("admin.contentManagement.scenario.managementUi.schemaValidationFailure"), variant: 'destructive' });
        return null;
      }
      parsedDP = result.data;
    }

    const analyticsSpec = (analyticsTrackedMetrics.length > 0 || analyticsReportSections.length > 0 || analyticsBenchmarkGroup.trim())
      ? {
          trackedMetrics: analyticsTrackedMetrics,
          reportSections: analyticsReportSections,
          ...(analyticsBenchmarkGroup.trim() ? { benchmarkGroup: analyticsBenchmarkGroup.trim() } : {}),
        }
      : null;

    return { ...formData, title, flowGraph: parsedFlowGraph, personaSwitchRules: parsedPSR, evaluationHarness: parsedEH, terminationRules: parsedTR, simulationHarness: parsedHarness, playerConstraints: parsedPC, difficultyProfile: parsedDP, analyticsSpec };
  };

  const handleSaveAndGoToPersona = () => {
    const normalizedTitle = formData.title.trim();
    if (!normalizedTitle) {
      toast({
        title: t("admin.contentManagement.scenario.managementUi.scenarioTitleRequired"),
        description: t('admin.scenarioManager.toast.titleRequiredDesc'),
        variant: 'destructive',
      });
      return;
    }
    if (invalidCultureActors.size > 0) {
      toast({
        title: t("admin.contentManagement.scenario.managementUi.cultureActorInvalid"),
        description: t("admin.contentManagement.scenario.managementUi.cultureActorInvalidDescription"),
        variant: 'destructive',
      });
      return;
    }
    const submitData = buildSubmitPayload(normalizedTitle);
    if (!submitData) return;
    const afterSave = () => {
      toast({
        title: t("admin.contentManagement.scenario.managementUi.scenarioSaved"),
        description: t("admin.contentManagement.scenario.managementUi.goToPersonaCreation"),
      });
      onGoToPersonas?.();
    };
    if (editingScenario) {
      updateMutation.mutate({ id: editingScenario.id, data: submitData }, { onSuccess: afterSave });
    } else {
      createMutation.mutate(submitData, { onSuccess: afterSave });
    }
  };

  const handleGenerateImage = async () => {
    if (!formData.title) {
      toast({
        title: t('admin.scenarioManager.toast.titleNeededForImage'),
        description: t('admin.scenarioManager.toast.titleNeededForImageDesc'),
        variant: "destructive",
      });
      return;
    }

    setIsGeneratingImage(true);
    try {
      const response = await apiRequest('POST', '/api/image/generate-scenario-image', {
        scenarioId: editingScenario?.id || undefined,
        scenarioTitle: formData.title,
        description: formData.description,
        theme: formData.theme,
        industry: formData.industry,
        situation: formData.context?.situation,
        timeline: formData.context?.timeline,
        stakes: formData.context?.stakes,
        playerRole: formData.context?.playerRole,
        personas: formData.personas?.map(p => ({
          gender: p.gender,
          department: p.department,
          position: p.position,
          stance: p.stance,
        })),
        objectives: formData.objectives,
        skills: formData.skills,
        customPrompt: formData.imagePrompt?.trim() || undefined,
      });
      
      const data = await response.json();
      
      if (data.success && data.imageUrl) {
        setFormData(prev => ({ ...prev, image: data.storagePath || data.imageUrl }));
        setSelectedImageSignedUrl(toMediaUrl(data.storagePath || data.imageUrl));
        setImageLoadFailed(false);
        toast({
          title: t('admin.scenarioManager.toast.imageGenerated'),
          description: t('admin.scenarioManager.toast.imageGeneratedDesc'),
        });
        if (editingScenario?.id) {
          queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
        }
      } else {
        throw new Error(data.error || t('admin.scenarioManager.toast.imageGenerateFailed', 'Image generation failed'));
      }
    } catch (error: any) {
      console.error('Image generation error:', error);
      toast({
          title: t('admin.scenarioManager.toast.imageGenerateFailed'),
          description: t("admin.contentManagement.common.requestFailed"),
        variant: "destructive",
      });
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const canGenerateAI = !!(formData.title || formData.description);

  const handleGenerateEvaluationHarness = async () => {
    if (!canGenerateAI) return;
    setIsGeneratingEvaluationHarness(true);
    try {
      const data = await streamApiRequest('/api/admin/generate-evaluation-harness', {
        title: formData.title,
        description: formData.description,
        objectives: formData.objectives,
        situation: formData.context.situation,
        playerRole: formData.context.playerRole,
      });
      if (!data.success || !data.evaluationHarness) throw new Error(t("admin.contentManagement.scenario.managementUi.aiResponseInvalid"));
      setAiPreviewData(data.evaluationHarness);
      setAiPreviewEdited(data.evaluationHarness);
      setAiPreviewExisting(evaluationHarnessValue);
      setAiPreviewType('evaluationHarness');
      setAiPreviewOpen(true);
    } catch (error: any) {
      toast({ title: t("admin.contentManagement.scenario.managementUi.aiGenerationFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    } finally {
      setIsGeneratingEvaluationHarness(false);
    }
  };

  const handleGeneratePlayerConstraints = async () => {
    if (!canGenerateAI) return;
    setIsGeneratingPlayerConstraints(true);
    try {
      const data = await streamApiRequest('/api/admin/generate-player-constraints', {
        title: formData.title,
        description: formData.description,
        objectives: formData.objectives,
        situation: formData.context.situation,
        playerRole: formData.context.playerRole,
      });
      if (!data.success || !data.playerConstraints) throw new Error(t("admin.contentManagement.scenario.managementUi.aiResponseInvalid"));
      setAiPreviewData(data.playerConstraints);
      setAiPreviewEdited(data.playerConstraints);
      setAiPreviewExisting(playerConstraintsValue);
      setAiPreviewType('playerConstraints');
      setAiPreviewOpen(true);
    } catch (error: any) {
      toast({ title: t("admin.contentManagement.scenario.managementUi.aiGenerationFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    } finally {
      setIsGeneratingPlayerConstraints(false);
    }
  };

  const handleGenerateNpcBehaviorHarness = async (index: number) => {
    if (!canGenerateAI) return;
    const persona = formData.personas[index];
    setIsGeneratingNpcBehaviorHarness(prev => ({ ...prev, [index]: true }));
    try {
      const data = await streamApiRequest('/api/admin/generate-npc-behavior-harness', {
        title: formData.title,
        description: formData.description,
        situation: formData.context.situation,
        persona: {
          name: persona.name,
          stance: persona.stance,
          goal: persona.goal,
          tradeoff: persona.tradeoff,
        },
      });
      if (!data.success || !data.npcBehaviorHarness) throw new Error(t("admin.contentManagement.scenario.managementUi.aiResponseInvalid"));

      if (persona.npcBehaviorHarness) {
        const confirmed = window.confirm(t("admin.contentManagement.scenario.managementUi.overwriteNpcHarness"));
        if (!confirmed) return;
      }
      const newPersonas = [...formData.personas];
      newPersonas[index] = { ...persona, npcBehaviorHarness: data.npcBehaviorHarness };
      setFormData(prev => ({ ...prev, personas: newPersonas }));
      toast({ title: t("admin.contentManagement.scenario.managementUi.aiGenerationSuccess"), description: t("admin.contentManagement.scenario.managementUi.npcHarnessGenerated", { name: persona.name || t("admin.contentManagement.scenario.managementUi.personaCount", { count: index + 1 }) }) });
    } catch (error: any) {
      toast({ title: t("admin.contentManagement.scenario.managementUi.aiGenerationFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    } finally {
      setIsGeneratingNpcBehaviorHarness(prev => ({ ...prev, [index]: false }));
    }
  };

  const closeAiPreviewDialog = () => {
    setAiPreviewOpen(false);
    setAiPreviewData(null);
    setAiPreviewEdited(null);
    setAiPreviewExisting(null);
    setAiPreviewType(null);
  };

  const handleApplyAiPreview = () => {
    if (!aiPreviewType) return;
    const dataToApply = aiPreviewEdited ?? aiPreviewData;
    if (!dataToApply) return;
    if (aiPreviewType === 'evaluationHarness') {
      setEvaluationHarnessValue(dataToApply as EvaluationHarness);
      setBuilderKey(k => k + 1);
      toast({ title: t("admin.contentManagement.scenario.managementUi.aiGenerationSuccess"), description: t("admin.contentManagement.scenario.managementUi.evaluationHarnessGenerated") });
    } else {
      setPlayerConstraintsValue(dataToApply as PlayerConstraints);
      toast({ title: t("admin.contentManagement.scenario.managementUi.aiGenerationSuccess"), description: t("admin.contentManagement.scenario.managementUi.playerConstraintsGenerated") });
    }
    closeAiPreviewDialog();
  };

  const pollIntroVideoJob = (scenarioId: string, jobId: string, deadline: number) => {
    const POLL_INTERVAL_MS = 5_000;

    const poll = async (): Promise<void> => {
      if (Date.now() > deadline) {
        setIsGeneratingVideo(false);
        toast({
          title: t('admin.scenarioManager.toast.videoGenerateFailed'),
          description: t("admin.contentManagement.scenario.managementUi.videoTimeout"),
          variant: 'destructive',
        });
        return;
      }

      try {
        const statusRes = await apiRequest('GET', `/api/admin/scenarios/${scenarioId}/generate-intro-video/status?jobId=${encodeURIComponent(jobId)}`);

        if (statusRes.status === 404) {
          setIsGeneratingVideo(false);
          toast({
            title: t("admin.contentManagement.scenario.managementUi.serverRestarted"),
            description: t("admin.contentManagement.scenario.managementUi.serverRestarted"),
            variant: 'destructive',
          });
          return;
        }

        const data = await statusRes.json();

        if (data.status === 'done' && data.result?.videoUrl) {
          setIsGeneratingVideo(false);
          setFormData(prev => ({
            ...prev,
            introVideoUrl: data.result.videoUrl,
            introVideoMode: 'custom',
            introVideoModel: data.result.model || prev.introVideoModel || '',
          }));
          toast({
            title: t('admin.scenarioManager.toast.videoGenerated'),
            description: t('admin.scenarioManager.toast.videoGeneratedDesc'),
          });
          queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
        } else if (data.status === 'error') {
          setIsGeneratingVideo(false);
          toast({
            title: t('admin.scenarioManager.toast.videoGenerateFailed'),
            description: t("admin.contentManagement.common.requestFailed"),
            variant: 'destructive',
          });
        } else {
          // pending or running — keep polling
          videoJobPollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
        }
      } catch (pollErr: any) {
        const msg = pollErr?.message ?? '';
        if (msg.includes('404') || msg.includes('Job not found')) {
          setIsGeneratingVideo(false);
          toast({
            title: t("admin.contentManagement.scenario.managementUi.serverRestarted"),
            description: t("admin.contentManagement.scenario.managementUi.serverRestarted"),
            variant: 'destructive',
          });
          return;
        }
        // Network glitch — keep polling
        videoJobPollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
      }
    };

    videoJobPollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
  };

  const handleGenerateVideo = async () => {
    if (!editingScenario?.id) {
      toast({
        title: t('admin.scenarioManager.toast.saveNeededForVideo'),
        description: t('admin.scenarioManager.toast.saveNeededForVideoDesc'),
        variant: "destructive",
      });
      return;
    }

    if (!formData.title) {
      toast({
        title: t('admin.scenarioManager.toast.titleNeededForVideo'),
        description: t('admin.scenarioManager.toast.titleNeededForVideoDesc'),
        variant: "destructive",
      });
      return;
    }

    // Cancel any existing poll
    if (videoJobPollRef.current) {
      clearTimeout(videoJobPollRef.current);
      videoJobPollRef.current = null;
    }

    setIsGeneratingVideo(true);
    setVideoLoadFailed(false);
    try {
      const response = await apiRequest('POST', `/api/admin/scenarios/${editingScenario.id}/generate-intro-video`, {
        customPrompt: formData.videoPrompt || undefined,
      });

      const data = await response.json();

      if (!data.jobId) {
        throw new Error(t("admin.contentManagement.scenario.managementUi.videoJobMissing"));
      }

      toast({
        title: t("admin.contentManagement.scenario.managementUi.videoStart"),
        description: t("admin.contentManagement.scenario.managementUi.videoStartDescription"),
      });

      const TIMEOUT_MS = 10 * 60_000; // 10 minutes
      pollIntroVideoJob(editingScenario.id, data.jobId, Date.now() + TIMEOUT_MS);
    } catch (error: any) {
      console.error('Video generation error:', error);
      setIsGeneratingVideo(false);
      toast({
        title: t('admin.scenarioManager.toast.videoGenerateFailed'),
        description: t("admin.contentManagement.common.requestFailed"),
        variant: "destructive",
      });
    }
  };

  // 기본 이미지 프롬프트 로드
  const handleLoadDefaultImagePrompt = async () => {
    if (!formData.title) {
      toast({
        title: t('admin.scenarioManager.toast.titleNeededForImage'),
        description: t('admin.scenarioManager.toast.titleNeededForImageDesc'),
        variant: "destructive",
      });
      return;
    }

    try {
      const response = await apiRequest('POST', '/api/admin/scenarios/default-image-prompt', {
        scenarioTitle: formData.title,
        description: formData.description,
        theme: formData.theme,
        industry: formData.industry,
        situation: formData.context?.situation,
        timeline: formData.context?.timeline,
        stakes: formData.context?.stakes,
        playerRole: formData.context?.playerRole,
        personas: formData.personas?.map(p => ({
          gender: p.gender,
          department: p.department,
          position: p.position,
          stance: p.stance,
        })),
        objectives: formData.objectives,
        skills: formData.skills,
      });
      
      const data = await response.json();
      
      if (data.success && data.prompt) {
        setFormData(prev => ({ ...prev, imagePrompt: data.prompt }));
        toast({
          title: t('admin.scenarioManager.toast.promptLoaded'),
          description: t('admin.scenarioManager.toast.promptLoadedDesc'),
        });
      }
    } catch (error: any) {
      console.error('Error loading default image prompt:', error);
      toast({
        title: t('admin.scenarioManager.toast.promptLoadFailed'),
        description: t("admin.contentManagement.common.requestFailed"),
        variant: "destructive",
      });
    }
  };

  // 기존 이미지 목록 로드
  const handleLoadExistingImages = async () => {
    setLoadingImages(true);
    try {
      const response = await apiRequest('GET', '/api/admin/scenarios/images');
      const data = await response.json();
      if (data.success && data.images) {
        setExistingImages(data.images);
      }
    } catch (error) {
      console.error('Error loading existing images:', error);
    } finally {
      setLoadingImages(false);
    }
  };

  // 기존 비디오 목록 로드
  const handleLoadExistingVideos = async () => {
    setLoadingVideos(true);
    try {
      const response = await apiRequest('GET', '/api/admin/scenarios/videos');
      const data = await response.json();
      if (data.success && data.videos) {
        setExistingVideos(data.videos);
      }
    } catch (error) {
      console.error('Error loading existing videos:', error);
    } finally {
      setLoadingVideos(false);
    }
  };

  // 이미지 선택 다이얼로그 열기
  const handleOpenImageSelector = () => {
    setShowImageSelector(true);
    handleLoadExistingImages();
  };

  // 비디오 선택 다이얼로그 열기
  const handleOpenVideoSelector = () => {
    setShowVideoSelector(true);
    handleLoadExistingVideos();
  };

  // 이미지 선택
  const handleSelectImage = (imagePath: string, signedUrl: string) => {
    setFormData(prev => ({ ...prev, image: imagePath }));
    setSelectedImageSignedUrl(signedUrl && /^https?:\/\//i.test(signedUrl) ? signedUrl : toMediaUrl(imagePath));
    setImageLoadFailed(false);
    setShowImageSelector(false);
    toast({
      title: t('admin.scenarioManager.toast.imageSelected'),
      description: t('admin.scenarioManager.toast.imageSelectedDesc'),
    });
  };

  // 비디오 선택
  const handleSelectVideo = (videoPath: string, signedUrl: string) => {
    setFormData(prev => ({ ...prev, introVideoUrl: videoPath }));
    setVideoLoadFailed(false);
    setSelectedVideoSignedUrl(signedUrl);
    setShowVideoSelector(false);
    toast({
      title: t('admin.scenarioManager.toast.videoSelected'),
      description: t('admin.scenarioManager.toast.videoSelectedDesc'),
    });
  };

  // 기본 비디오 프롬프트 로드
  const handleLoadDefaultVideoPrompt = async () => {
    if (!formData.title) {
      toast({
        title: t('admin.scenarioManager.toast.titleNeededForVideo'),
        description: t('admin.scenarioManager.toast.titleNeededForVideoDesc'),
        variant: "destructive",
      });
      return;
    }

    try {
      const response = await apiRequest('POST', '/api/admin/scenarios/default-video-prompt', {
        scenarioTitle: formData.title,
        description: formData.description,
        context: formData.context,
      });
      
      const data = await response.json();
      
      if (data.success && data.prompt) {
        setFormData(prev => ({ ...prev, videoPrompt: data.prompt }));
        toast({
          title: t('admin.scenarioManager.toast.promptLoaded'),
          description: t('admin.scenarioManager.toast.promptLoadedDesc'),
        });
      }
    } catch (error: any) {
      console.error('Error loading default video prompt:', error);
      toast({
        title: t('admin.scenarioManager.toast.promptLoadFailed'),
        description: t("admin.contentManagement.common.requestFailed"),
        variant: "destructive",
      });
    }
  };

  const handleDeleteVideo = async () => {
    if (!editingScenario?.id) {
      return;
    }

    try {
      const response = await apiRequest('DELETE', `/api/admin/scenarios/${editingScenario.id}/intro-video`);
      const data = await response.json();
      
      if (data.success) {
        setFormData(prev => ({ ...prev, introVideoUrl: '', introVideoMode: 'none', introVideoModel: '' }));
        toast({
          title: t('admin.scenarioManager.toast.videoDeleted'),
          description: t('admin.scenarioManager.toast.videoDeletedDesc'),
        });
        queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
      } else {
        throw new Error(t('admin.scenarioManager.toast.videoDeleteFailed'));
      }
    } catch (error: any) {
      console.error('Video deletion error:', error);
      toast({
        title: t('admin.scenarioManager.toast.videoDeleteFailed'),
        description: t("admin.contentManagement.common.requestFailed"),
        variant: "destructive",
      });
    }
  };

  const handleUploadDefaultVideo = async (file: File) => {
    if (!file) return;
    const validTypes = ['video/webm', 'video/mp4'];
    if (!validTypes.includes(file.type)) {
      toast({
        title: t("admin.contentManagement.scenario.managementUi.unsupportedVideoFormat"),
        description: t("admin.contentManagement.scenario.managementUi.supportedVideoFormats"),
        variant: 'destructive',
      });
      return;
    }

    setIsUploadingDefaultVideo(true);
    try {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = { 'Content-Type': file.type };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/admin/default-intro-video', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: file,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(t("admin.contentManagement.scenario.managementUi.uploadFailed"));
      }

      toast({
        title: t("admin.contentManagement.scenario.managementUi.defaultVideoUploaded"),
        description: t("admin.contentManagement.scenario.managementUi.defaultVideoUploadedDescription"),
      });
      refetchDefaultVideo();
      queryClient.invalidateQueries({ queryKey: ['/api/media/default-intro-video'] });
    } catch (error: any) {
      console.error('Default video upload error:', error);
      toast({
        title: t("admin.contentManagement.scenario.managementUi.uploadFailed"),
        description: t("admin.contentManagement.scenario.managementUi.defaultVideoUploadFailed"),
        variant: 'destructive',
      });
    } finally {
      setIsUploadingDefaultVideo(false);
      if (defaultVideoInputRef.current) defaultVideoInputRef.current.value = '';
    }
  };

  const handleResetDefaultVideo = async () => {
    try {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/admin/default-intro-video', {
        method: 'DELETE',
        headers,
        credentials: 'include',
      });
      if (!res.ok) throw new Error(t("admin.contentManagement.scenario.managementUi.resetFailed"));
      toast({ title: t("admin.contentManagement.scenario.managementUi.defaultVideoReset"), description: t("admin.contentManagement.scenario.managementUi.defaultVideoResetDescription") });
      refetchDefaultVideo();
      queryClient.invalidateQueries({ queryKey: ['/api/media/default-intro-video'] });
    } catch (error: any) {
      toast({ title: t("admin.contentManagement.scenario.managementUi.resetFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    }
  };

  const addSkill = (skill: string) => {
    if (skill && !formData.skills.includes(skill)) {
      setFormData(prev => ({
        ...prev,
        skills: [...prev.skills, skill]
      }));
    }
  };

  const removeSkill = (index: number) => {
    setFormData(prev => ({
      ...prev,
      skills: prev.skills.filter((_, i) => i !== index)
    }));
  };

  const addObjective = (objective: string) => {
    if (objective && !formData.objectives.includes(objective)) {
      setFormData(prev => ({
        ...prev,
        objectives: [...prev.objectives, objective]
      }));
    }
  };

  const removeObjective = (index: number) => {
    setFormData(prev => ({
      ...prev,
      objectives: prev.objectives.filter((_, i) => i !== index)
    }));
  };

  // 완성도 계산 헬퍼
  const getCompleteness = (scenario: ComplexScenario) => {
    const checks = [
      { key: 'image', icon: ImageOff, ok: !!(scenario.image && !scenario.image.includes('unsplash')) },
      { key: 'personas', icon: UserX, ok: (scenario.personas || []).length > 0 },
      { key: 'objectives', icon: ListX, ok: (scenario.objectives || []).length > 0 },
      { key: 'evaluationCriteria', icon: BarChart2, ok: !!(scenario as any).evaluationCriteriaSetId },
    ];
    const score = checks.filter(c => c.ok).length;
    const percent = Math.round((score / checks.length) * 100);
    return { checks, score, percent };
  };

  // 미사용 여부 확인 (완료 횟수 0인 경우)
  const isUnused = (scenarioId: string) => {
    const stats = statsMap.get(String(scenarioId));
    return !stats || stats.completionCount === 0;
  };

  const downloadBlob = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 200);
  };

  // Export: 전체 시나리오를 시나리오별 JSON ZIP으로 다운로드
  const handleExport = () => {
    if (!scenarios || scenarios.length === 0) {
      toast({ title: t("admin.contentManagement.scenario.managementUi.noJsonExportScenarios"), variant: 'destructive' });
      return;
    }
    try {
      const zip = createScenariosZip(scenarios);
      downloadBlob(new Blob([zip], { type: 'application/zip' }), `scenarios-export-${new Date().toISOString().slice(0, 10)}.zip`);
      toast({ title: t("admin.contentManagement.scenario.managementUi.exportedScenarioCount", { count: scenarios.length }) });
    } catch (error: any) {
      console.error('Scenario ZIP export error:', error);
      toast({
        title: t("admin.contentManagement.scenario.managementUi.exportFailed"),
        description: t("admin.contentManagement.scenario.managementUi.exportFailedDescription"),
        variant: 'destructive',
      });
    }
  };

  const handleExportScenario = (scenario: ComplexScenario) => {
    setExportingScenarioId(scenario.id);
    try {
      downloadBlob(
        new Blob([scenarioJson(scenario)], { type: 'application/json' }),
        safeScenarioFileName(scenario),
      );
      toast({ title: t("admin.contentManagement.scenario.managementUi.jsonExportSuccess") });
    } catch (error: any) {
      console.error('Scenario export error:', error);
      toast({
        title: t("admin.contentManagement.scenario.managementUi.exportFailed"),
        description: t("admin.contentManagement.scenario.managementUi.jsonExportFailedDescription"),
        variant: 'destructive',
      });
    } finally {
      setExportingScenarioId(null);
    }
  };

  // Import: JSON/ZIP 파일 파싱 후 시나리오 생성
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (importFileRef.current) importFileRef.current.value = '';
    
    let parsed: unknown[];
    let parseFailures = 0;
    try {
      const result = await parseScenarioImportFile(file);
      parsed = result.items;
      parseFailures = result.invalidEntries;
      if (parsed.length === 0 && parseFailures > 0) {
        throw new Error(t("admin.contentManagement.scenario.managementUi.noValidScenarioJson"));
      }
    } catch (err: any) {
      toast({ title: t("admin.contentManagement.scenario.managementUi.fileParseFailed"), description: t("admin.contentManagement.scenario.managementUi.fileParseFailedDescription"), variant: 'destructive' });
      return;
    }

    setIsImporting(true);
    let successCount = 0;
    let failCount = parseFailures;

    for (const rawItem of parsed) {
      try {
        const scenarioData = normalizeScenarioImport(rawItem);
        await apiRequest('POST', '/api/admin/scenarios', scenarioData);
        successCount++;
      } catch {
        failCount++;
      }
    }

    setIsImporting(false);
    queryClient.invalidateQueries({ queryKey: ['/api/admin/scenarios'] });
    toast({
      title: t("admin.contentManagement.scenario.managementUi.importSuccess"),
      description: t("admin.contentManagement.scenario.managementUi.importSummary", { success: successCount, failed: failCount }),
      variant: failCount > 0 ? 'destructive' : 'default',
    });
  };

  useCreateRequest("scenario", () => {
    resetForm();
    setEditingScenario(null);
    setIsCreateOpen(true);
  }, !isLoading);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-corporate-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{t('admin.scenarioManager.title')}</h2>
          <p className="text-slate-600 mt-1">{t('admin.scenarioManager.description')}</p>
        </div>
        
        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={importFileRef}
            type="file"
                accept=".json,.zip,application/json,application/zip"
            className="hidden"
            onChange={handleImportFile}
          />
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => importFileRef.current?.click()}
                  disabled={isImporting}
                  data-testid="button-import-scenarios"
                >
                  {isImporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  {t("admin.contentManagement.scenario.managementUi.import")}
                </Button>
              </TooltipTrigger>
                  <TooltipContent side="bottom">{t("admin.contentManagement.scenario.managementUi.importTooltip")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExport}
                  data-testid="button-export-scenarios"
                >
                  <Download className="mr-2 h-4 w-4" />
                  {t("admin.contentManagement.scenario.managementUi.export")}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("admin.contentManagement.scenario.managementUi.exportTooltip")}</TooltipContent>
            </Tooltip>
            <AIScenarioGenerator onGenerated={handleAIGenerated} />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  className="bg-corporate-600 hover:bg-corporate-700"
                  onClick={() => {
                    resetForm();
                    setEditingScenario(null);
                    setIsCreateOpen(true);
                  }}
                  data-testid="button-create-scenario"
                >
                  <i className="fas fa-plus mr-2"></i>
                  {t('admin.scenarioManager.createManually')}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("admin.contentManagement.scenario.managementUi.newTooltip")}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>

        <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          
            <ScenarioEditor
              title={formData.title || editingScenario?.title || ''}
              isNew={!editingScenario}
              pending={createMutation.isPending || updateMutation.isPending}
              onSubmit={handleSubmit}
              onClose={() => { setIsCreateOpen(false); setEditingScenario(null); resetForm(); }}
              revision={JSON.stringify({
                formData, flowGraphValue, personaSwitchRulesValue, terminationRulesValue,
                evaluationHarnessValue, playerConstraintsValue, difficultyProfileValue,
                analyticsTrackedMetrics, analyticsReportSections, analyticsBenchmarkGroup,
                harnessEnabled, harnessAffectiveAxes, harnessMaxCallsPerTurn, harnessMaxDeltaPerCall,
                harnessAllowedTypes, harnessGlobalCooldownSec, harnessPerTypeCooldownSec,
                harnessStateUpdatesEnabled, harnessPreferredSignals, harnessRawJson,
              })}
            >
              {/* 품질 패널 — 편집 모드에서만 표시 (실시간 미리보기 우선) */}
              {editingScenario && (
                <details className="scenario-editor-quality">
                  <summary>{t("admin.contentManagement.scenario.managementUi.qualityReview")}</summary>
                <ScenarioQualityPanel
                  validation={liveValidation ?? validationMap[String(editingScenario.id)]}
                  isLive={!!liveValidation}
                  savedScore={liveValidation ? validationMap[String(editingScenario.id)]?.score : undefined}
                />
                </details>
              )}

              {/* ── 기본 정보 ── */}
              <ScenarioEditorRegion sections="basic" className="se-stack">
                <EditorGroup title={t('admin.contentManagement.scenario.overviewTitle')} description={t('admin.contentManagement.scenario.overviewDescription')}>
                  <Field label={t('admin.scenarioManager.form.scenarioTitle')} htmlFor="title" required>
                    <Input
                      id="title"
                      value={formData.title}
                      onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
                      placeholder={t('admin.scenarioManager.form.scenarioTitlePlaceholder')}
                      required
                      data-testid="input-scenario-title"
                      className="bg-white"
                    />
                  </Field>
                  <FieldGrid>
                    <Field label={t('admin.scenarioManager.form.category')} htmlFor="category" required
                      error={!formData.categoryId ? t('admin.scenarioManager.form.selectCategory') : undefined}>
                      <Select
                        value={formData.categoryId || ''}
                        onValueChange={(val) => setFormData(prev => ({ ...prev, categoryId: val }))}
                      >
                        <SelectTrigger
                          id="category"
                          className={`bg-white ${!formData.categoryId ? 'border-red-300' : ''}`}
                          data-testid="select-category"
                        >
                          <SelectValue placeholder={t('admin.scenarioManager.form.categoryPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {categories?.map(cat => {
                            const hierarchyLabel = cat.company && cat.organization
                              ? `${cat.company.name} > ${cat.organization.name} > ${cat.name}`
                              : cat.organization
                              ? `${cat.organization.name} > ${cat.name}`
                              : cat.name;
                            return (
                              <SelectItem key={cat.id} value={String(cat.id)} data-testid={`category-option-${cat.id}`}>
                                {hierarchyLabel}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label={t('admin.scenarioManager.form.estimatedTime', 'Estimated Time')} htmlFor="estimatedTime" required
                      hint={t('admin.contentManagement.scenario.estimatedTimeHint')}>
                      <Input
                        id="estimatedTime"
                        value={formData.estimatedTime}
                        onChange={(e) => setFormData(prev => ({ ...prev, estimatedTime: e.target.value }))}
                        placeholder={t('admin.scenarioManager.form.estimatedTimePlaceholder', 'e.g., 30-45 min')}
                        required
                        data-testid="input-estimated-time"
                        className="bg-white"
                      />
                    </Field>
                  </FieldGrid>
                  <Field label={t('admin.scenarioManager.form.scenarioDescription')} htmlFor="description" required>
                    <AutoResizeTextarea
                      id="description"
                      value={formData.description}
                      onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                      placeholder={t('admin.scenarioManager.form.scenarioDescriptionPlaceholder')}
                      className="min-h-[100px] bg-white whitespace-pre-wrap"
                      required
                      data-testid="textarea-scenario-description"
                    />
                  </Field>
                </EditorGroup>

                <EditorGroup title={t('admin.contentManagement.scenario.skillsTitle')} description={t('admin.contentManagement.scenario.skillsDescription')}>
                  <Field label={t('admin.scenarioManager.form.skills')} htmlFor="skills">
                    <Input
                      id="skills"
                      value={formData.skills.join(', ')}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        skills: e.target.value.split(',').map(s => s.trim()).filter(s => s)
                      }))}
                      placeholder={t('admin.scenarioManager.form.skillsPlaceholder', 'Conflict mediation, stakeholder management, problem solving, negotiation')}
                      data-testid="input-skills"
                      className="bg-white"
                    />
                  </Field>
                  {formData.skills.length > 0 && (
                    <ul className="se-tags" aria-label={t("admin.contentManagement.scenario.managementUi.competencies")}>
                      {formData.skills.map((skill, index) => (
                        <li key={index} className="se-tag">
                          {skill}
                          <button
                            type="button"
                            onClick={() => removeSkill(index)}
                            aria-label={t("admin.contentManagement.scenario.managementUi.removeSkill", { skill })}
                            data-testid={`remove-skill-${index}`}
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </EditorGroup>
              </ScenarioEditorRegion>

              {/* ── 상황과 학습자 역할 ── */}
              <ScenarioEditorRegion sections="situation" className="se-stack">
                <EditorGroup title={t('admin.contentManagement.scenario.situationTitle')} description={t('admin.contentManagement.editorScenario.sections.situation.description')}>
                  <Field label={t('admin.scenarioManager.form.situation')} htmlFor="situation">
                    <AutoResizeTextarea
                      id="situation"
                      value={formData.context.situation}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        context: { ...prev.context, situation: e.target.value }
                      }))}
                      placeholder={t('admin.scenarioManager.form.situationPlaceholder')}
                      className="min-h-[80px] bg-white whitespace-pre-wrap"
                      data-testid="textarea-situation"
                    />
                  </Field>
                  <FieldGrid>
                    <Field label={t('admin.scenarioManager.form.timeline')} htmlFor="timeline">
                      <Input
                        id="timeline"
                        value={formData.context.timeline}
                        onChange={(e) => setFormData(prev => ({
                          ...prev,
                          context: { ...prev.context, timeline: e.target.value }
                        }))}
                        placeholder={t('admin.scenarioManager.form.timelinePlaceholder')}
                        data-testid="input-timeline"
                        className="bg-white"
                      />
                    </Field>
                    <Field label={t('admin.scenarioManager.form.stakes')} htmlFor="stakes">
                      <AutoResizeTextarea
                        id="stakes"
                        value={formData.context.stakes}
                        onChange={(e) => setFormData(prev => ({
                          ...prev,
                          context: { ...prev.context, stakes: e.target.value }
                        }))}
                        placeholder={t('admin.scenarioManager.form.stakesPlaceholder')}
                        data-testid="input-stakes"
                        className="min-h-[40px] bg-white whitespace-pre-wrap"
                      />
                    </Field>
                  </FieldGrid>
                </EditorGroup>

                <EditorGroup title={t('admin.contentManagement.scenario.playerRoleTitle')} description={t('admin.contentManagement.scenario.playerRoleDescription')}>
                  <FieldGrid>
                    {([
                      { key: 'position', id: 'position', testId: 'input-position', label: t('admin.scenarioManager.form.playerPosition', 'Player Position'), placeholder: t('admin.scenarioManager.form.playerPositionPlaceholder', 'e.g., Junior Developer') },
                      { key: 'department', id: 'playerDepartment', testId: 'input-player-department', label: t('admin.scenarioManager.form.playerDepartment', 'Player Department'), placeholder: t('admin.scenarioManager.form.playerDepartmentPlaceholder', 'e.g., Development Team') },
                      { key: 'experience', id: 'playerExperience', testId: 'input-player-experience', label: t('admin.scenarioManager.form.playerExperience', 'Player Experience'), placeholder: t('admin.scenarioManager.form.playerExperiencePlaceholder', 'e.g., 6 months') },
                      { key: 'responsibility', id: 'responsibility', testId: 'input-responsibility', label: t('admin.scenarioManager.form.playerResponsibility', 'Responsibility'), placeholder: t('admin.scenarioManager.form.playerResponsibilityPlaceholder', 'e.g., Coordinate with departments') },
                    ] as const).map(f => (
                      <Field key={f.key} label={f.label} htmlFor={f.id}>
                        <Input
                          id={f.id}
                          value={formData.context.playerRole[f.key]}
                          onChange={(e) => setFormData(prev => ({
                            ...prev,
                            context: { ...prev.context, playerRole: { ...prev.context.playerRole, [f.key]: e.target.value } }
                          }))}
                          placeholder={f.placeholder}
                          data-testid={f.testId}
                          className="bg-white"
                        />
                      </Field>
                    ))}
                  </FieldGrid>
                </EditorGroup>

                <AdvancedDisclosure summary={t("admin.contentManagement.scenario.managementUi.constraintsDisclosure")} description={t("admin.contentManagement.scenario.managementUi.constraintsDescription")}>
                  <EditorGroup flat id="section-player-constraints"
                    title={<>{t("admin.contentManagement.scenario.managementUi.constraintsTitle")}<SectionIssueIcon sectionId="section-player-constraints" issuesBySectionId={liveIssuesBySectionId.size > 0 ? liveIssuesBySectionId : issuesBySectionId} /></>}
                    description={t("admin.contentManagement.scenario.managementUi.constraintsDescription")}
                    actions={<AiGenerateButton onClick={handleGeneratePlayerConstraints} loading={isGeneratingPlayerConstraints}
                      disabled={!canGenerateAI || isGeneratingPlayerConstraints || isAnyGenerating}
                      blockedReason={aiBlockedReason({ needsContext: !canGenerateAI, otherRunning: isAnyGenerating && !isGeneratingPlayerConstraints })} />}>
                    <PlayerConstraintsBuilder
                      value={playerConstraintsValue}
                      onChange={setPlayerConstraintsValue}
                    />
                  </EditorGroup>
                  <EditorGroup flat title={t("admin.contentManagement.scenario.managementUi.difficultyTitle")} description={t("admin.contentManagement.scenario.managementUi.difficultyDescription")}>
                    <DifficultyProfileBuilder
                      value={difficultyProfileValue}
                      onChange={setDifficultyProfileValue}
                    />
                  </EditorGroup>
                </AdvancedDisclosure>
              </ScenarioEditorRegion>

              {/* ── 대화 상대 ── */}
              <ScenarioEditorRegion sections="actors" id="section-personas" className="se-stack">
                <div className="se-toolbar">
                  <div className="min-w-0">
                    <p className="se-toolbar-title">
                      {t('admin.scenarioManager.form.personaManagement')}
                      <span className="se-count">{t("admin.contentManagement.scenario.managementUi.actorCount", { count: formData.personas.length })}</span>
                      <SectionIssueIcon sectionId="section-personas" issuesBySectionId={liveIssuesBySectionId.size > 0 ? liveIssuesBySectionId : issuesBySectionId} />
                    </p>
                    <p className="se-toolbar-hint">{t("admin.contentManagement.scenario.managementUi.personaMediaHint")}</p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => {
                      setFormData(prev => ({
                        ...prev,
                        personas: [...prev.personas, {
                          id: '',
                          name: '',
                          gender: 'male',
                          mbti: '',
                          department: '',
                          position: '',
                          experience: '',
                          personaRef: '',
                          stance: '',
                          goal: '',
                          tradeoff: ''
                        }]
                      }));
                    }}
                    size="sm"
                    className="se-primary-action"
                    data-testid="add-persona"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t('admin.scenarioManager.form.addPersona')}
                  </Button>
                </div>

                {invalidCultureActors.size > 0 && (
                  <div role="alert" className="se-alert is-warn">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("admin.contentManagement.scenario.managementUi.cultureRequired", { actors: Array.from(invalidCultureActors).sort((a, b) => a - b).map((i) => i + 1).join(", ") })}</span>
                  </div>
                )}

                {formData.personas.length >= 2 && (
                  <EditorGroup title={t("admin.contentManagement.scenario.managementUi.switchTitle")} description={t("admin.contentManagement.scenario.managementUi.switchDescription")}>
                    <Field label={t("admin.contentManagement.scenario.managementUi.switchMode")} htmlFor="persona-switch-mode" className="se-narrow">
                      <Select
                        value={formData.personaSwitchMode ?? 'replace'}
                        onValueChange={(value: 'replace' | 'join' | 'none') =>
                          setFormData(prev => ({ ...prev, personaSwitchMode: value }))
                        }
                      >
                        <SelectTrigger id="persona-switch-mode" className="bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="replace">
                            <div>
                              <div className="font-medium">{t("admin.contentManagement.scenario.managementUi.replace")}</div>
                              <div className="text-xs text-slate-500">{t("admin.contentManagement.scenario.managementUi.replaceDescription")}</div>
                            </div>
                          </SelectItem>
                          <SelectItem value="join">
                            <div>
                              <div className="font-medium">{t("admin.contentManagement.scenario.managementUi.join")}</div>
                              <div className="text-xs text-slate-500">{t("admin.contentManagement.scenario.managementUi.joinDescription")}</div>
                            </div>
                          </SelectItem>
                          <SelectItem value="none">
                            <div>
                              <div className="font-medium">{t("admin.contentManagement.scenario.managementUi.noSwitch")}</div>
                              <div className="text-xs text-slate-500">{t("admin.contentManagement.scenario.managementUi.noSwitchDescription")}</div>
                            </div>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  </EditorGroup>
                )}

                <div className="se-actor-list">
                  {formData.personas.map((persona, index) => {
                    const template = availablePersonas.find(p => p.id === getScenarioPersonaTemplateId(persona));
                    const updatePersona = (patch: Partial<ScenarioPersona>) => {
                      const newPersonas = [...formData.personas];
                      newPersonas[index] = { ...persona, ...patch };
                      setFormData(prev => ({ ...prev, personas: newPersonas }));
                    };
                    return (
                    <details key={index} id={`scenario-actor-${index}`} open={index === 0 ? true : undefined} className="se-actor">
                      <summary className="se-actor-summary flex-wrap">
                        <span className="se-actor-index" aria-hidden="true">{index + 1}</span>
                        <span className="se-actor-name">
                          {persona.name || t("admin.contentManagement.scenario.managementUi.actorNumber", { number: index + 1 })}
                          <small>{[persona.department, persona.position, persona.mbti].filter(Boolean).join(' · ') || t("admin.contentManagement.scenario.managementUi.profileMissing")}</small>
                        </span>
                        <PersonaMediaPreview persona={template} gender={persona.gender} />
                        {persona.isPrimary && <span className="se-chip is-info">{t("admin.contentManagement.scenario.managementUi.primaryPersona")}</span>}
                        {persona.culture && <span className="se-chip">{t("admin.contentManagement.scenario.managementUi.cultureSettings")}</span>}
                        <ChevronDown className="se-actor-chevron h-4 w-4" aria-hidden="true" />
                      </summary>
                      <div className="se-actor-body">
                        <EditorGroup flat title={t("admin.contentManagement.scenario.managementUi.profile")} description={t("admin.contentManagement.scenario.managementUi.profileDescription")}
                          actions={
                            <Button
                              type="button"
                              onClick={() => {
                                setInvalidCultureActors((current) => {
                                  const adjusted = new Set<number>();
                                  current.forEach((actorIndex) => {
                                    if (actorIndex < index) adjusted.add(actorIndex);
                                    else if (actorIndex > index) adjusted.add(actorIndex - 1);
                                  });
                                  return adjusted;
                                });
                                setFormData(prev => ({
                                  ...prev,
                                  personas: prev.personas.filter((_, i) => i !== index)
                                }));
                              }}
                              variant="ghost"
                              size="sm"
                              className="se-danger-ghost"
                              aria-label={t("admin.contentManagement.scenario.managementUi.removeActor", { number: index + 1 })}
                              data-testid={`remove-persona-${index}`}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                              <span>{t("admin.contentManagement.scenario.managementUi.delete")}</span>
                            </Button>
                          }>
                          <FieldGrid cols={3}>
                            <Field label={t('admin.scenarioManager.form.personaId')} htmlFor={`persona-id-${index}`} required>
                              <Select
                                value={getScenarioPersonaTemplateId(persona)}
                                onValueChange={(selectedId) => {
                                  if (selectedId === '__new_persona__') {
                                    handleSaveAndGoToPersona();
                                    return;
                                  }
                                  const selectedPersona = availablePersonas.find(p => p.id === selectedId);
                                  if (selectedPersona) {
                                    const newPersonas = [...formData.personas];
                                    const actorId = stableActorIdForTemplate(selectedId, persona, formData.personas);
                                    newPersonas[index] = {
                                      ...persona,
                                      id: actorId,
                                      mbti: selectedPersona.mbti.toUpperCase(),
                                      personaRef: selectedId
                                    };
                                    setFormData(prev => ({ ...prev, personas: newPersonas }));
                                  }
                                }}
                              >
                                <SelectTrigger id={`persona-id-${index}`} data-testid={`select-persona-id-${index}`} className="bg-white">
                                  <SelectValue placeholder={t('admin.scenarioManager.form.selectPersona')} />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__new_persona__">
                                    <div className="flex items-center gap-2 font-medium text-[color:var(--editor-sky)]">
                                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('admin.contentManagement.scenario.createPersona')}</span>
                                    </div>
                                  </SelectItem>
                                  {getAvailablePersonasForSlot().length === 0 ? (
                                    <div className="py-2 px-3 text-sm text-slate-500">
                                      {t('admin.scenarioManager.form.noPersonasAvailable')}
                                    </div>
                                  ) : (
                                    getAvailablePersonasForSlot().map((p) => (
                                      <SelectItem key={p.id} value={p.id}>
                                        <div className="flex items-center gap-2">
                                          <PersonaMediaPreview persona={p} gender={persona.gender} compact />
                                          <span className="font-medium">{p.mbti}</span>
                                          <span className="text-xs text-slate-500">({p.id})</span>
                                        </div>
                                      </SelectItem>
                                    ))
                                  )}
                                </SelectContent>
                              </Select>
                            </Field>
                            <Field label={t('admin.scenarioManager.form.personaName', 'Name')} htmlFor={`persona-name-${index}`} required>
                              <Input
                                id={`persona-name-${index}`}
                                value={persona.name}
                                onChange={(e) => updatePersona({ name: e.target.value })}
                                placeholder={t('admin.scenarioManager.form.personaNamePlaceholder')}
                                data-testid={`input-persona-name-${index}`}
                                className="bg-white"
                              />
                            </Field>
                            <Field label={t('admin.scenarioManager.form.personaNameEn')} htmlFor={`persona-name-en-${index}`}>
                              <Input
                                id={`persona-name-en-${index}`}
                                value={(persona as any).nameEn ?? ''}
                                onChange={(e) => updatePersona({ nameEn: e.target.value } as any)}
                                placeholder={t("admin.contentManagement.scenario.managementUi.personaNameEnPlaceholder")}
                                data-testid={`input-persona-name-en-${index}`}
                                className="bg-white"
                              />
                            </Field>
                            <Field label={t('admin.scenarioManager.form.personaGender', 'Gender')} htmlFor={`persona-gender-${index}`} required>
                              <Select
                                value={persona.gender}
                                onValueChange={(value: 'male' | 'female') => updatePersona({ gender: value })}
                              >
                                <SelectTrigger id={`persona-gender-${index}`} data-testid={`select-persona-gender-${index}`} className="bg-white">
                                  <SelectValue placeholder={t('admin.scenarioManager.form.selectGender', 'Select gender')} />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="male">{t('admin.personaManager.male')}</SelectItem>
                                  <SelectItem value="female">{t('admin.personaManager.female')}</SelectItem>
                                </SelectContent>
                              </Select>
                            </Field>
                            <Field label={t('admin.scenarioManager.form.personaDepartment')} htmlFor={`persona-department-${index}`} required>
                              <Input
                                id={`persona-department-${index}`}
                                value={persona.department}
                                onChange={(e) => updatePersona({ department: e.target.value })}
                                placeholder={t('admin.scenarioManager.form.personaDepartmentPlaceholder')}
                                data-testid={`input-persona-department-${index}`}
                                className="bg-white"
                              />
                            </Field>
                            <Field label={t('admin.scenarioManager.form.personaPosition')} htmlFor={`persona-position-${index}`} required>
                              <Input
                                id={`persona-position-${index}`}
                                value={persona.position}
                                onChange={(e) => updatePersona({ position: e.target.value })}
                                placeholder={t('admin.scenarioManager.form.personaPositionPlaceholder')}
                                data-testid={`input-persona-position-${index}`}
                                className="bg-white"
                              />
                            </Field>
                            <Field label={t('admin.scenarioManager.form.personaExperience', 'Experience')} htmlFor={`persona-experience-${index}`}>
                              <Input
                                id={`persona-experience-${index}`}
                                value={persona.experience}
                                onChange={(e) => updatePersona({ experience: e.target.value })}
                                placeholder={t('admin.scenarioManager.form.personaExperiencePlaceholder', 'e.g., 8 years, junior, 5 years')}
                                data-testid={`input-persona-experience-${index}`}
                                className="bg-white"
                              />
                            </Field>
                          </FieldGrid>
                        </EditorGroup>

                        <EditorGroup flat title={t("admin.contentManagement.scenario.managementUi.conversationPosition")} description={t("admin.contentManagement.scenario.managementUi.conversationPositionDescription")}>
                          <Field label={t('admin.scenarioManager.form.personaStance')} htmlFor={`persona-stance-${index}`} required>
                            <AutoResizeTextarea
                              id={`persona-stance-${index}`}
                              value={persona.stance}
                              onChange={(e) => updatePersona({ stance: e.target.value })}
                              placeholder={t('admin.scenarioManager.form.personaStancePlaceholder')}
                              data-testid={`input-persona-stance-${index}`}
                              className="bg-white whitespace-pre-wrap"
                            />
                          </Field>
                          <FieldGrid>
                            <Field label={t('admin.scenarioManager.form.personaGoal')} htmlFor={`persona-goal-${index}`} required>
                              <AutoResizeTextarea
                                id={`persona-goal-${index}`}
                                value={persona.goal}
                                onChange={(e) => updatePersona({ goal: e.target.value })}
                                placeholder={t('admin.scenarioManager.form.personaGoalPlaceholder')}
                                data-testid={`input-persona-goal-${index}`}
                                className="bg-white whitespace-pre-wrap"
                              />
                            </Field>
                            <Field label={t('admin.scenarioManager.form.personaTradeoff')} htmlFor={`persona-tradeoff-${index}`} optional>
                              <AutoResizeTextarea
                                id={`persona-tradeoff-${index}`}
                                value={persona.tradeoff}
                                onChange={(e) => updatePersona({ tradeoff: e.target.value })}
                                placeholder={t('admin.scenarioManager.form.personaTradeoffPlaceholder')}
                                data-testid={`input-persona-tradeoff-${index}`}
                                className="bg-white whitespace-pre-wrap"
                              />
                            </Field>
                          </FieldGrid>
                        </EditorGroup>

                        <AdvancedDisclosure summary={t("admin.contentManagement.scenario.managementUi.appearanceVoice")} description={t("admin.contentManagement.scenario.managementUi.appearanceVoiceDescription")}>
                          <label htmlFor={`persona-isprimary-${index}`} className="se-check">
                            <input
                              type="checkbox"
                              id={`persona-isprimary-${index}`}
                              checked={!!persona.isPrimary}
                              onChange={(e) => {
                                const newPersonas = [...formData.personas];
                                if (e.target.checked) {
                                  newPersonas.forEach((p, i) => {
                                    newPersonas[i] = { ...p, isPrimary: i === index };
                                  });
                                } else {
                                  const otherPrimaryExists = newPersonas.some((p, i) => i !== index && !!p.isPrimary);
                                  if (otherPrimaryExists) {
                                    newPersonas[index] = { ...persona, isPrimary: false };
                                  }
                                }
                                setFormData(prev => ({ ...prev, personas: newPersonas }));
                              }}
                            />
                            <span><strong>{t("admin.contentManagement.scenario.managementUi.primarySpeaker")}</strong><small>{t("admin.contentManagement.scenario.managementUi.primarySpeakerDescription")}</small></span>
                          </label>
                          <FieldGrid>
                            <Field label={t("admin.contentManagement.scenario.managementUi.voiceId")} htmlFor={`persona-voiceid-${index}`} optional hint={t("admin.contentManagement.scenario.managementUi.voiceIdHint")}>
                              <Input
                                id={`persona-voiceid-${index}`}
                                value={persona.voiceId ?? ''}
                                onChange={(e) => updatePersona({ voiceId: e.target.value })}
                                placeholder="voice id"
                                className="bg-white font-mono text-sm"
                              />
                            </Field>
                            <Field label={t("admin.contentManagement.scenario.managementUi.entryLine")} htmlFor={`persona-entryline-${index}`} optional hint={t("admin.contentManagement.scenario.managementUi.entryLineHint")}>
                              <Input
                                id={`persona-entryline-${index}`}
                                value={persona.entryLine ?? ''}
                                onChange={(e) => updatePersona({ entryLine: e.target.value })}
                                placeholder={t("admin.contentManagement.scenario.managementUi.entryLinePlaceholder")}
                                className="bg-white"
                              />
                            </Field>
                          </FieldGrid>
                          <Field label={t("admin.contentManagement.scenario.managementUi.triggerExpressions")} htmlFor={`persona-triggerhints-${index}`} optional hint={t("admin.contentManagement.scenario.managementUi.triggerExpressionsHint")}>
                            <AutoResizeTextarea
                              id={`persona-triggerhints-${index}`}
                              value={(persona.triggerHints ?? []).join('\n')}
                              onChange={(e) => {
                                const hints = e.target.value.split('\n').map((s: string) => s.trim()).filter(Boolean);
                                updatePersona({ triggerHints: hints });
                              }}
                              placeholder={t("admin.contentManagement.scenario.managementUi.triggerHintsPlaceholder")}
                              className="bg-white whitespace-pre-wrap text-sm"
                            />
                          </Field>
                        </AdvancedDisclosure>

                        <AdvancedDisclosure summary={t("admin.contentManagement.scenario.managementUi.reactions")} description={t("admin.contentManagement.scenario.managementUi.reactionsDescription")}>
                          <div className="se-inline-actions">
                            <p className="se-field-hint">{t("admin.contentManagement.scenario.managementUi.draftHint")}</p>
                            <AiGenerateButton
                              onClick={() => handleGenerateNpcBehaviorHarness(index)}
                              loading={!!isGeneratingNpcBehaviorHarness[index]}
                              disabled={!canGenerateAI || !!isGeneratingNpcBehaviorHarness[index] || isAnyGenerating}
                              blockedReason={aiBlockedReason({ needsContext: !canGenerateAI, otherRunning: isAnyGenerating && !isGeneratingNpcBehaviorHarness[index] })}
                            />
                          </div>
                          <NpcBehaviorHarnessBuilder
                            value={persona.npcBehaviorHarness}
                            onChange={(updated: NpcBehaviorHarness | null) => updatePersona({ npcBehaviorHarness: updated ?? undefined })}
                          />
                        </AdvancedDisclosure>

                        <ActorCultureEditor
                          key={`${editingScenario?.id ?? 'new'}-${persona.id || index}-${index}`}
                          actorKey={`${editingScenario?.id ?? 'new'}-${persona.id || index}-${index}`}
                          value={persona.culture}
                          onValidityChange={(incomplete) => {
                            setInvalidCultureActors((current) => {
                              const next = new Set(current);
                              if (incomplete) next.add(index);
                              else next.delete(index);
                              return next;
                            });
                          }}
                          onChange={(culture) => updatePersona({ culture })}
                        />
                      </div>
                    </details>
                    );
                  })}

                  {formData.personas.length === 0 && (
                    <div className="se-empty">
                      <UserX className="h-6 w-6" aria-hidden="true" />
                      <p className="se-empty-title">{t('admin.contentManagement.scenario.noConversationPartners')}</p>
                      <p>{t('admin.scenarioManager.form.personaRequired')}</p>
                    </div>
                  )}
                </div>

                <EditorGroup title={t("admin.contentManagement.scenario.managementUi.avatarDisplay")} description={t("admin.contentManagement.scenario.managementUi.avatarPolicyDescription")}>
                  <ScenarioLiveAvatarPolicy key={editingScenario?.id ?? "new"} scenarioId={editingScenario?.id} />
                  {canManageVideoAvatar && (
                    <ToggleRow
                      id="useVideoAvatar"
                      label={t("admin.contentManagement.scenario.managementUi.useVideoClips")}
                      description={formData.useVideoAvatar ? t("admin.contentManagement.scenario.managementUi.videoAvatarOn") : t("admin.contentManagement.scenario.managementUi.videoAvatarOff")}
                      checked={formData.useVideoAvatar || false}
                      onCheckedChange={(checked) => setFormData(prev => ({ ...prev, useVideoAvatar: checked }))}
                    />
                  )}
                </EditorGroup>
              </ScenarioEditorRegion>

              {/* ── 학습 목표와 성공 기준 ── */}
              <ScenarioEditorRegion sections="goals" id="section-success-criteria" className="se-stack">
                <EditorGroup title={<>{t("admin.contentManagement.scenario.managementUi.learningObjectives")}<SectionIssueIcon sectionId="section-success-criteria" issuesBySectionId={liveIssuesBySectionId.size > 0 ? liveIssuesBySectionId : issuesBySectionId} /></>}
                  description={t("admin.contentManagement.scenario.managementUi.learningObjectivesDescription")}>
                  <Field label={t('admin.scenarioManager.form.objectiveType')} htmlFor="objectiveType" className="se-narrow">
                    <Select
                      value={formData.objectiveType || ''}
                      onValueChange={(value) => setFormData(prev => ({ ...prev, objectiveType: value }))}
                    >
                      <SelectTrigger id="objectiveType" className="bg-white">
                        <SelectValue placeholder={t('admin.scenarioManager.form.selectObjectiveType')} />
                      </SelectTrigger>
                      <SelectContent>
                        {OBJECTIVE_TYPES.map(([value], index) => <SelectItem key={value} value={value}>{t(`admin.contentManagement.scenario.managementUi.objectiveTypeLabels.${index}`)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={t('admin.scenarioManager.form.objectives')} htmlFor="objectives" hint={t("admin.contentManagement.scenario.managementUi.objectivesHint")}>
                    <AutoResizeTextarea
                      id="objectives"
                      value={formData.objectives.join('\n')}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        objectives: e.target.value.split('\n').filter(obj => obj.trim())
                      }))}
                      placeholder={t("admin.contentManagement.scenario.managementUi.objectivesPlaceholder")}
                      className="min-h-[100px] bg-white whitespace-pre-wrap"
                      data-testid="textarea-objectives"
                    />
                  </Field>
                </EditorGroup>

                <EditorGroup title={t("admin.contentManagement.scenario.managementUi.successCriteria")} description={t("admin.contentManagement.scenario.managementUi.successCriteriaDescription")}>
                  <ol className="se-tiers">
                    {([
                      { key: 'optimal', label: t('admin.scenarioManager.form.optimal'), placeholder: t('admin.scenarioManager.form.optimalPlaceholder') },
                      { key: 'good', label: t('admin.scenarioManager.form.good'), placeholder: t('admin.scenarioManager.form.goodPlaceholder') },
                      { key: 'acceptable', label: t('admin.scenarioManager.form.acceptable'), placeholder: t('admin.scenarioManager.form.acceptablePlaceholder') },
                      { key: 'failure', label: t('admin.scenarioManager.form.failure'), placeholder: t('admin.scenarioManager.form.failurePlaceholder') },
                    ] as const).map(tier => (
                      <li key={tier.key} className="se-tier" data-tier={tier.key}>
                        <Field label={tier.label} htmlFor={tier.key}>
                          <AutoResizeTextarea
                            id={tier.key}
                            value={formData.successCriteria[tier.key]}
                            onChange={(e) => setFormData(prev => ({
                              ...prev,
                              successCriteria: { ...prev.successCriteria, [tier.key]: e.target.value }
                            }))}
                            placeholder={tier.placeholder}
                            className="min-h-[44px] bg-white whitespace-pre-wrap"
                            data-testid={`textarea-${tier.key}`}
                          />
                        </Field>
                      </li>
                    ))}
                  </ol>
                </EditorGroup>
              </ScenarioEditorRegion>

              {/* ── 대화 흐름 ── */}
              <ScenarioEditorRegion sections="flow" className="se-stack">
                <EditorGroup id="section-flow-graph"
                  title={<>{t("admin.contentManagement.scenario.managementUi.conversationStages")}<SectionIssueIcon sectionId="section-flow-graph" issuesBySectionId={liveIssuesBySectionId.size > 0 ? liveIssuesBySectionId : issuesBySectionId} /></>}
                  description={t("admin.contentManagement.scenario.managementUi.conversationStagesDescription")}>
                  <FlowGraphBuilder
                    focused
                    key={`fg-${builderKey}`}
                    defaultValue={flowGraphValue}
                    onChange={setFlowGraphValue}
                  />
                </EditorGroup>

                <AdvancedDisclosure summary={t("admin.contentManagement.scenario.managementUi.autoSwitchEnd")} description={t("admin.contentManagement.scenario.managementUi.autoSwitchEndDescription")}>
                  <EditorGroup flat id="section-persona-switch"
                    title={<>{t("admin.contentManagement.scenario.managementUi.autoSwitch")}<SectionIssueIcon sectionId="section-persona-switch" issuesBySectionId={liveIssuesBySectionId.size > 0 ? liveIssuesBySectionId : issuesBySectionId} /></>}
                    description={t("admin.contentManagement.scenario.managementUi.autoSwitchDescription")}>
                    <PersonaSwitchRulesBuilder
                      key={`psr-${builderKey}`}
                      defaultValue={personaSwitchRulesValue}
                      onChange={setPersonaSwitchRulesValue}
                      personaCount={Math.max(2, formData.personas.length)}
                    />
                  </EditorGroup>
                  <EditorGroup flat title={t("admin.contentManagement.scenario.managementUi.endConditions")} description={t("admin.contentManagement.scenario.managementUi.endConditionsDescription")}>
                    <TerminationRulesBuilder
                      key={`tr-${builderKey}`}
                      defaultValue={terminationRulesValue}
                      onChange={setTerminationRulesValue}
                    />
                  </EditorGroup>
                </AdvancedDisclosure>

                <AdvancedDisclosure summary={t("admin.contentManagement.scenario.managementUi.simulationPolicy")} description={t("admin.contentManagement.scenario.managementUi.simulationPolicyDescription")}>
              <div id="section-simulation-harness" className="se-stack">
                <ToggleRow
                  id="harness-enabled"
                  label={<>{t("admin.contentManagement.scenario.managementUi.useScenarioPolicy")}<SectionIssueIcon sectionId="section-simulation-harness" issuesBySectionId={liveIssuesBySectionId.size > 0 ? liveIssuesBySectionId : issuesBySectionId} /></>}
                  description={harnessEnabled ? t("admin.contentManagement.scenario.managementUi.harness.enabledDescription") : t("admin.contentManagement.scenario.managementUi.harness.disabledDescription")}
                  checked={harnessEnabled}
                  onCheckedChange={setHarnessEnabled}
                />

                {harnessEnabled && (
                  <div className="space-y-4">
                    {/* Affective Axes */}
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1 block">{t("admin.contentManagement.scenario.managementUi.harness.axes")}</Label>
                      <Input
                        value={harnessAffectiveAxes}
                        onChange={e => setHarnessAffectiveAxes(e.target.value)}
                        placeholder="affective.intensity,relational.trust,cognitive.confusion,motivational.interest"
                        className="text-xs h-8"
                      />
                      <p className="text-xs text-slate-400 mt-0.5">{t("admin.contentManagement.scenario.managementUi.harness.axesHelp", { axes: "affective.intensity, relational.trust, cognitive.confusion, motivational.interest" })}</p>
                    </div>

                    {/* Emotion Tool Limits */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">{t("admin.contentManagement.scenario.managementUi.harness.maxCalls")}</Label>
                        <Input
                          type="number"
                          min={1} max={10}
                          value={harnessMaxCallsPerTurn}
                          onChange={e => setHarnessMaxCallsPerTurn(e.target.value)}
                          className="text-xs h-8"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">{t("admin.contentManagement.scenario.managementUi.harness.maxDelta")}</Label>
                        <Input
                          type="number"
                          min={1} max={100}
                          value={harnessMaxDeltaPerCall}
                          onChange={e => setHarnessMaxDeltaPerCall(e.target.value)}
                          className="text-xs h-8"
                        />
                      </div>
                    </div>

                    {/* Allowed Incident Types */}
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1 block">{t("admin.contentManagement.scenario.managementUi.harness.allowedTypes")}</Label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-1 gap-x-3">
                        {HARNESS_ALL_INCIDENT_TYPES.map(type => (
                          <label key={type} className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={harnessAllowedTypes.includes(type)}
                              onChange={e => {
                                if (e.target.checked) {
                                  setHarnessAllowedTypes(prev => [...prev, type]);
                                } else {
                                  setHarnessAllowedTypes(prev => prev.filter(t => t !== type));
                                }
                              }}
                              className="h-3.5 w-3.5 accent-blue-600"
                            />
                            {t(`admin.contentManagement.scenario.managementUi.harness.incidentTypes.${type}`)}
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Cooldowns */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">{t("admin.contentManagement.scenario.managementUi.harness.globalCooldown")}</Label>
                        <Input
                          type="number" min={0}
                          value={harnessGlobalCooldownSec}
                          onChange={e => setHarnessGlobalCooldownSec(e.target.value)}
                          className="text-xs h-8"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-slate-700 mb-1 block">{t("admin.contentManagement.scenario.managementUi.harness.perTypeCooldown")}</Label>
                        <Input
                          type="number" min={0}
                          value={harnessPerTypeCooldownSec}
                          onChange={e => setHarnessPerTypeCooldownSec(e.target.value)}
                          className="text-xs h-8"
                        />
                      </div>
                    </div>

                    {/* State Updates Enabled */}
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={harnessStateUpdatesEnabled}
                        onChange={e => setHarnessStateUpdatesEnabled(e.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                      />
                      <Label className="text-xs font-semibold text-slate-700 cursor-pointer">{t("admin.contentManagement.scenario.managementUi.harness.stateUpdates")}</Label>
                    </div>

                    {/* Preferred Signals */}
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1 block">{t("admin.contentManagement.scenario.managementUi.harness.preferredSignals")}</Label>
                      {harnessPreferredSignals.map((sig, idx) => (
                        <div key={idx} className="flex gap-2 mb-1">
                          <Input
                            placeholder={t("admin.contentManagement.scenario.managementUi.harness.signalKeyPlaceholder")}
                            value={sig.key}
                            onChange={e => setHarnessPreferredSignals(prev => prev.map((s, i) => i === idx ? { ...s, key: e.target.value } : s))}
                            className="text-xs h-7 flex-1"
                          />
                          <Input
                            placeholder={t("admin.contentManagement.scenario.managementUi.harness.signalValuePlaceholder")}
                            value={sig.value}
                            onChange={e => setHarnessPreferredSignals(prev => prev.map((s, i) => i === idx ? { ...s, value: e.target.value } : s))}
                            className="text-xs h-7 flex-1"
                          />
                          <button type="button" onClick={() => setHarnessPreferredSignals(prev => prev.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-red-500 text-xs px-1" aria-label={t("admin.contentManagement.scenario.managementUi.harness.removeSignal")}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setHarnessPreferredSignals(prev => [...prev, { key: '', value: '' }])}
                        className="text-xs text-blue-600 hover:text-blue-800 mt-1"
                      >{t("admin.contentManagement.scenario.managementUi.harness.addSignal")}</button>
                    </div>

                    {/* Effective Settings Live Preview — editable inline (structured mode) */}
                    {!harnessShowRaw && harnessEffective?.valid && (
                      <div className="pt-2 border-t border-slate-100">
                        <p className="text-xs font-semibold text-slate-500 mb-1.5 uppercase tracking-wide">{t("admin.contentManagement.scenario.managementUi.harness.effectivePreview")} <span className="normal-case font-normal text-blue-500">{t("admin.contentManagement.scenario.managementUi.harness.editable")}</span></p>
                        <div className="bg-slate-50 rounded-md p-3 text-xs space-y-2.5 text-slate-700">

                          {/* Affective Axes — removable chips + add input */}
                          <div>
                            <span className="font-medium text-slate-500 block mb-1">{t("admin.contentManagement.scenario.managementUi.harness.axesLabel")}</span>
                            <div className="flex gap-1 flex-wrap items-center">
                              {harnessEffective.affectiveAxes!.map(e => (
                                <span key={e} className="inline-flex items-center gap-0.5 bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded">
                                  {e}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const updated = harnessEffective.affectiveAxes!.filter(x => x !== e);
                                      setHarnessAffectiveAxes(updated.join(','));
                                    }}
                                    className="ml-0.5 text-blue-400 hover:text-red-500 leading-none"
                                    title={t("admin.contentManagement.scenario.managementUi.harness.remove")}
                                  >×</button>
                                </span>
                              ))}
                              <input
                                type="text"
                                value={previewEmotionInput}
                                onChange={e => setPreviewEmotionInput(e.target.value)}
                                onKeyDown={e => {
                                  if ((e.key === 'Enter' || e.key === ',') && previewEmotionInput.trim()) {
                                    e.preventDefault();
                                    const name = previewEmotionInput.trim().replace(/,/g, '');
                                    if (name && !harnessEffective.affectiveAxes!.includes(name)) {
                                      setHarnessAffectiveAxes([...harnessEffective.affectiveAxes!, name].join(','));
                                    }
                                    setPreviewEmotionInput('');
                                  }
                                }}
                                placeholder={t("admin.contentManagement.scenario.managementUi.harness.add")}
                                className="border border-dashed border-slate-300 rounded px-1.5 py-0.5 text-xs w-20 focus:outline-none focus:border-blue-400 bg-white"
                              />
                            </div>
                          </div>

                          {/* Numeric fields row */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                            <label className="flex items-center gap-2">
                              <span className="font-medium text-slate-500 shrink-0">{t("admin.contentManagement.scenario.managementUi.harness.maxCallsLabel")}</span>
                              <input
                                type="number"
                                min={1} max={20}
                                value={harnessMaxCallsPerTurn}
                                onChange={e => setHarnessMaxCallsPerTurn(e.target.value)}
                                className="w-14 border border-slate-300 rounded px-1.5 py-0.5 text-xs focus:outline-none focus:border-blue-400 bg-white"
                              />
                            </label>
                            <label className="flex items-center gap-2">
                              <span className="font-medium text-slate-500 shrink-0">{t("admin.contentManagement.scenario.managementUi.harness.maxDeltaLabel")}</span>
                              <input
                                type="number"
                                min={1} max={100}
                                value={harnessMaxDeltaPerCall}
                                onChange={e => setHarnessMaxDeltaPerCall(e.target.value)}
                                className="w-14 border border-slate-300 rounded px-1.5 py-0.5 text-xs focus:outline-none focus:border-blue-400 bg-white"
                              />
                            </label>
                            <label className="flex items-center gap-2">
                              <span className="font-medium text-slate-500 shrink-0">{t("admin.contentManagement.scenario.managementUi.harness.globalCooldownLabel")}</span>
                              <input
                                type="number"
                                min={0}
                                value={harnessGlobalCooldownSec}
                                onChange={e => setHarnessGlobalCooldownSec(e.target.value)}
                                className="w-16 border border-slate-300 rounded px-1.5 py-0.5 text-xs focus:outline-none focus:border-blue-400 bg-white"
                              />
                              <span className="text-slate-400">{t("admin.contentManagement.scenario.managementUi.harness.seconds")}</span>
                            </label>
                            <label className="flex items-center gap-2">
                              <span className="font-medium text-slate-500 shrink-0">{t("admin.contentManagement.scenario.managementUi.harness.perTypeCooldownLabel")}</span>
                              <input
                                type="number"
                                min={0}
                                value={harnessPerTypeCooldownSec}
                                onChange={e => setHarnessPerTypeCooldownSec(e.target.value)}
                                className="w-16 border border-slate-300 rounded px-1.5 py-0.5 text-xs focus:outline-none focus:border-blue-400 bg-white"
                              />
                              <span className="text-slate-400">{t("admin.contentManagement.scenario.managementUi.harness.seconds")}</span>
                            </label>
                          </div>

                          {/* State updates toggle */}
                          <label className="flex items-center gap-2 cursor-pointer select-none">
                            <span className="font-medium text-slate-500">{t("admin.contentManagement.scenario.managementUi.harness.stateUpdatesLabel")}</span>
                            <input
                              type="checkbox"
                              checked={harnessStateUpdatesEnabled}
                              onChange={e => setHarnessStateUpdatesEnabled(e.target.checked)}
                              className="h-3.5 w-3.5 accent-blue-600"
                            />
                            <span className={harnessStateUpdatesEnabled ? 'text-green-600' : 'text-slate-400'}>
                              {harnessStateUpdatesEnabled ? t("admin.contentManagement.scenario.managementUi.harness.allowed") : t("admin.contentManagement.scenario.managementUi.harness.notAllowed")}
                            </span>
                          </label>

                          {/* Allowed incident types — toggleable chips */}
                          <div>
                            <span className="font-medium text-slate-500 block mb-1">{t("admin.contentManagement.scenario.managementUi.harness.allowedEvents", { count: harnessAllowedTypes.length })}</span>
                            <div className="flex flex-wrap gap-1">
                              {HARNESS_ALL_INCIDENT_TYPES.map(type => {
                                const active = harnessAllowedTypes.includes(type);
                                return (
                                  <button
                                    key={type}
                                    type="button"
                                    onClick={() => {
                                      if (active) {
                                        setHarnessAllowedTypes(prev => prev.filter(t => t !== type));
                                      } else {
                                        setHarnessAllowedTypes(prev => [...prev, type]);
                                      }
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[11px] border transition-colors ${
                                      active
                                        ? 'bg-indigo-100 text-indigo-700 border-indigo-300 hover:bg-indigo-200'
                                        : 'bg-white text-slate-400 border-slate-200 hover:border-slate-400 hover:text-slate-600'
                                    }`}
                                  >
                                    {t(`admin.contentManagement.scenario.managementUi.harness.incidentTypes.${type}`)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Preferred signals (read-only display — edited above) */}
                          {Object.keys(harnessEffective.preferredSignals!).length > 0 && (
                            <div>
                              <span className="font-medium text-slate-500">{t("admin.contentManagement.scenario.managementUi.harness.preferredSignalsLabel")}</span>{" "}
                              {Object.entries(harnessEffective.preferredSignals!).map(([k, v]) => (
                                <span key={k} className="mr-1.5"><span className="font-mono text-blue-600">{k}</span>: {v}</span>
                              ))}
                            </div>
                          )}
                        </div>
                        {harnessWarnings.length > 0 && (
                          <div className="mt-2 rounded-md bg-amber-50 border border-amber-200 px-3 py-2 space-y-1">
                            {harnessWarnings.map((w, i) => (
                              <p key={i} className="text-xs text-amber-700 flex items-start gap-1.5">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                                <span>{w}</span>
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Raw JSON fallback toggle */}
                    <div className="pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          if (!harnessShowRaw) {
                            const affectiveAxes = harnessAffectiveAxes.split(',').map(s => s.trim()).filter(Boolean);
                            const preferredSignals: Record<string, string> = {};
                            harnessPreferredSignals.forEach(({ key, value }) => { if (key.trim()) preferredSignals[key.trim()] = value; });
                            const built: any = { affectiveAxes, toolPolicy: {
                              npcAffectiveStateDelta: { maxCallsPerTurn: parseInt(harnessMaxCallsPerTurn) || 2, maxDeltaPerCall: parseInt(harnessMaxDeltaPerCall) || 30 },
                              triggerIncident: { allowedTypes: harnessAllowedTypes, cooldownOverride: { globalCooldownSec: parseInt(harnessGlobalCooldownSec) || 60, perTypeCooldownSec: parseInt(harnessPerTypeCooldownSec) || 120 } },
                              updateScenarioState: { enabled: harnessStateUpdatesEnabled },
                            }};
                            if (Object.keys(preferredSignals).length > 0) built.preferredSignals = preferredSignals;
                            setHarnessRawJson(JSON.stringify(built, null, 2));
                          }
                          setHarnessShowRaw(v => !v);
                        }}
                        className="text-xs text-slate-500 hover:text-slate-700 underline"
                      >{harnessShowRaw ? t("admin.contentManagement.scenario.managementUi.harness.rawBack") : t("admin.contentManagement.scenario.managementUi.harness.rawEdit")}</button>
                      {harnessShowRaw && (
                        <div className="mt-2 flex gap-3 items-start">
                          <div className="flex-1 min-w-0">
                            <Textarea
                              value={harnessRawJson}
                              onChange={e => { setHarnessRawJson(e.target.value); setHarnessRawJsonError(''); }}
                              rows={10}
                              className={`bg-white font-mono text-xs ${harnessRawJsonError ? 'border-red-400' : ''}`}
                            />
                            {harnessRawJsonError && <p className="text-xs text-red-500 mt-1">{harnessRawJsonError}</p>}
                          </div>
                          {/* Live preview panel for raw JSON mode */}
                          <div className="w-56 shrink-0 bg-slate-50 rounded-md p-3 text-xs border border-slate-200">
                            <p className="font-semibold text-slate-500 mb-2 uppercase tracking-wide text-[10px]">{t("admin.contentManagement.scenario.managementUi.harness.livePreview")}</p>
                            {!harnessEffective?.valid ? (
                              <div className="space-y-1">
                                {'parseError' in (harnessEffective ?? {}) && (
                                  <p className="text-red-500 font-medium">{t("admin.contentManagement.scenario.managementUi.rawJsonInvalid")}</p>
                                )}
                                {harnessEffective && !('parseError' in harnessEffective) && Object.entries(harnessEffective.fieldErrors ?? {}).length > 0 && (
                                  <div>
                                    <p className="text-red-500 font-medium mb-1">{t("admin.contentManagement.scenario.managementUi.harness.schemaError")}</p>
                                    {Object.entries(harnessEffective.fieldErrors!).map(([path]) => (
                                      <p key={path} className="text-red-400"><span className="font-mono">{path || '(root)'}</span>: {t("admin.contentManagement.scenario.managementUi.schemaValidationFailure")}</p>
                                    ))}
                                  </div>
                                )}
                                {!harnessEffective && <p className="text-slate-400 italic">{t("admin.contentManagement.scenario.managementUi.harness.enterJson")}</p>}
                              </div>
                            ) : (
                              <div className="space-y-2 text-slate-700">
                                {harnessEffective.usingDefaults && (
                                   <p className="text-amber-600 text-[10px]">{t("admin.contentManagement.scenario.managementUi.harness.usingDefaults")}</p>
                                )}
                                {harnessWarnings.length > 0 && (
                                  <div className="rounded bg-amber-50 border border-amber-200 px-2 py-1.5 space-y-1">
                                    {harnessWarnings.map((w, i) => (
                                      <p key={i} className="text-[10px] text-amber-700 flex items-start gap-1">
                                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        <span>{w}</span>
                                      </p>
                                    ))}
                                  </div>
                                )}
                                <div>
                                  <p className="text-slate-400 text-[10px] mb-0.5">{t("admin.contentManagement.scenario.managementUi.harness.effectiveAxes")}</p>
                                  <div className="flex flex-wrap gap-0.5">
                                    {harnessEffective.affectiveAxes!.map(e => (
                                      <span key={e} className="bg-blue-100 text-blue-700 px-1 py-0.5 rounded text-[10px]">{e}</span>
                                    ))}
                                  </div>
                                </div>
                                <div>
                                  <p className="text-slate-400 text-[10px] mb-0.5">{t("admin.contentManagement.scenario.managementUi.harness.toolPolicy")}</p>
                                  <p>{t("admin.contentManagement.scenario.managementUi.harness.callsPerTurn")} <span className="font-semibold">{harnessEffective.maxCallsPerTurn}</span></p>
                                  <p>{t("admin.contentManagement.scenario.managementUi.harness.deltaPerCall")} <span className="font-semibold">{harnessEffective.maxDeltaPerCall}</span></p>
                                  <p>{t("admin.contentManagement.scenario.managementUi.harness.globalCooldownPreview")} <span className="font-semibold">{harnessEffective.globalCooldownSec}s</span></p>
                                  <p>{t("admin.contentManagement.scenario.managementUi.harness.typeCooldownPreview")} <span className="font-semibold">{harnessEffective.perTypeCooldownSec}s</span></p>
                                  <p>{t("admin.contentManagement.scenario.managementUi.harness.stateUpdatesLabel")} <span className={`font-semibold ${harnessEffective.stateUpdatesEnabled ? 'text-green-600' : 'text-slate-400'}`}>{harnessEffective.stateUpdatesEnabled ? t("admin.contentManagement.scenario.managementUi.harness.enabled") : t("admin.contentManagement.scenario.managementUi.harness.disabled")}</span></p>
                                </div>
                                <div>
                                  <p className="text-slate-400 text-[10px] mb-0.5">{t("admin.contentManagement.scenario.managementUi.harness.allowedEvents", { count: harnessEffective.allowedTypes!.length })}</p>
                                  <p className="text-slate-600 leading-relaxed">{harnessEffective.allowedTypes!.map(type => t(`admin.contentManagement.scenario.managementUi.harness.incidentTypes.${type}`)).join(", ") || t("admin.contentManagement.scenario.managementUi.harness.none")}</p>
                                </div>
                                {Object.keys(harnessEffective.preferredSignals!).length > 0 && (
                                  <div>
                                    <p className="text-slate-400 text-[10px] mb-0.5">{t("admin.contentManagement.scenario.managementUi.harness.preferredSignalsLabel")}</p>
                                    {Object.entries(harnessEffective.preferredSignals!).map(([k, v]) => (
                                      <p key={k}><span className="font-mono text-blue-600">{k}</span>: {v}</p>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
                </AdvancedDisclosure>
              </ScenarioEditorRegion>

              {/* ── 평가 방식 ── */}
              <ScenarioEditorRegion sections="assessment" className="se-stack">
                <EditorGroup title={t('admin.scenarioManager.form.evaluationCriteria')} description={t('admin.scenarioManager.form.evaluationCriteriaHelp')}>
                  <Field label={t("admin.contentManagement.scenario.managementUi.assessmentSet")} htmlFor="evaluationCriteria" className="se-narrow">
                    <Select
                      value={formData.evaluationCriteriaSetId || 'default'}
                      onValueChange={(val) => setFormData(prev => ({ ...prev, evaluationCriteriaSetId: val === 'default' ? '' : val }))}
                    >
                      <SelectTrigger
                        id="evaluationCriteria"
                        className="bg-white"
                        data-testid="select-evaluation-criteria"
                      >
                        <SelectValue placeholder={t('admin.scenarioManager.form.selectEvaluationCriteria')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="default">{t('admin.scenarioManager.form.defaultCriteria', 'Use default criteria')}</SelectItem>
                        {evaluationCriteriaSets?.map(criteria => (
                          <SelectItem key={criteria.id} value={criteria.id} data-testid={`criteria-option-${criteria.id}`}>
                            {criteria.name} {criteria.isDefault && `(${t('common.default', 'Default')})`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <ScenarioCriteriaPreview criteriaSetId={formData.evaluationCriteriaSetId} />
                </EditorGroup>

                <ConversationLengthGroup
                  difficulty={formData.difficulty}
                  targetDurationMinutes={formData.targetDurationMinutes}
                  targetTurns={formData.targetTurns}
                  minValidTurns={formData.minValidTurns}
                  onChange={(patch) => setFormData(prev => ({ ...prev, ...patch }))}
                />

                <EditorGroup id="section-evaluation"
                  title={<>{t("admin.contentManagement.scenario.managementUi.assessmentDetails")}<SectionIssueIcon sectionId="section-evaluation" issuesBySectionId={liveIssuesBySectionId.size > 0 ? liveIssuesBySectionId : issuesBySectionId} /></>}
                  description={t("admin.contentManagement.scenario.managementUi.assessmentDetailsDescription")}
                  actions={<AiGenerateButton onClick={handleGenerateEvaluationHarness} loading={isGeneratingEvaluationHarness}
                    disabled={!canGenerateAI || isGeneratingEvaluationHarness || isAnyGenerating}
                    blockedReason={aiBlockedReason({ needsContext: !canGenerateAI, otherRunning: isAnyGenerating && !isGeneratingEvaluationHarness })} />}>
                  <EvaluationHarnessBuilder
                    key={`eh-${builderKey}`}
                    defaultValue={evaluationHarnessValue}
                    onChange={setEvaluationHarnessValue}
                  />
                </EditorGroup>

                <AdvancedDisclosure summary={t("admin.contentManagement.scenario.managementUi.analyticsGroups")} description={t("admin.contentManagement.scenario.managementUi.analyticsDescription")}>
                  <Field label={t("admin.contentManagement.scenario.managementUi.trackedMetrics")}>
                    <div className="se-check-grid">
                      {TRACKED_METRICS.map((metric) => (
                        <label key={metric} className="se-check-chip">
                          <input
                            type="checkbox"
                            checked={analyticsTrackedMetrics.includes(metric)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setAnalyticsTrackedMetrics(prev => [...prev, metric]);
                              } else {
                                setAnalyticsTrackedMetrics(prev => prev.filter(m => m !== metric));
                              }
                            }}
                          />
                          <span>{t(`admin.contentManagement.scenario.managementUi.metrics.${metric}`)}</span>
                        </label>
                      ))}
                    </div>
                  </Field>
                  <Field label={t("admin.contentManagement.scenario.managementUi.reportSections")} hint={t("admin.contentManagement.scenario.managementUi.reportSectionsHint")}>
                    <div className="se-check-grid">
                      {REPORT_SECTIONS.map((sec) => (
                        <label key={sec} className="se-check-chip">
                          <input
                            type="checkbox"
                            checked={analyticsReportSections.includes(sec)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setAnalyticsReportSections(prev => [...prev, sec]);
                              } else {
                                setAnalyticsReportSections(prev => prev.filter(s => s !== sec));
                              }
                            }}
                          />
                          <span>{t(`admin.contentManagement.scenario.managementUi.reportSectionNames.${sec}`)}</span>
                        </label>
                      ))}
                    </div>
                  </Field>
                  <Field label={t("admin.contentManagement.scenario.managementUi.benchmarkGroup")} htmlFor="analytics-benchmark-group" className="se-narrow" hint={t("admin.contentManagement.scenario.managementUi.benchmarkGroupHint")}>
                    <Input
                      id="analytics-benchmark-group"
                      value={analyticsBenchmarkGroup}
                      onChange={(e) => setAnalyticsBenchmarkGroup(e.target.value)}
                      placeholder={t("admin.contentManagement.scenario.managementUi.benchmarkGroupPlaceholder")}
                      className="bg-white font-mono text-sm"
                    />
                  </Field>
                </AdvancedDisclosure>
              </ScenarioEditorRegion>

              {/* ── 이미지·영상 ── */}
              <ScenarioEditorRegion sections="media" className="se-stack">
                <EditorGroup title={t("admin.contentManagement.scenario.managementUi.scenarioImage")} description={t("admin.contentManagement.scenario.managementUi.scenarioImageDescription")}
                  actions={<Button type="button" variant="outline" size="sm" onClick={handleOpenImageSelector} className="se-secondary-action">
                    <Folder className="h-4 w-4" aria-hidden="true" />{t('admin.scenarioManager.form.selectExisting')}
                  </Button>}>
                  <div className="se-media">
                    <div className="se-media-preview">
                      {!formData.image ? (
                        <div className="se-media-empty"><ImageOff className="h-6 w-6" aria-hidden="true" /><span>{t("admin.contentManagement.scenario.managementUi.noImage")}</span></div>
                      ) : imageLoadFailed ? (
                        <div className="se-media-empty is-warn">
                          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
                          <span>{t("admin.contentManagement.scenario.managementUi.imageMissing")}</span>
                          <Button type="button" variant="ghost" size="sm" className="se-danger-ghost"
                            onClick={() => { setFormData(prev => ({ ...prev, image: '' })); setImageLoadFailed(false); }}>
                            <Trash2 className="h-4 w-4" aria-hidden="true" />{t("admin.contentManagement.scenario.managementUi.clearImagePath")}
                          </Button>
                        </div>
                      ) : (
                        <button type="button" className="se-media-frame" aria-label={t("admin.contentManagement.scenario.managementUi.zoomImage")}
                          onClick={() => setImagePreviewUrl(selectedImageSignedUrl || toMediaUrl(formData.image) || null)}
                          data-testid="image-preview-container">
                          <img
                            src={selectedImageSignedUrl || toMediaUrl(formData.image)}
                            alt={t('admin.scenarioManager.form.imagePreview')}
                            onError={() => setImageLoadFailed(true)}
                            onLoad={() => setImageLoadFailed(false)}
                            data-testid="scenario-image-preview"
                          />
                          <span className="se-media-zoom"><Eye className="h-3.5 w-3.5" aria-hidden="true" />{t("admin.contentManagement.scenario.managementUi.zoomImage")}</span>
                        </button>
                      )}
                    </div>
                    <div className="se-media-controls">
                      <Field label={t('admin.scenarioManager.form.imagePromptLabel')} htmlFor="imagePrompt" optional
                        hint={t("admin.contentManagement.scenario.managementUi.imagePromptHint")}
                        action={<button type="button" className="se-link" onClick={handleLoadDefaultImagePrompt} disabled={!formData.title}>
                          {t('admin.scenarioManager.form.loadDefaultPrompt')}
                        </button>}>
                        <AutoResizeTextarea
                          id="imagePrompt"
                          value={formData.imagePrompt || ''}
                          onChange={(e) => setFormData(prev => ({ ...prev, imagePrompt: e.target.value }))}
                          placeholder={t('admin.scenarioManager.form.imagePromptPlaceholder', 'Enter custom image prompt. Leave empty to auto-generate.')}
                          className="min-h-[80px] bg-white whitespace-pre-wrap"
                          data-testid="textarea-image-prompt"
                        />
                      </Field>
                      <AiGenerateButton
                        variant="primary"
                        block
                        testId="button-generate-image"
                        onClick={handleGenerateImage}
                        loading={isGeneratingImage}
                        loadingLabel={t('admin.scenarioManager.form.generatingImage')}
                        label={t('admin.scenarioManager.form.generateImage')}
                        disabled={isGeneratingImage || !formData.title || isAnyGenerating}
                        blockedReason={aiBlockedReason({ needsContext: !formData.title, contextMessage: t("admin.contentManagement.scenario.managementUi.scenarioTitleNeeded"), otherRunning: isAnyGenerating && !isGeneratingImage })}
                      />
                      <Field label={t('admin.scenarioManager.form.imageUrl')} htmlFor="image" hint={t("admin.contentManagement.scenario.managementUi.imagePathHint")}>
                        <Input
                          id="image"
                          value={formData.image || ''}
                          onChange={(e) => setFormData(prev => ({ ...prev, image: e.target.value }))}
                          placeholder={t('admin.scenarioManager.form.imageUrlPlaceholder')}
                          data-testid="input-scenario-image"
                          className="bg-white font-mono text-sm"
                        />
                      </Field>
                    </div>
                  </div>
                </EditorGroup>

                <EditorGroup title={t('admin.scenarioManager.form.introVideo')} description={t("admin.contentManagement.scenario.managementUi.introVideoDescription")}>
                  <div role="radiogroup" aria-label={t("admin.contentManagement.scenario.managementUi.videoMode")} className="se-segment">
                    {([
                      { mode: 'none', label: t("admin.contentManagement.scenario.managementUi.videoModeOptions.none"), hint: t("admin.contentManagement.scenario.managementUi.videoModeOptions.noneHint"), Icon: VideoOff },
                      { mode: 'default', label: t("admin.contentManagement.scenario.managementUi.videoModeOptions.default"), hint: t("admin.contentManagement.scenario.managementUi.videoModeOptions.defaultHint"), Icon: Film },
                      { mode: 'custom', label: t("admin.contentManagement.scenario.managementUi.videoModeOptions.custom"), hint: t("admin.contentManagement.scenario.managementUi.videoModeOptions.customHint"), Icon: Video },
                    ] as const).map(({ mode, label, hint, Icon }) => (
                      <button key={mode} type="button" role="radio" aria-checked={formData.introVideoMode === mode}
                        onClick={() => setFormData(prev => ({ ...prev, introVideoMode: mode }))}
                        data-testid={`video-mode-${mode}`}>
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        <span className="se-segment-label">{label}</span>
                        <span className="se-segment-hint">{hint}</span>
                      </button>
                    ))}
                  </div>

                  {formData.introVideoMode === 'default' && (
                    <div className="se-media is-video">
                      <div className="se-media-preview is-dark">
                        <video
                          key={defaultVideoInfo?.url}
                          src={defaultVideoInfo?.hasCustomVideo ? toMediaUrl(defaultVideoInfo.url) : '/videos/intro_default.webm'}
                          controls
                          preload="metadata"
                          data-testid="default-video-preview"
                        />
                      </div>
                      <div className="se-media-controls">
                        <p className="se-field-hint">
                          {defaultVideoInfo?.hasCustomVideo ? t("admin.contentManagement.scenario.managementUi.defaultVideoInUse") : t("admin.contentManagement.scenario.managementUi.defaultVideoOriginal")}
                          {' '}{t("admin.contentManagement.scenario.managementUi.defaultVideoWarning")}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="outline" size="sm" className="se-secondary-action"
                            disabled={isUploadingDefaultVideo} onClick={() => defaultVideoInputRef.current?.click()}>
                            {isUploadingDefaultVideo
                              ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("admin.contentManagement.scenario.managementUi.uploading")}</>
                              : <><Upload className="h-4 w-4" aria-hidden="true" />{t("admin.contentManagement.scenario.managementUi.replaceSharedVideo")}</>}
                          </Button>
                          {defaultVideoInfo?.hasCustomVideo && (
                            <Button type="button" variant="ghost" size="sm" className="se-danger-ghost" onClick={handleResetDefaultVideo}>
                              {t("admin.contentManagement.scenario.managementUi.restoreDefaultVideo")}
                            </Button>
                          )}
                        </div>
                        <input
                          ref={defaultVideoInputRef}
                          type="file"
                          accept="video/webm,video/mp4"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadDefaultVideo(file);
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {formData.introVideoMode === 'custom' && (
                    <div className="se-media is-video">
                      <div className="se-media-preview is-dark">
                        {isGeneratingVideo ? (
                          <div className="se-media-empty"><Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" /><span>{t("admin.contentManagement.scenario.managementUi.generatingVideo")}</span></div>
                        ) : videoLoadFailed ? (
                          <div className="se-media-empty is-warn"><AlertTriangle className="h-6 w-6" aria-hidden="true" /><span>{t("admin.contentManagement.scenario.managementUi.videoMissing")}</span></div>
                        ) : formData.introVideoUrl ? (
                          <div className="se-media-frame is-video" data-testid="video-preview-container">
                            <video
                              key={formData.introVideoUrl}
                              src={toMediaUrl(formData.introVideoUrl)}
                              controls
                              preload="metadata"
                              onError={() => {
                                setVideoLoadFailed(true);
                                setFormData(prev => ({ ...prev, introVideoUrl: '', introVideoModel: '' }));
                              }}
                              data-testid="scenario-video-preview"
                            />
                            <div className="se-media-caption">
                              {formData.introVideoModel && (
                                <span className="se-chip">{formData.introVideoModel.includes('lite') ? 'Lite' : formData.introVideoModel.includes('fast') ? 'Fast' : 'Full'}</span>
                              )}
                              <button type="button" className="se-link" onClick={() => setVideoPreviewUrl(toMediaUrl(formData.introVideoUrl) || null)}>
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />{t("admin.contentManagement.scenario.managementUi.zoomVideo")}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="se-media-empty"><Video className="h-6 w-6" aria-hidden="true" /><span>{t("admin.contentManagement.scenario.managementUi.noVideo")}</span></div>
                        )}
                      </div>
                      <div className="se-media-controls">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={handleOpenVideoSelector} className="se-secondary-action">
                            <Folder className="h-4 w-4" aria-hidden="true" />{t('admin.scenarioManager.form.selectExistingVideo')}
                          </Button>
                          {formData.introVideoUrl && (
                            <Button type="button" variant="ghost" size="sm" onClick={handleDeleteVideo} className="se-danger-ghost" data-testid="button-delete-video">
                              <Trash2 className="h-4 w-4" aria-hidden="true" />{t('common.delete')}
                            </Button>
                          )}
                        </div>
                        <Field label={t('admin.scenarioManager.form.videoPromptLabel')} htmlFor="videoPrompt" optional
                          action={<button type="button" className="se-link" onClick={handleLoadDefaultVideoPrompt} disabled={!formData.title}>
                            {t('admin.scenarioManager.form.loadDefaultPrompt')}
                          </button>}>
                          <AutoResizeTextarea
                            id="videoPrompt"
                            value={formData.videoPrompt || ''}
                            onChange={(e) => setFormData(prev => ({ ...prev, videoPrompt: e.target.value }))}
                            placeholder={t('admin.scenarioManager.form.videoPromptPlaceholder')}
                            className="min-h-[80px] bg-white whitespace-pre-wrap"
                            data-testid="textarea-video-prompt"
                          />
                        </Field>
                        <AiGenerateButton
                          variant="primary"
                          block
                          testId="button-generate-video"
                          onClick={handleGenerateVideo}
                          loading={isGeneratingVideo}
                          loadingLabel={t('admin.scenarioManager.form.generatingVideo')}
                          label={editingScenario?.id ? t('admin.scenarioManager.form.generateVideo') : t('admin.scenarioManager.form.videoAfterSave')}
                          disabled={isGeneratingVideo || !editingScenario?.id || isAnyGenerating}
                          blockedReason={aiBlockedReason({ needsContext: !editingScenario?.id, contextMessage: t("admin.contentManagement.scenario.managementUi.videoScenarioMustSave"), otherRunning: isAnyGenerating && !isGeneratingVideo })}
                        />
                        <Field label={t("admin.contentManagement.scenario.managementUi.videoPath")} htmlFor="introVideoUrl" hint={t("admin.contentManagement.scenario.managementUi.videoPathHint")}>
                          <Input
                            id="introVideoUrl"
                            value={formData.introVideoUrl || ''}
                            onChange={(e) => {
                              setFormData(prev => ({ ...prev, introVideoUrl: e.target.value, introVideoModel: '' }));
                              if (e.target.value) setVideoLoadFailed(false);
                            }}
                            placeholder="/scenarios/videos/intro.webm"
                            data-testid="input-intro-video-url"
                            className="bg-white font-mono text-sm"
                          />
                        </Field>
                      </div>
                    </div>
                  )}

                  <AdvancedDisclosure summary={t("admin.contentManagement.scenario.managementUi.videoModelSettings")} description={formData.modelVideoOverride ? t("admin.contentManagement.scenario.managementUi.scenarioVideoModelDescription", { model: VIDEO_MODELS.find(m => m.value === formData.modelVideoOverride)?.label ?? formData.modelVideoOverride }) : t("admin.contentManagement.scenario.managementUi.globalVideoModelDescription")}>
                    <Field label={t("admin.contentManagement.scenario.managementUi.videoModel")} htmlFor="model-video-override" className="se-narrow" hint={t("admin.contentManagement.scenario.managementUi.videoModelHint")}>
                      <Select
                        value={formData.modelVideoOverride || '__global__'}
                        onValueChange={(v) => setFormData(prev => ({ ...prev, modelVideoOverride: v === '__global__' ? '' : v }))}
                      >
                        <SelectTrigger id="model-video-override" className="bg-white">
                          <SelectValue placeholder={t("admin.contentManagement.scenario.managementUi.useGlobalDefault")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__global__">{t("admin.contentManagement.scenario.managementUi.useGlobalDefault")}</SelectItem>
                          {VIDEO_MODELS.map(m => (
                            <SelectItem key={m.value} value={m.value}>
                              {m.label}{(m as any).audioIncluded ? ` · ${t("admin.contentManagement.scenario.managementUi.modelAudioIncluded")}` : ''}{(m as any).recommended ? ` (${t("admin.contentManagement.scenario.managementUi.recommended")})` : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  </AdvancedDisclosure>
                </EditorGroup>
              </ScenarioEditorRegion>

              {/* ── 공개 설정 ── */}
              <ScenarioEditorRegion sections="publish" className="se-stack">
                <EditorGroup title={t("admin.contentManagement.scenario.managementUi.visibility")} description={t("admin.contentManagement.scenario.managementUi.visibilityDescription")}>
                  <ToggleRow
                    id="isPublic"
                    label={t('admin.scenarioManager.form.isPublic')}
                    description={formData.isPublic
                      ? t('admin.scenarioManager.form.isPublicOn')
                      : t('admin.scenarioManager.form.isPublicOff')}
                    checked={formData.isPublic || false}
                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, isPublic: checked }))}
                  />
                  <ToggleRow
                    id="isDemo"
                    label={t('admin.scenarioManager.form.isDemo', 'Guest Demo Scenario')}
                    description={formData.isDemo ? t("admin.contentManagement.scenario.managementUi.demoOn") : t("admin.contentManagement.scenario.managementUi.demoOff")}
                    checked={formData.isDemo || false}
                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, isDemo: checked }))}
                  />
                </EditorGroup>

                <EditorGroup title={t("admin.contentManagement.scenario.managementUi.contentStore")} description={t("admin.contentManagement.scenario.managementUi.storeDescription")}>
                  <ToggleRow
                    id="storeListed"
                    icon={<Star className="h-4 w-4 text-[color:var(--editor-amber)]" aria-hidden="true" />}
                    label={t("admin.contentManagement.scenario.managementUi.publishToStore")}
                    description={formData.storeListed ? t("admin.contentManagement.scenario.managementUi.storeListedOn") : t("admin.contentManagement.scenario.managementUi.storeListedOff")}
                    checked={formData.storeListed || false}
                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, storeListed: checked }))}
                  />
                  {formData.storeListed && (
                    <FieldGrid>
                      <Field label={t("admin.contentManagement.scenario.managementUi.priceUsd")} htmlFor="store-price" hint={t("admin.contentManagement.scenario.managementUi.freeAtZero")}>
                        <Input
                          id="store-price"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          className="bg-white"
                          value={formData.storePriceUsd ?? ''}
                          onChange={e => setFormData(prev => ({ ...prev, storePriceUsd: e.target.value ? parseFloat(e.target.value) : null }))}
                        />
                      </Field>
                      <Field label={t("admin.contentManagement.scenario.managementUi.packId")} htmlFor="store-pack-id" optional>
                        <Input
                          id="store-pack-id"
                          type="text"
                          placeholder={t("admin.contentManagement.scenario.managementUi.storePackId")}
                          className="bg-white font-mono text-sm"
                          value={formData.storePackId ?? ''}
                          onChange={e => setFormData(prev => ({ ...prev, storePackId: e.target.value || null }))}
                        />
                      </Field>
                    </FieldGrid>
                  )}
                </EditorGroup>

                <EditorGroup id="section-source-locale" title={t("admin.contentManagement.scenario.managementUi.language")}
                  description={!editingScenario ? t('admin.evaluationCriteria.autoTranslateDescription') : t("admin.contentManagement.scenario.managementUi.sourceLocaleTranslationDescription")}>
                  {!editingScenario ? (
                    <ToggleRow
                      id="autoTranslate"
                      icon={<Languages className="h-4 w-4" aria-hidden="true" />}
                      label={t('admin.evaluationCriteria.autoTranslate')}
                      checked={formData.autoTranslate || false}
                      onCheckedChange={(checked) => setFormData(prev => ({ ...prev, autoTranslate: checked }))}
                    />
                  ) : (
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => editingScenario?.id && autoTranslateMutation.mutate(editingScenario.id)}
                        disabled={autoTranslateMutation.isPending}
                        className="se-secondary-action"
                      >
                        {autoTranslateMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Languages className="h-4 w-4" aria-hidden="true" />}
                        {autoTranslateMutation.isPending
                          ? t('admin.common.loading')
                          : t('admin.evaluationCriteria.triggerAutoTranslate')
                        }
                      </Button>
                    </div>
                  )}
                </EditorGroup>
              </ScenarioEditorRegion>
          </ScenarioEditor>
        </Dialog>
      </div>

      {/* 시나리오 검색 및 필터 */}
      <AdminListFilterBar
        testId="scenario-filter-bar"
        search={scenarioSearch}
        onSearchChange={setScenarioSearch}
        searchPlaceholder={t("admin.contentManagement.scenario.managementUi.searchPlaceholder")}
        totalCount={scenarios?.length ?? 0}
        filteredCount={filteredScenarios.length}
        filters={[
          {
            id: 'category',
            label: t("admin.contentManagement.scenario.managementUi.category"),
            value: categoryFilter,
            onChange: setCategoryFilter,
            widthClassName: 'w-[165px]',
            options: [
              { value: 'all', label: t("admin.contentManagement.scenario.managementUi.allCategories") },
              { value: '__none__', label: t("admin.contentManagement.scenario.managementUi.noCategory") },
              ...(categories ?? []).map((cat: any) => ({ value: String(cat.id), label: cat.name })),
            ],
          },
          {
            id: 'difficulty',
            label: t("admin.contentManagement.scenario.managementUi.difficulty"),
            value: difficultyFilter,
            onChange: setDifficultyFilter,
            widthClassName: 'w-[130px]',
            options: [
              { value: 'all', label: t("admin.contentManagement.scenario.managementUi.allDifficulty") },
              { value: '1', label: t("admin.contentManagement.scenario.managementUi.difficultyOptions.1") },
              { value: '2', label: t("admin.contentManagement.scenario.managementUi.difficultyOptions.2") },
              { value: '3', label: t("admin.contentManagement.scenario.managementUi.difficultyOptions.3") },
              { value: '4', label: t("admin.contentManagement.scenario.managementUi.difficultyOptions.4") },
            ],
          },
          {
            id: 'visibility',
            label: t("admin.contentManagement.scenario.managementUi.visibilityFilter"),
            value: visibilityFilter,
            onChange: setVisibilityFilter,
            widthClassName: 'w-[140px]',
            options: [
              { value: 'all', label: t("admin.contentManagement.scenario.managementUi.allVisibility") },
              { value: 'public', label: t("admin.contentManagement.scenario.managementUi.public") },
              { value: 'private', label: t("admin.contentManagement.scenario.managementUi.private") },
              { value: 'demo', label: t("admin.contentManagement.scenario.managementUi.guestDemo") },
              { value: 'store', label: t("admin.contentManagement.scenario.managementUi.storeListed") },
            ],
          },
          {
            id: 'status',
            label: t("admin.contentManagement.scenario.managementUi.usageQuality"),
            value: statusFilter,
            onChange: setStatusFilter,
            widthClassName: 'w-[145px]',
            options: [
              { value: 'all', label: t("admin.contentManagement.scenario.managementUi.allStatus") },
              { value: 'used', label: t("admin.contentManagement.scenario.managementUi.used") },
              { value: 'unused', label: t("admin.contentManagement.scenario.managementUi.unused") },
              { value: 'issues', label: t("admin.contentManagement.scenario.managementUi.qualityReview") },
              { value: 'agent', label: t("admin.contentManagement.scenario.managementUi.agentAuthored") },
            ],
          },
        ]}
      />

      {/* 시나리오 목록 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5">
        {filteredScenarios.map((scenario) => {
          const completeness = getCompleteness(scenario);
          const stats = statsMap.get(String(scenario.id));
          const unused = isUnused(String(scenario.id));
          const validation = validationMap[String(scenario.id)];
          
          return (
            <Card 
              key={scenario.id} 
              className="group relative overflow-hidden border-0 shadow-md hover:shadow-xl transition-all duration-300 bg-gradient-to-br from-white to-slate-50"
            >
              <div className="absolute top-0 left-0 w-1.5 h-full bg-gradient-to-b from-corporate-500 to-corporate-600" />
              
              <CardHeader className="pb-3 pl-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start gap-2 mb-2">
                      <CardTitle className="text-base font-semibold text-slate-800 line-clamp-2 leading-tight flex-1">
                        {scenario.title}
                      </CardTitle>
                      {scenario.authoredByAgent && (
                        <Badge variant="outline" className="shrink-0 text-[10px] px-1.5 py-0 h-4 border-amber-300 text-amber-700 bg-amber-50" title={scenario.authoredByAgent.agentKeyName}>
                          {t("admin.contentManagement.scenario.managementUi.agentAuthored")}
                        </Badge>
                      )}
                      {validation && (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Badge
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleEdit(scenario);
                                  setTimeout(() => {
                                    const el = document.getElementById('scenario-quality-panel');
                                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                  }, 150);
                                }}
                                className={`text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer border px-2 py-0.5 gap-1 ${
                                  validation.hasFatalErrors
                                    ? 'bg-red-100 text-red-700 border-red-400'
                                    : validation.score >= 80
                                    ? 'bg-green-50 text-green-700 border-green-300'
                                    : validation.score >= 60
                                    ? 'bg-yellow-50 text-yellow-700 border-yellow-300'
                                    : 'bg-red-50 text-red-700 border-red-300'
                                }`}
                              >
                                {validation.hasFatalErrors && <span className="mr-0.5">❌</span>}
                                {validation.score}/100
                              </Badge>
                            </TooltipTrigger>
                            <TooltipContent side="bottom" className="max-w-xs p-3 space-y-1.5">
                              <p className="font-semibold text-sm">{t("admin.contentManagement.scenario.managementUi.qualityScoreValue", { score: validation.score })}</p>
                              {validation.issues.length === 0 ? (
                                <p className="text-xs text-green-700">{t("admin.contentManagement.scenario.managementUi.allPassed")}</p>
                              ) : (
                                <ul className="space-y-1">
                                  {validation.issues.map((issue) => (
                                    <li key={issue.key} className="text-xs flex items-start gap-1">
                                      <span className={
                                        issue.severity === 'error' ? 'text-red-600' :
                                        issue.severity === 'warning' ? 'text-yellow-600' :
                                        'text-blue-600'
                                      }>
                                        {issue.severity === 'error' ? '❌' : issue.severity === 'warning' ? '⚠️' : 'ℹ️'}
                                      </span>
                                      <span className="text-slate-700">{t(`admin.contentManagement.scenario.managementUi.validationMessages.${issue.key}`, { defaultValue: issue.message })}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <p className="text-xs text-slate-400 pt-1">{t("admin.contentManagement.scenario.managementUi.qualityPanelLink")}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      )}
                      {unused && (
                        <Badge variant="secondary" className="text-xs bg-slate-100 text-slate-500 border-slate-200 whitespace-nowrap shrink-0">
                          {t("admin.contentManagement.scenario.managementUi.unused")}
                        </Badge>
                      )}
                    </div>
                    
                    {/* 완성도 표시기 */}
                    <div className="mb-2">
                      <div className="flex items-center gap-2 mb-1">
                        <Progress value={completeness.percent} className="h-1.5 flex-1" />
                        <span className={`text-xs font-medium ${completeness.percent === 100 ? 'text-green-600' : completeness.percent >= 75 ? 'text-amber-600' : 'text-red-500'}`}>
                          {completeness.percent}%
                        </span>
                      </div>
                      <div className="flex gap-1 flex-wrap">
                        {completeness.checks.filter(c => !c.ok).map(c => (
                          <span key={c.key} className="inline-flex items-center gap-0.5 text-xs text-red-500 bg-red-50 rounded px-1 py-0.5">
                            <c.icon className="w-3 h-3" />
            {t(`admin.contentManagement.scenario.managementUi.completeness.${c.key}`)}{t("admin.contentManagement.scenario.managementUi.missingItem")}
                          </span>
                        ))}
                      </div>
                    </div>
                    
                    <div className="flex items-center flex-wrap gap-2 text-sm text-slate-500">
                      {categories && (scenario as any).categoryId && (
                        <Badge variant="outline" className="text-xs bg-slate-50 text-slate-700 border-slate-200">
                          <Folder className="w-3 h-3 mr-1" />
                          {categories.find(c => String(c.id) === String((scenario as any).categoryId))?.name || t("admin.contentManagement.scenario.managementUi.unclassified")}
                        </Badge>
                      )}
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Switch
                          checked={(scenario as any).isPublic || false}
                          onCheckedChange={(checked) =>
                            togglePublicMutation.mutate({ id: scenario.id as string, isPublic: checked })
                          }
                          disabled={togglePublicMutation.isPending}
                          className="scale-75 origin-left"
                        />
                        <span className={`text-xs font-medium ${(scenario as any).isPublic ? 'text-green-700' : 'text-slate-400'}`}>
                          {(scenario as any).isPublic ? t("admin.contentManagement.scenario.managementUi.public") : t("admin.contentManagement.scenario.managementUi.private")}
                        </span>
                      </div>
                      {(() => {
                        const videoMode = (scenario as any).introVideoMode || 'none';
                        const videoModeConfig = {
                          none: { emoji: '🚫', label: t("admin.contentManagement.scenario.managementUi.videoModes.none") },
                          default: { emoji: '🎬', label: t("admin.contentManagement.scenario.managementUi.videoModes.default") },
                          custom: { emoji: '🎥', label: t("admin.contentManagement.scenario.managementUi.videoModes.custom") },
                        }[videoMode as 'none' | 'default' | 'custom'] ?? { emoji: '🚫', label: t("admin.contentManagement.scenario.managementUi.videoModes.none") };
                        return (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Badge variant="outline" className="text-xs bg-slate-50 text-slate-600 border-slate-200 cursor-default select-none">
                                  {videoModeConfig.emoji} {videoModeConfig.label}
                                </Badge>
                              </TooltipTrigger>
                              <TooltipContent side="bottom">{t("admin.contentManagement.scenario.managementUi.introVideo")}: {videoModeConfig.label}</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        );
                      })()}
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{scenario.estimatedTime}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5" />
                        <span>{t("admin.contentManagement.scenario.managementUi.personaCount", { count: (scenario.personas || []).length })}</span>
                      </div>
                      {/* 통계 뱃지 */}
                      {stats && stats.completionCount > 0 && (
                        <>
                          <div className="flex items-center gap-1 text-xs text-green-700 bg-green-50 rounded px-1.5 py-0.5">
                            <Users className="w-3 h-3" />
                            {t("admin.contentManagement.scenario.managementUi.completionCount", { count: stats.completionCount })}
                          </div>
                          {stats.averageScore != null && (
                            <div className="flex items-center gap-1 text-xs text-amber-700 bg-amber-50 rounded px-1.5 py-0.5">
                              <Star className="w-3 h-3" />
                              {t("admin.contentManagement.scenario.managementUi.scorePoints", { score: Number(stats.averageScore).toFixed(1) })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    {/* 번역 상태 뱃지 */}
                    {(() => {
                      const translationLocales: Array<{ locale: string; isMachineTranslated: boolean; isReviewed: boolean; isOriginal: boolean }> = (scenario as any)._translationLocales || [];
                      const sourceLocale: string = (scenario as any)._sourceLocale || defaultSourceLocale;
                      const targetLangs = activeLanguages.filter(l => l.code !== sourceLocale);
                      if (targetLangs.length === 0) return null;
                      return (
                        <div className="flex items-center gap-1 flex-wrap mt-1">
                          <Languages className="w-3 h-3 text-slate-400 shrink-0" />
                          {targetLangs.map(lang => {
                            const entry = translationLocales.find(t => t.locale === lang.code && !t.isOriginal);
                            let icon: string;
                            let colorClass: string;
                            let tooltip: string;
                            if (!entry) {
                              icon = '–';
                              colorClass = 'text-slate-400 bg-slate-50 border-slate-200';
                              tooltip = t("admin.contentManagement.scenario.managementUi.translationMissing", { language: lang.name });
                            } else if (entry.isMachineTranslated && !entry.isReviewed) {
                              icon = '⚠';
                              colorClass = 'text-amber-600 bg-amber-50 border-amber-200';
                              tooltip = t("admin.contentManagement.scenario.managementUi.translationNeedsReview", { language: lang.name });
                            } else {
                              icon = '✓';
                              colorClass = 'text-green-600 bg-green-50 border-green-200';
                              tooltip = entry.isReviewed
                                ? t("admin.contentManagement.scenario.managementUi.translationReviewed", { language: lang.name })
                                : t("admin.contentManagement.scenario.managementUi.translationComplete", { language: lang.name });
                            }
                            return (
                              <TooltipProvider key={lang.code}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className={`inline-flex items-center gap-0.5 text-xs font-mono border rounded px-1 py-0 leading-5 cursor-default select-none ${colorClass}`}>
                                      {lang.code.toUpperCase()} {icon}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent side="bottom">{tooltip}</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                  
                  <div className="flex items-center gap-1">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-8 h-8 p-0 hover:bg-slate-100"
                          data-testid={`button-scenario-menu-${scenario.id}`}
                        >
                          <MoreVertical className="h-4 w-4 text-slate-500" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => setPreviewScenario(scenario)}
                          data-testid={`button-preview-scenario-${scenario.id}`}
                        >
                          <Eye className="mr-2 w-4 h-4" />
                          {t("admin.contentManagement.scenario.managementUi.preview")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => handleEdit(scenario)}
                          data-testid={`button-edit-scenario-${scenario.id}`}
                        >
                          <i className="fas fa-edit mr-2 w-4 h-4 text-center"></i>
                          {t('admin.common.edit')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => duplicateMutation.mutate(scenario.id as string)}
                          disabled={duplicateMutation.isPending}
                          data-testid={`button-duplicate-scenario-${scenario.id}`}
                        >
                          <Copy className="mr-2 w-4 h-4" />
                          {t("admin.contentManagement.scenario.managementUi.duplicate")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setTranslatingScenario(scenario)}
                          data-testid={`button-translate-scenario-${scenario.id}`}
                        >
                          <Languages className="mr-2 w-4 h-4" />
                          {t('admin.common.manageTranslation')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setVersionHistoryScenario(scenario)}
                          data-testid={`button-version-history-${scenario.id}`}
                        >
                          <i className="fas fa-history mr-2 w-4 h-4 text-center"></i>
                          {t("admin.contentManagement.scenario.managementUi.versionHistory")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleExportScenario(scenario)}
                          disabled={exportingScenarioId === scenario.id}
                          data-testid={`button-export-scenario-${scenario.id}`}
                        >
                          {exportingScenarioId === scenario.id
                            ? <Loader2 className="mr-2 w-4 h-4 animate-spin" />
                            : <Download className="mr-2 w-4 h-4" />}
                          {t("admin.contentManagement.scenario.managementUi.exportJson")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <DropdownMenuItem
                              onSelect={(e) => e.preventDefault()}
                              data-testid={`button-delete-scenario-${scenario.id}`}
                              className="text-red-600 focus:text-red-600 focus:bg-red-50"
                            >
                              <i className="fas fa-trash mr-2 w-4 h-4 text-center"></i>
                              {t('admin.common.delete')}
                            </DropdownMenuItem>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t('admin.scenarioManager.deleteScenario')}</AlertDialogTitle>
                              <AlertDialogDescription className="space-y-2">
                                <div>
                                  {t('admin.scenarioManager.deleteConfirm')}
                                </div>
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => deleteMutation.mutate(scenario.id)}
                                className="bg-red-600 hover:bg-red-700"
                                data-testid={`confirm-delete-scenario-${scenario.id}`}
                              >
                                {t('common.delete')}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              </CardHeader>
              
              <CardContent className="pt-0 pl-5 pb-4 space-y-4">
                  <div className="border-t border-slate-100 pt-4">
                    <p className="text-sm text-slate-600 leading-relaxed line-clamp-3">
                      {scenario.description}
                    </p>
                  </div>
                  
                  <div>
                    <h4 className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-2">{t("admin.contentManagement.scenario.managementUi.mainSkills")}</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {(scenario.skills || []).map((skill, index) => (
                        <Badge 
                          key={index} 
                          variant="secondary" 
                          className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 border-0"
                        >
                          {skill}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  
                  <div>
                    <h4 className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-2">{t('admin.scenarioManager.personas')}</h4>
                    <ul className="space-y-2">
                      {(scenario.personas || []).map((persona, index) => {
                        const actor: ComplexScenario['personas'][number] = typeof persona === 'string'
                          ? { id: persona, name: persona }
                          : persona;
                        const templateId = getScenarioPersonaTemplateId(actor).toLowerCase();
                        const template = personaMediaById.get(templateId);
                        const name = actor.name || actor.id || t('admin.scenarioManager.unknownPersona', 'Unknown persona');
                        const mbti = actor.mbti ? `(${actor.mbti})` : '';
                        return (
                          <li key={index} className="flex items-center gap-2">
                            <PersonaPortrait
                              persona={template}
                              image={actor.image}
                              gender={actor.gender}
                              alt={name}
                              size="h-8 w-8"
                            />
                            <Badge
                              variant="outline"
                              className="min-w-0 break-words text-xs bg-purple-50 text-purple-700 border-purple-200"
                            >
                              {[actor.department, name, mbti].filter(Boolean).join(' ')}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {(scenarios?.length ?? 0) > 0 && filteredScenarios.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center">
          <p className="text-sm font-medium text-slate-700">{t("admin.contentManagement.scenario.managementUi.noScenarioMatches")}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => {
              setScenarioSearch('');
              setCategoryFilter('all');
              setDifficultyFilter('all');
              setVisibilityFilter('all');
              setStatusFilter('all');
            }}
          >
            {t("admin.contentManagement.scenario.managementUi.resetFilters")}
          </Button>
        </div>
      )}

      {scenarios?.length === 0 && (
        <div className="text-center py-12">
          <div className="text-6xl mb-4">📋</div>
          <h3 className="text-xl font-medium text-slate-600 mb-2">{t('admin.scenarioManager.noScenarios')}</h3>
          <p className="text-slate-500 mb-4">{t('admin.scenarioManager.createNewScenarioDesc')}</p>
          <Button
            onClick={() => {
              resetForm();
              setEditingScenario(null);
              setIsCreateOpen(true);
            }}
            className="bg-corporate-600 hover:bg-corporate-700"
          >
            {t('admin.scenarioManager.createFirstScenario')}
          </Button>
        </div>
      )}

      {/* 이미지 전체보기 모달 */}
      <Dialog open={!!imagePreviewUrl} onOpenChange={(open) => !open && setImagePreviewUrl(null)}>
        <DialogContent className="max-w-4xl w-full" data-testid="image-preview-modal">
          <DialogHeader>
            <DialogTitle>{t('admin.scenarioManager.imageFullView')}</DialogTitle>
          </DialogHeader>
          <div className="flex items-center justify-center bg-slate-100 rounded-lg overflow-hidden max-h-[70vh]">
            <img
              src={imagePreviewUrl || ''}
              alt={t('admin.scenarioManager.imageFullView')}
              className="max-w-full max-h-[70vh] object-contain"
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* 비디오 전체보기 모달 */}
      <Dialog open={!!videoPreviewUrl} onOpenChange={(open) => !open && setVideoPreviewUrl(null)}>
        <DialogContent className="max-w-4xl w-full" data-testid="video-preview-modal">
          <DialogHeader>
            <DialogTitle>{t('admin.scenarioManager.videoFullView')}</DialogTitle>
          </DialogHeader>
          <div className="flex items-center justify-center bg-slate-900 rounded-lg overflow-hidden max-h-[70vh]">
            <video
              src={videoPreviewUrl || ''}
              controls
              className="max-w-full max-h-[70vh] object-contain"
              autoPlay
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* 미리보기 모달 (학습자 화면 카드 스타일) */}
      <Dialog open={!!previewScenario} onOpenChange={(open) => !open && setPreviewScenario(null)}>
        <DialogContent className="max-w-lg" data-testid="scenario-preview-modal">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="h-5 w-5" />
              {t("admin.contentManagement.scenario.managementUi.previewModal")}
            </DialogTitle>
          </DialogHeader>
          {previewScenario && (() => {
            const s = previewScenario;
            const catName = categories?.find(c => String(c.id) === String((s as any).categoryId))?.name;
            const previewStats = statsMap.get(String(s.id));
            return (
              <div className="mt-2">
                <div className="overflow-hidden rounded-xl border-0 shadow-lg relative group">
                  <div
                    className="absolute inset-0 bg-cover bg-center bg-no-repeat"
                    style={{
                      backgroundImage: `url(${toMediaUrl((s as any).thumbnail || s.image) || 'https://images.unsplash.com/photo-1557804506-669a67965ba0?w=800&h=400&fit=crop&auto=format'})`,
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/20" />
                  <div className="relative min-h-[14rem]">
                    <div className="absolute top-4 left-4 right-4 flex items-start justify-between z-10">
                      {catName && (
                        <Badge className="bg-blue-600/90 text-white text-xs backdrop-blur-md shadow-lg">
                          <Folder className="h-3 w-3 mr-1" />
                          {catName}
                        </Badge>
                      )}
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 p-5 text-white">
                      <h2 className="text-xl font-bold mb-2 drop-shadow-lg line-clamp-2">{s.title}</h2>
                      {s.description && (
                        <p className="text-xs text-gray-200 mb-3 leading-relaxed line-clamp-3 drop-shadow-md">
                          {s.description.length > 300 ? s.description.substring(0, 300) + '...' : s.description}
                        </p>
                      )}
                      <div className="flex items-center gap-3 text-sm flex-wrap">
                        <div className="flex items-center gap-1.5 bg-white/20 backdrop-blur-md rounded-full px-3 py-1.5 shadow-sm">
                          <Users className="h-3 w-3" />
                          <span className="font-medium">{t("admin.contentManagement.scenario.managementUi.personaCount", { count: (s.personas || []).length })}</span>
                        </div>
                        <div className="flex items-center gap-1.5 bg-white/20 backdrop-blur-md rounded-full px-3 py-1.5 shadow-sm">
                          <Clock className="h-3 w-3" />
                          <span className="font-medium">{s.estimatedTime}</span>
                        </div>
                        {previewStats && previewStats.completionCount > 0 && (
                          <>
                            <div className="flex items-center gap-1.5 bg-green-500/30 backdrop-blur-md rounded-full px-3 py-1.5 shadow-sm">
                              <Users className="h-3 w-3" />
                              <span className="font-medium text-xs">{t("admin.contentManagement.scenario.managementUi.completionCompleted", { count: previewStats.completionCount })}</span>
                            </div>
                            {previewStats.averageScore != null && (
                              <div className="flex items-center gap-1.5 bg-yellow-500/30 backdrop-blur-md rounded-full px-3 py-1.5 shadow-sm">
                                <Star className="h-3 w-3" />
                                <span className="font-medium text-xs">{t("admin.contentManagement.scenario.managementUi.averageScore", { score: Number(previewStats.averageScore).toFixed(1) })}</span>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="mt-3 text-xs text-slate-500 text-center">{t("admin.contentManagement.scenario.managementUi.learnerPreviewDescription")}</div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* 번역 관리 모달 */}
      <Dialog open={!!translatingScenario} onOpenChange={(open) => !open && setTranslatingScenario(null)}>
        <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-4xl max-h-[90vh] overflow-y-auto" data-testid="translation-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Languages className="h-5 w-5" />
              {t("admin.contentManagement.scenario.managementUi.translationManage")}: {translatingScenario?.title}
            </DialogTitle>
          </DialogHeader>
          {translatingScenario && (
            <ScenarioTranslationEditor
              scenarioId={String(translatingScenario.id)}
              scenarioTitle={translatingScenario.title}
              scenarioDescription={translatingScenario.description}
              scenarioContext={{
                situation: translatingScenario.context?.situation || '',
                timeline: translatingScenario.context?.timeline || '',
                stakes: translatingScenario.context?.stakes || '',
                playerRole: typeof translatingScenario.context?.playerRole === 'object' 
                  ? [
                      (translatingScenario.context.playerRole as any)?.position,
                      (translatingScenario.context.playerRole as any)?.department,
                      (translatingScenario.context.playerRole as any)?.experience,
                      (translatingScenario.context.playerRole as any)?.responsibility
                    ].filter(Boolean).join(' / ')
                  : (translatingScenario.context?.playerRole || ''),
              }}
              scenarioObjectives={translatingScenario.objectives || []}
              scenarioSuccessCriteria={{
                optimal: translatingScenario.successCriteria?.optimal || '',
                good: translatingScenario.successCriteria?.good || '',
                acceptable: translatingScenario.successCriteria?.acceptable || '',
                failure: translatingScenario.successCriteria?.failure || '',
              }}
              scenarioSkills={translatingScenario.skills || []}
              scenarioPersonas={(translatingScenario.personas || []).map((p: any) => ({
                id: p.id || p.personaRef || '',
                name: p.name || '',
                position: p.position || '',
                department: p.department || '',
                role: p.role || '',
                stance: p.stance || '',
                goal: p.goal || '',
                tradeoff: p.tradeoff || '',
              }))}
              sourceLocale={translatingScenario.sourceLocale || defaultSourceLocale}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* 버전 이력 다이얼로그 */}
      {versionHistoryScenario && (
        <ScenarioVersionHistory
          scenarioId={String(versionHistoryScenario.id)}
          scenarioTitle={versionHistoryScenario.title}
          open={!!versionHistoryScenario}
          onClose={() => setVersionHistoryScenario(null)}
        />
      )}

      {/* 기존 이미지 선택 다이얼로그 */}
      <Dialog open={showImageSelector} onOpenChange={setShowImageSelector}>
        <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('admin.scenarioManager.form.selectExisting')}</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            {loadingImages ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
                <span className="ml-2 text-slate-500">{t("admin.contentManagement.scenario.managementUi.imageListLoading")}</span>
              </div>
            ) : existingImages.length === 0 ? (
              <div className="text-center py-8 text-slate-500">
                {t("admin.contentManagement.scenario.managementUi.noGeneratedImages")}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {existingImages.map((img, idx) => (
                  <div
                    key={idx}
                    className="relative border rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-blue-500 transition-all"
                    onClick={() => handleSelectImage(img.path, img.url)}
                  >
                    <img
                      src={img.url}
                      alt={img.path}
                      className="w-full h-32 object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = 'https://via.placeholder.com/300x200?text=Error';
                      }}
                    />
                    <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-xs p-2 truncate">
                      {img.path.split('/').pop()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 기존 비디오 선택 다이얼로그 */}
      <Dialog open={showVideoSelector} onOpenChange={setShowVideoSelector}>
        <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('admin.scenarioManager.form.selectExistingVideo')}</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            {loadingVideos ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
                <span className="ml-2 text-slate-500">{t("admin.contentManagement.scenario.managementUi.videoListLoading")}</span>
              </div>
            ) : existingVideos.length === 0 ? (
              <div className="text-center py-8 text-slate-500">
                {t("admin.contentManagement.scenario.managementUi.noGeneratedVideos")}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {existingVideos.map((vid, idx) => (
                  <div
                    key={idx}
                    className="relative border rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-blue-500 transition-all group"
                  >
                    <video
                      src={vid.url}
                      className="w-full h-40 object-cover"
                      muted
                      preload="metadata"
                      onMouseEnter={(e) => (e.target as HTMLVideoElement).play().catch(() => {})}
                      onMouseLeave={(e) => {
                        const video = e.target as HTMLVideoElement;
                        video.pause();
                        video.currentTime = 0;
                      }}
                    />
                    {/* Overlay button for reliable selection */}
                    <div 
                      className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/30 transition-all"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleSelectVideo(vid.path, vid.url);
                      }}
                    >
                      <button
                        type="button"
                        className="opacity-0 group-hover:opacity-100 bg-blue-600 text-white px-3 py-1.5 rounded-md text-sm font-medium transition-opacity"
                      >
                        {t("admin.contentManagement.scenario.managementUi.select")}
                      </button>
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-xs p-2 truncate">
                      {vid.path.split('/').pop()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={aiPreviewOpen} onOpenChange={(open) => { if (!open) closeAiPreviewDialog(); }}>
        <DialogContent className={aiPreviewExisting ? 'w-full max-w-[calc(100vw-2rem)] sm:max-w-5xl max-h-[90vh] flex flex-col' : 'w-full max-w-[calc(100vw-2rem)] sm:max-w-2xl max-h-[80vh] flex flex-col'}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-500" />
              {aiPreviewType === 'evaluationHarness'
                ? t("admin.contentManagement.scenario.managementUi.aiEvaluationResult")
                : t("admin.contentManagement.scenario.managementUi.aiConstraintsResult")}
            </DialogTitle>
            <DialogDescription>
              {aiPreviewExisting
                ? t("admin.contentManagement.scenario.managementUi.aiCompareDescription")
                : t("admin.contentManagement.scenario.managementUi.aiApplyDescription")}
            </DialogDescription>
          </DialogHeader>

          {aiPreviewExisting ? (
            /* ── Diff view: existing vs AI generated ── */
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3 overflow-hidden">
              {/* Left: current content (read-only) */}
              <div className="flex flex-col min-h-0 border rounded-lg overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2 bg-slate-100 border-b shrink-0">
                  <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-600">{t("admin.contentManagement.scenario.managementUi.currentContent")}</span>
                </div>
                <div className="flex-1 overflow-auto p-2">
                  {aiPreviewType === 'evaluationHarness' && (
                    <EvaluationHarnessBuilder
                      key={`existing-${JSON.stringify(aiPreviewExisting)}`}
                      defaultValue={aiPreviewExisting as EvaluationHarness}
                      onChange={() => {}}
                      readOnly
                    />
                  )}
                  {aiPreviewType === 'playerConstraints' && (
                    <PlayerConstraintsBuilder
                      value={aiPreviewExisting as PlayerConstraints}
                      onChange={() => {}}
                      readOnly
                    />
                  )}
                </div>
              </div>

              {/* Right: AI generated content (editable so users can merge manually) */}
              <div className="flex flex-col min-h-0 border rounded-lg border-purple-200 overflow-hidden">
                <div className="flex items-center gap-2 px-3 py-2 bg-purple-50 border-b shrink-0">
                  <Sparkles className="w-3 h-3 text-purple-500 shrink-0" />
                  <span className="text-xs font-semibold text-purple-700">{t("admin.contentManagement.scenario.managementUi.aiEditable")}</span>
                </div>
                <div className="flex-1 overflow-auto p-2">
                  {aiPreviewType === 'evaluationHarness' && (
                    <EvaluationHarnessBuilder
                      key={`ai-${JSON.stringify(aiPreviewData)}`}
                      defaultValue={(aiPreviewEdited ?? aiPreviewData) as EvaluationHarness}
                      onChange={(val) => setAiPreviewEdited(val)}
                    />
                  )}
                  {aiPreviewType === 'playerConstraints' && (
                    <PlayerConstraintsBuilder
                      value={(aiPreviewEdited ?? aiPreviewData) as PlayerConstraints}
                      onChange={(val) => setAiPreviewEdited(val)}
                    />
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* ── Single preview (no existing content) ── */
            <div className="flex-1 overflow-auto p-1 min-h-0">
              {aiPreviewData && aiPreviewType === 'evaluationHarness' && (
                <EvaluationHarnessBuilder
                  key={JSON.stringify(aiPreviewData)}
                  defaultValue={aiPreviewData as EvaluationHarness}
                  onChange={() => {}}
                  readOnly
                />
              )}
              {aiPreviewData && aiPreviewType === 'playerConstraints' && (
                <PlayerConstraintsBuilder
                  value={aiPreviewData as PlayerConstraints}
                  onChange={() => {}}
                  readOnly
                />
              )}
            </div>
          )}

          <DialogFooter className="gap-2 pt-2 shrink-0">
            <Button type="button" variant="outline" onClick={closeAiPreviewDialog}>
              {t("admin.contentManagement.overrideUi.cancel")}
            </Button>
            {aiPreviewExisting && (
              <Button type="button" variant="outline" onClick={closeAiPreviewDialog}>
                {t("admin.contentManagement.scenario.managementUi.keepCurrent")}
              </Button>
            )}
            <Button type="button" onClick={handleApplyAiPreview}>
              {aiPreviewExisting ? t("admin.contentManagement.scenario.managementUi.applyAiVersion") : t("admin.contentManagement.scenario.managementUi.apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
