import { PrivacyPanel } from "@/components/PrivacyPanel";
import { DevelopmentPlan } from "@/components/coach/DevelopmentPlan";
import { MySkills } from "@/components/coach/SkillsCoach";
import { useState, useMemo, useCallback } from "react";
import { isPersonaXScenarioId } from "@shared/personaX";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Progress } from "@/components/ui/progress";
import { CalendarDays, Star, TrendingUp, MessageSquare, Award, History, BarChart3, Target, Trash2, Loader2, HelpCircle, Lightbulb, CheckCircle, AlertCircle, ArrowRight, Minus, TrendingDown, Users, Filter, Zap } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { AppHeader } from "@/components/AppHeader";
import { type ScenarioRun, type PersonaRun, type Feedback } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StrategyReflection } from "@/components/StrategyReflection";
import { MyUsageWidget } from "@/components/MyUsageWidget";
import { FeedbackGeneratingBanner } from "@/components/FeedbackGeneratingBanner";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as ChartTooltip, Legend, ResponsiveContainer, ComposedChart, Bar } from "recharts";

type ScoreChartPoint = {
  date: string;
  score: number;
  count: number;
  hasEvidenceCap: boolean;
};

type SimulationSummary = {
  averageScore: number;
  totalIncidents: number;
};

function getSimSummary(personaRun: PersonaRun): SimulationSummary | null {
  const state = personaRun.simulationState as { summary?: { averageScore?: number; totalIncidents?: number } } | null;
  const summary = state?.summary;
  if (!summary) return null;
  return {
    averageScore: typeof summary.averageScore === 'number' ? summary.averageScore : 0,
    totalIncidents: typeof summary.totalIncidents === 'number' ? summary.totalIncidents : 0,
  };
}

type ScoreChartDotProps = {
  cx: number;
  cy: number;
  index: number;
  payload: ScoreChartPoint;
};

type EvaluationDimension = {
  id: string;
  key: string;
  name: string;
  description: string;
  icon?: string;
  color?: string;
  weight: number;
  minScore: number;
  maxScore: number;
};

type EvaluationCriteriaSet = {
  id: string;
  name: string;
  description?: string;
  dimensions: EvaluationDimension[];
};

const DEFAULT_DIMENSION_ICONS: Record<string, string> = {
  clarityLogic: "🎯",
  listeningEmpathy: "👂",
  appropriatenessAdaptability: "⚡",
  persuasivenessImpact: "🎪",
  strategicCommunication: "🎲"
};

const DEFAULT_DIMENSION_NAMES: Record<string, string> = {
  clarityLogic: "명확성 & 논리성",
  listeningEmpathy: "경청 & 공감",
  appropriatenessAdaptability: "적절성 & 상황 대응",
  persuasivenessImpact: "설득력 & 영향력",
  strategicCommunication: "전략적 커뮤니케이션"
};

const FA_TO_EMOJI: Record<string, string> = {
  'fa-solid fa-bullseye': '🎯',
  'fa-solid fa-heart': '❤️',
  'fa-solid fa-arrows-rotate': '🔄',
  'fa-solid fa-chart-line': '📈',
  'fa-solid fa-chess': '♟️',
  'fa-solid fa-comments': '💬',
  'fa-solid fa-handshake': '🤝',
  'fa-solid fa-brain': '🧠',
  'fa-solid fa-lightbulb': '💡',
  'fa-solid fa-star': '⭐',
};

const getDisplayIcon = (icon: string): string => {
  if (!icon) return '📊';
  if (icon.startsWith('fa-')) {
    return FA_TO_EMOJI[icon] || '📊';
  }
  return icon;
};

type ActiveTab = "roleplay-history" | "roleplay-analytics" | "personax-history";

export default function MyPage() {
  const { t, i18n } = useTranslation();
  const [activeTab, setActiveTab] = useState<ActiveTab>("roleplay-history");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [scenarioRunToDelete, setScenarioRunToDelete] = useState<string | null>(null);
  const [strategyReflectionRunId, setStrategyReflectionRunId] = useState<string | null>(null);
  const [selectedCriteriaSet, setSelectedCriteriaSet] = useState<string>("all");
  const { user } = useAuth();
  const { toast } = useToast();

  // 사용자의 피드백 조회
  const { data: feedbacks = [] } = useQuery<any[]>({
    queryKey: ['/api/feedbacks'],
    enabled: !!user,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 10,
  });

  // 사용자의 시나리오 실행 기록 조회 (personaRuns 포함)
  const { data: rawScenarioRuns = [], isLoading: scenarioRunsLoading } = useQuery<(ScenarioRun & { personaRuns: PersonaRun[] })[]>({
    queryKey: ['/api/scenario-runs'],
    enabled: !!user,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 10,
  });

  // 피드백 점수를 personaRun에 매핑
  const scenarioRuns = useMemo(() => {
    if (!feedbacks || feedbacks.length === 0) {
      return rawScenarioRuns;
    }

    // personaRunId -> feedback 점수 맵 생성
    const feedbackScores: Record<string, number> = {};
    feedbacks.forEach(f => {
      if (f.personaRunId) {
        feedbackScores[f.personaRunId] = f.overallScore || 0;
      }
    });

    // personaRun의 score가 null이면 피드백에서 가져오기
    return rawScenarioRuns.map(sr => ({
      ...sr,
      personaRuns: (sr.personaRuns || []).map(pr => ({
        ...pr,
        score: pr.score !== null ? pr.score : (feedbackScores[pr.id] || 0)
      }))
    }));
  }, [rawScenarioRuns, feedbacks]);

  // 시나리오 데이터 조회
  const { data: scenarios = [] } = useQuery<any[]>({
    queryKey: ['/api/scenarios', 'language', i18n.language],
    queryFn: async () => {
      const response = await apiRequest('GET', `/api/scenarios?lang=${encodeURIComponent(i18n.language)}`);
      return response.json();
    },
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });

  // 종합 분석 데이터 조회
  const { data: analyticsData } = useQuery<any>({
    queryKey: ['/api/analytics/summary'],
    enabled: !!user,
    staleTime: 1000 * 60,
    gcTime: 1000 * 60 * 5,
  });

  // 평가 기준 조회 (동적 차원 메타데이터)
  const { data: evaluationCriteria } = useQuery<EvaluationCriteriaSet>({
    queryKey: ['/api/evaluation-criteria/active'],
    staleTime: 1000 * 60 * 10,
  });

  const getDimensionName = useCallback((key: string): string => {
    const dimension = evaluationCriteria?.dimensions?.find(d => d.key === key);
    return dimension?.name || t(`myPage.dimension.${key}`, { defaultValue: DEFAULT_DIMENSION_NAMES[key] || key });
  }, [evaluationCriteria, t]);

  const formatDate = useCallback((value: string | Date) => {
    const locale = i18n.language === "zh" ? "zh-CN" : i18n.language === "ja" ? "ja-JP" : i18n.language === "en" ? "en-US" : "ko-KR";
    return new Intl.DateTimeFormat(locale, {
      year: "2-digit",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  }, [i18n.language]);

  const getDimensionIcon = useCallback((key: string): string => {
    const dimension = evaluationCriteria?.dimensions?.find(d => d.key === key);
    if (dimension?.icon) {
      const iconMap: Record<string, string> = {
        'fa-solid fa-bullseye': '🎯',
        'fa-solid fa-heart': '👂',
        'fa-solid fa-arrows-rotate': '⚡',
        'fa-solid fa-chart-line': '🎪',
        'fa-solid fa-chess': '🎲'
      };
      return iconMap[dimension.icon] || DEFAULT_DIMENSION_ICONS[key] || '📊';
    }
    return DEFAULT_DIMENSION_ICONS[key] || '📊';
  }, [evaluationCriteria]);

  // 시나리오 Map
  const scenariosMap = useMemo(() => 
    new Map(scenarios.map(s => [s.id, s])),
    [scenarios]
  );

  // 통계 계산
  const stats = useMemo(() => {
    const completedRuns = scenarioRuns.filter(sr => sr.status === 'completed');
    
    // ✨ feedbacks를 직접 기반으로 계산 (Analytics와 동일)
    const averageScore = feedbacks.length > 0
      ? Math.round(feedbacks.reduce((sum, f) => sum + (f.overallScore || 0), 0) / feedbacks.length)
      : 0;
    
    console.log('📊 MyPage Stats Debug:', {
      totalScenarioRuns: scenarioRuns.length,
      completedScenarioRuns: completedRuns.length,
      totalFeedbacks: feedbacks.length,
      averageScore,
    });
    
    return {
      totalScenarioRuns: scenarioRuns.length,
      completedScenarioRuns: completedRuns.length,
      averageScore,
      totalFeedbacks: feedbacks.length, // 모든 피드백 수
    };
  }, [scenarioRuns, feedbacks]);

  const getScoreColor = (score: number) => {
    if (score >= 80) return "text-green-600";
    if (score >= 60) return "text-yellow-600";
    return "text-red-600";
  };

  const getScoreBadge = (score: number) => {
    if (score >= 80) return t("myPage.score.excellent");
    if (score >= 60) return t("myPage.score.average");
    return t("myPage.score.needsImprovement");
  };

  // 시나리오 실행 삭제 mutation
  const deleteMutation = useMutation({
    mutationFn: async (scenarioRunId: string) => {
      return await apiRequest('DELETE', `/api/scenario-runs/${scenarioRunId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/scenario-runs'] });
      toast({
        title: t("myPage.toast.deleteComplete"),
        description: t("myPage.toast.deleteCompleteDescription"),
      });
      setDeleteDialogOpen(false);
      setScenarioRunToDelete(null);
    },
    onError: (error) => {
      console.error("삭제 실패:", error);
      toast({
        title: t("myPage.toast.deleteFailed"),
        description: t("myPage.toast.deleteFailedDescription"),
        variant: "destructive",
      });
    },
  });

  const handleDeleteClick = (scenarioRunId: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    setScenarioRunToDelete(scenarioRunId);
    setDeleteDialogOpen(true);
  };

  const handleDeleteConfirm = () => {
    if (scenarioRunToDelete) {
      deleteMutation.mutate(scenarioRunToDelete);
    }
  };

  // 전략 회고 제출 mutation
  const submitStrategyReflectionMutation = useMutation({
    mutationFn: async ({ runId, reflection, personaIds }: { runId: string; reflection: string; personaIds: string[] }) => {
      return await apiRequest('POST', `/api/scenario-runs/${runId}/strategy-reflection`, {
        strategyReflection: reflection,
        conversationOrder: personaIds
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/scenario-runs'] });
      toast({
        title: t("myPage.toast.reflectionSubmitted"),
        description: t("myPage.toast.reflectionSubmittedDescription"),
      });
      setStrategyReflectionRunId(null);
    },
    onError: (error) => {
      console.error("전략 회고 제출 실패:", error);
      toast({
        title: t("myPage.toast.submitFailed"),
        description: t("myPage.toast.submitFailedDescription"),
        variant: "destructive",
      });
    },
  });

  // 시나리오 정보 가져오기
  const getScenarioInfo = (scenarioId: string) => {
    const scenario = scenariosMap.get(scenarioId);
    return {
      title: scenario?.title || scenarioId,
      difficulty: scenario?.difficulty || 1,
      personas: scenario?.personas || [],
    };
  };

  // 시나리오별 시도 번호 계산 (persona_run이 있는 모든 scenario_run 포함)
  const scenarioAttemptNumbers = useMemo(() => {
    const attemptMap = new Map<string, number>();
    const scenarioCounters = new Map<string, number>();
    
    // ✨ persona_run이 있는 scenario_run을 시간순으로 정렬 (완료 여부 무관)
    const chronologicalRuns = [...scenarioRuns]
      .filter(sr => sr.personaRuns && sr.personaRuns.length > 0)
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
    
    chronologicalRuns.forEach(run => {
      const scenarioId = run.scenarioId;
      const currentCount = (scenarioCounters.get(scenarioId) || 0) + 1;
      scenarioCounters.set(scenarioId, currentCount);
      attemptMap.set(run.id, currentCount);
    });
    
    return attemptMap;
  }, [scenarioRuns]);

  // 시뮬레이션 점수 추이 데이터 (persona_runs.simulation_state 기반)
  const simScoreTrendData = useMemo(() => {
    const points: { label: string; simScore: number; incidents: number }[] = [];
    const sorted = [...scenarioRuns]
      .filter(sr => sr.personaRuns && sr.personaRuns.length > 0)
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());

    sorted.forEach((sr, idx) => {
      const summaries = (sr.personaRuns || [])
        .map(getSimSummary)
        .filter((s): s is SimulationSummary => s !== null);
      if (summaries.length === 0) return;
      const avgScore = Math.round(summaries.reduce((a, s) => a + s.averageScore, 0) / summaries.length);
      const totalIncidents = summaries.reduce((a, s) => a + s.totalIncidents, 0);
      const d = new Date(String(sr.startedAt));
      const label = `#${idx + 1} ${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
      points.push({ label, simScore: avgScore, incidents: totalIncidents });
    });
    return points;
  }, [scenarioRuns]);

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
        <div className="text-center">
          <p className="text-slate-600">{t("myPage.loginRequired")}</p>
          <Button onClick={() => window.location.href = '/home'} className="mt-4">
            {t("myPage.goHome")}
          </Button>
        </div>
      </div>
    );
  }

  if (scenarioRunsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin mx-auto mb-4 text-blue-600" />
          <p className="text-lg text-slate-700 font-medium">{t("myPage.loadingData")}</p>
          <p className="text-sm text-slate-500 mt-2">{t("myPage.pleaseWait")}</p>
        </div>
      </div>
    );
  }

  // ✨ persona_run이 있는 모든 scenario_run을 표시 (완료/진행중/시작 전 모두 포함)
  const displayableScenarioRuns = scenarioRuns
    .filter(sr => {
      // persona_run이 하나라도 있으면 표시 (상태 무관)
      return sr.personaRuns && sr.personaRuns.length > 0;
    })
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  // 롤플레이X (시나리오 기반) vs 페르소나X (자유 대화) 분리
  // PersonaX: __free_chat__ 또는 __user_persona__:* (특수 prefix로 시작하는 모든 ID)
  const isPersonaXScenario = (scenarioId: string) => isPersonaXScenarioId(scenarioId);
  const roleplayRuns = displayableScenarioRuns.filter(sr => !isPersonaXScenario(sr.scenarioId));
  const personaXRuns = displayableScenarioRuns.filter(sr => isPersonaXScenario(sr.scenarioId));

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader 
        variant="mypage"
        userName={user.name || user.email?.split('@')[0] || t("myPage.user")}
        userEmail={user.email}
        rightContent={
          <Button
            onClick={() => window.location.href = '/home'}
            variant="outline"
            data-testid="scenario-list-button"
            className="hidden sm:flex items-center gap-2"
          >
            <i className="fas fa-list"></i>
            {t("myPage.scenarioList")}
          </Button>
        }
      />

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-8">
        <FeedbackGeneratingBanner />
        {user?.role === "user" && <PrivacyPanel userId={user.id} />}
        {user?.id && <DevelopmentPlan key={user.id} owner={user.id} />}
        {user?.id && <MySkills owner={user.id} />}
        <MyUsageWidget className="mb-4 sm:mb-6" />
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ActiveTab)} className="space-y-4 sm:space-y-6">
          <TabsList className="grid w-full grid-cols-3 h-auto">
            <TabsTrigger value="roleplay-history" className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 py-2 px-1 text-xs sm:text-sm leading-tight" data-testid="history-tab">
              <MessageSquare className="w-4 h-4 flex-shrink-0" />
              <span className="text-center">{t("myPage.roleplay")}<br className="sm:hidden" /> {t("myPage.conversationHistory")}</span>
            </TabsTrigger>
            <TabsTrigger value="roleplay-analytics" className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 py-2 px-1 text-xs sm:text-sm leading-tight" data-testid="analytics-tab">
              <BarChart3 className="w-4 h-4 flex-shrink-0" />
              <span className="text-center">{t("myPage.roleplay")}<br className="sm:hidden" /> {t("myPage.overallAnalysis")}</span>
            </TabsTrigger>
            <TabsTrigger value="personax-history" className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2 py-2 px-1 text-xs sm:text-sm leading-tight">
              <Users className="w-4 h-4 flex-shrink-0" />
              <span className="text-center">{t("myPage.personaX")}<br className="sm:hidden" /> {t("myPage.conversationHistory")}</span>
            </TabsTrigger>
          </TabsList>

          {/* 롤플레이X 대화기록 탭 */}
          <TabsContent value="roleplay-history" className="space-y-6">
                <Card>
                  <CardContent className="pt-6">
                    {roleplayRuns.length === 0 ? (
                      <div className="text-center py-8">
                        <div className="text-slate-600">{t("myPage.emptyRoleplayHistory")}</div>
                        <Button 
                          onClick={() => window.location.href = '/home'}
                          className="mt-4"
                          data-testid="start-conversation-button"
                        >
                          {t("myPage.startFirstConversation")}
                        </Button>
                      </div>
                    ) : (
                      <Accordion type="multiple" className="w-full">
                        {roleplayRuns.map((scenarioRun) => {
                          const scenarioInfo = getScenarioInfo(scenarioRun.scenarioId);
                          const attemptNumber = scenarioAttemptNumbers.get(scenarioRun.id) || 1;
                          
                          const hasMultiplePersonas = scenarioInfo.personas?.length > 1;
                          const isScenarioCompleted = hasMultiplePersonas 
                            ? (scenarioRun.status === 'completed' && !!scenarioRun.strategyReflection)
                            : scenarioRun.status === 'completed';
                          
                          return (
                            <AccordionItem 
                              key={scenarioRun.id} 
                              value={scenarioRun.id} 
                              data-testid={`scenario-run-${scenarioRun.id}`}
                              className="border rounded-xl mb-3 overflow-hidden shadow-sm"
                            >
                              <div className="flex items-center justify-between border-b">
                                <AccordionTrigger className="hover:no-underline flex-1 py-3">
                                  <div className="flex flex-col items-start gap-1 text-left w-full pr-1">
                                    <h3 className="font-semibold text-slate-900">{scenarioInfo.title}</h3>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-xs text-slate-500 flex items-center gap-1">
                                        <CalendarDays className="w-3 h-3" />
                                        {formatDate(scenarioRun.startedAt)}
                                      </span>
                                      <Badge variant="outline" className="text-xs py-0 bg-purple-50 text-purple-700 border-purple-200">
                                        {t("myPage.difficulty", { value: scenarioRun.difficulty || scenarioInfo.difficulty })}
                                      </Badge>
                                      <Badge variant="outline" className="text-xs py-0 bg-blue-50 text-blue-700 border-blue-200">
                                        #{attemptNumber}회
                                      </Badge>
                                      {(scenarioRun as any).isScenarioDeleted && (
                                        <Badge variant="outline" className="text-xs py-0 bg-red-50 text-red-600 border-red-200">{t("myPage.deleted")}</Badge>
                                      )}
                                      {isScenarioCompleted ? (
                                        <Badge className="text-xs py-0 bg-green-600">{t("myPage.completed")}</Badge>
                                      ) : (
                                        <Badge className="text-xs py-0 bg-yellow-600">{t("myPage.inProgress")}</Badge>
                                      )}
                                      {(() => {
                                        const runs = scenarioRun.personaRuns || [];
                                        const summaries = runs.map(getSimSummary).filter((s): s is SimulationSummary => s !== null);
                                        const totalIncidents = summaries.reduce((sum, s) => sum + s.totalIncidents, 0);
                                        const scoredSummaries = summaries.filter(s => s.averageScore > 0);
                                        const avgSimScore = scoredSummaries.length > 0
                                          ? scoredSummaries.reduce((sum, s) => sum + s.averageScore, 0) / scoredSummaries.length
                                          : null;
                                        return (
                                          <>
                                            {avgSimScore !== null && (
                                              <Badge variant="outline" className="text-xs py-0 bg-cyan-50 text-cyan-700 border-cyan-200 flex items-center gap-0.5">
                                                <TrendingUp className="w-2.5 h-2.5" />
                                                {t("myPage.simulationScore", { score: avgSimScore.toFixed(0) })}
                                              </Badge>
                                            )}
                                            {totalIncidents > 0 && (
                                              <Badge variant="outline" className="text-xs py-0 bg-orange-50 text-orange-700 border-orange-200 flex items-center gap-0.5">
                                                <Zap className="w-2.5 h-2.5" />
                                                {t("myPage.incidentCount", { count: totalIncidents })}
                                              </Badge>
                                            )}
                                          </>
                                        );
                                      })()}
                                    </div>
                                  </div>
                                </AccordionTrigger>
                                <button
                                  onClick={(e) => handleDeleteClick(scenarioRun.id, e)}
                                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-red-600 hover:text-red-700 active:text-red-800 hover:bg-red-50 active:bg-red-100 rounded transition-colors mr-1"
                                  data-testid={`delete-scenario-run-${scenarioRun.id}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                              <AccordionContent>
                                <ScenarioRunDetails 
                                  scenarioRun={scenarioRun} 
                                  scenarioInfo={scenarioInfo}
                                  personaRuns={scenarioRun.personaRuns || []}
                                  setStrategyReflectionRunId={setStrategyReflectionRunId}
                                  isScenarioDeleted={(scenarioRun as any).isScenarioDeleted || false}
                                />
                              </AccordionContent>
                            </AccordionItem>
                          );
                        })}
                      </Accordion>
                    )}
                  </CardContent>
                </Card>
          </TabsContent>

          {/* 롤플레이X 종합분석 탭 */}
          <TabsContent value="roleplay-analytics" className="space-y-6">
            {!analyticsData ? (
              <div className="text-center py-8">
                <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2" />
                <p className="text-slate-600">{t("myPage.loadingAnalytics")}</p>
              </div>
            ) : (
              <>
                <TooltipProvider>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
                    {/* Overall Score */}
                    <Card>
                      <CardHeader className="pb-2 sm:pb-3">
                        <CardTitle className="text-xs sm:text-sm font-medium text-slate-600 flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                          <span className="truncate">{t("myPage.overallScore")}</span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="pt-0">
                        <div className="flex flex-wrap items-end gap-2">
                          <div className="text-3xl sm:text-4xl font-bold text-slate-900">
                            {Number(analyticsData.averageScore).toFixed(1)}
                          </div>
                          <div className={`px-2 py-0.5 rounded-full text-xs font-semibold mb-1 ${analyticsData.overallGrade?.startsWith('A') ? 'text-green-600 bg-green-50' : analyticsData.overallGrade === 'B' ? 'text-blue-600 bg-blue-50' : analyticsData.overallGrade === 'C' ? 'text-yellow-600 bg-yellow-50' : 'text-red-600 bg-red-50'}`}>
                            {t("myPage.grade", { grade: analyticsData.overallGrade })}
                          </div>
                        </div>
                        <Progress value={analyticsData.averageScore} className="mt-3" />
                      </CardContent>
                    </Card>

                    {/* Sessions Count */}
                    <Card>
                      <CardHeader className="pb-2 sm:pb-3">
                        <CardTitle className="text-xs sm:text-sm font-medium text-slate-600 flex items-center gap-1.5">
                          <BarChart3 className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                          <span className="truncate">{t("myPage.completedScenarios")}</span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="pt-0">
                        <div className="text-2xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                          {analyticsData.completedSessions !== undefined ? `${analyticsData.completedSessions}/${analyticsData.totalSessions}` : analyticsData.totalSessions}
                        </div>
                        <p className="text-xs text-slate-500 mt-2 truncate">
                          {analyticsData.lastSessionDate && (
                            <>{t("myPage.lastSession", { date: new Date(analyticsData.lastSessionDate).toLocaleDateString(i18n.language === "zh" ? "zh-CN" : i18n.language === "ja" ? "ja-JP" : i18n.language === "en" ? "en-US" : "ko-KR") })}</>
                          )}
                        </p>
                      </CardContent>
                    </Card>

                    {/* Progress Trend */}
                    <Card>
                      <CardHeader className="pb-2 sm:pb-3">
                        <CardTitle className="text-xs sm:text-sm font-medium text-slate-600 flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                          <span className="truncate">{t("myPage.growthTrend")}</span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="pt-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {analyticsData.progressTrend === 'improving' ? <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-green-600 flex-shrink-0" /> : analyticsData.progressTrend === 'declining' ? <TrendingDown className="w-4 h-4 sm:w-5 sm:h-5 text-red-600 flex-shrink-0" /> : <Minus className="w-4 h-4 sm:w-5 sm:h-5 text-slate-600 flex-shrink-0" />}
                          <div className={`px-2 py-0.5 rounded-full text-xs font-semibold ${analyticsData.progressTrend === 'improving' ? 'text-green-600 bg-green-50' : analyticsData.progressTrend === 'declining' ? 'text-red-600 bg-red-50' : 'text-slate-600 bg-slate-50'}`}>
                            {analyticsData.progressTrend === 'improving' ? t("myPage.trend.improving") : analyticsData.progressTrend === 'declining' ? t("myPage.trend.declining") : analyticsData.progressTrend === 'stable' ? t("myPage.trend.stable") : t("myPage.trend.neutral")}
                          </div>
                        </div>
                        <p className="text-xs text-slate-500 mt-2">
                          {analyticsData.progressTrend === 'improving' && t("myPage.trend.improvingHint")}
                          {analyticsData.progressTrend === 'declining' && t("myPage.trend.practiceNeeded")}
                          {analyticsData.progressTrend === 'stable' && t("myPage.trend.stableHint")}
                          {analyticsData.progressTrend === 'neutral' && t("myPage.trend.collecting")}
                        </p>
                      </CardContent>
                    </Card>

                    {/* Total Feedbacks */}
                    <Card>
                      <CardHeader className="pb-2 sm:pb-3">
                        <CardTitle className="text-xs sm:text-sm font-medium text-slate-600 flex items-center gap-1.5">
                          <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                          <span className="truncate">{t("myPage.totalFeedback")}</span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="pt-0">
                        <div className="text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                          {analyticsData.totalFeedbacks || 0}
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                </TooltipProvider>

                {/* Category Breakdown */}
                <Card>
                  <CardHeader>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <CardTitle>{t("myPage.categoryAverageScore")}</CardTitle>
                        <CardDescription>
                          {analyticsData.criteriaDetails && analyticsData.criteriaDetails.length > 0 
                            ? t("myPage.criteriaAnalysis", { count: analyticsData.criteriaDetails.length })
                            : t("myPage.dimensionAnalysis")}
                        </CardDescription>
                      </div>
                      {analyticsData.usedCriteriaSets && analyticsData.usedCriteriaSets.length >= 1 && (
                        <div className="flex items-center gap-2">
                          <Filter className="w-4 h-4 text-slate-500 flex-shrink-0" />
                          <Select value={selectedCriteriaSet} onValueChange={setSelectedCriteriaSet}>
                            <SelectTrigger className="w-full sm:w-[240px]">
                              <SelectValue placeholder={t("myPage.selectCriteriaSet")} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">{t("myPage.allCriteria", { count: analyticsData.totalFeedbacks })}</SelectItem>
                              {analyticsData.usedCriteriaSets.map((criteriaSet: any) => (
                                <SelectItem key={criteriaSet.id} value={criteriaSet.id}>
                                  {criteriaSet.name} ({criteriaSet.feedbackCount}회)
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-6">
                      {/* 새로운 criteriaDetails 사용 (있는 경우) */}
                      {analyticsData.criteriaDetails && analyticsData.criteriaDetails.length > 0 ? (
                        (selectedCriteriaSet === "all" 
                          ? analyticsData.criteriaDetails 
                          : analyticsData.criteriaDetailsBySet?.[selectedCriteriaSet] || []
                        ).map((criteria: any) => (
                          <div key={criteria.key}>
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xl">{getDisplayIcon(criteria.icon)}</span>
                                <span className="font-medium text-slate-900">
                                  {criteria.name}
                                </span>
                                <Badge variant="outline" className="text-xs bg-slate-50">
                                  {t("myPage.evaluationCount", { count: criteria.evaluationCount })}
                                </Badge>
                              </div>
                              <span className="text-lg font-semibold text-slate-900">
                                {criteria.averageScore.toFixed(1)} / 10.0
                              </span>
                            </div>
                            <Progress value={criteria.averageScore * 10} className="h-3" />
                          </div>
                        ))
                      ) : (
                        /* 기존 categoryAverages 호환 (구버전 데이터) */
                        Object.entries(analyticsData.categoryAverages || {}).map(([key, value]) => (
                          <div key={key}>
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xl">{getDimensionIcon(key)}</span>
                                <span className="font-medium text-slate-900">
                                  {getDimensionName(key)}
                                </span>
                              </div>
                              <span className="text-lg font-semibold text-slate-900">
                                {(value as number).toFixed(1)} / 10.0
                              </span>
                            </div>
                            <Progress value={(value as number) * 10} className="h-3" />
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Score History Chart */}
                {analyticsData.scoreHistory && analyticsData.scoreHistory.length > 1 && (
                  <Card>
                    <CardHeader>
                      <CardTitle>{t("myPage.scoreTrend")}</CardTitle>
                      <CardDescription>{t("myPage.scoreTrendDescription")}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="w-full h-80">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart
                            data={Object.entries(
                              analyticsData.scoreHistory.reduce((acc: Record<string, any>, entry: any) => {
                                const dateKey = entry.date;
                                if (!acc[dateKey]) {
                                  acc[dateKey] = { scores: [], date: dateKey, hasEvidenceCap: false };
                                }
                                acc[dateKey].scores.push(entry.score);
                                if (entry.hasEvidenceCap) acc[dateKey].hasEvidenceCap = true;
                                return acc;
                              }, {})
                            )
                            .sort((a, b) => a[0].localeCompare(b[0]))
                            .map(([_, data]) => {
                              const typedData = data as { date: string; scores: number[]; hasEvidenceCap: boolean };
                              const [year, month, day] = typedData.date.split('-');
                              return {
                                date: `${month}.${day}`,
                                score: Math.round(typedData.scores.reduce((a: number, b: number) => a + b, 0) / typedData.scores.length),
                                count: typedData.scores.length,
                                hasEvidenceCap: typedData.hasEvidenceCap
                              };
                            })}
                            margin={{ top: 5, right: 30, left: 0, bottom: 5 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                            <XAxis dataKey="date" stroke="#64748b" style={{ fontSize: '12px' }} />
                            <YAxis stroke="#64748b" domain={[0, 100]} style={{ fontSize: '12px' }} />
                            <ChartTooltip
                              contentStyle={{
                                backgroundColor: '#fff',
                                border: '1px solid #e2e8f0',
                                borderRadius: '8px',
                                padding: '8px 12px'
                              }}
                              formatter={(value: any) => [t("myPage.scoreValue", { score: value }), t("myPage.averageScore")]}
                              labelFormatter={(label, payload) => {
                                const entry = payload?.[0]?.payload as ScoreChartPoint | undefined;
                                if (entry?.hasEvidenceCap) {
                                  return t("myPage.evidenceCapTooltip", { label });
                                }
                                return label;
                              }}
                              labelStyle={{ color: '#1e293b' }}
                            />
                            <Legend wrapperStyle={{ paddingTop: '20px' }} formatter={() => t("myPage.dailyAverageScore")} />
                            <Line
                              type="monotone"
                              dataKey="score"
                              stroke="#2563eb"
                              strokeWidth={3}
                              dot={(props: ScoreChartDotProps) => {
                                const { cx, cy, payload, index } = props;
                                if (payload?.hasEvidenceCap) {
                                  return (
                                    <circle
                                      key={`dot-cap-${index}`}
                                      cx={cx}
                                      cy={cy}
                                      r={7}
                                      fill="#f97316"
                                      stroke="#ea580c"
                                      strokeWidth={2}
                                    />
                                  );
                                }
                                return <circle key={`dot-${index}`} cx={cx} cy={cy} r={5} fill="#2563eb" />;
                              }}
                              activeDot={{ r: 8 }}
                              isAnimationActive={true}
                            />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                      {analyticsData.scoreHistory.some((e: { hasEvidenceCap?: boolean }) => e.hasEvidenceCap) && (
                        <div className="mt-3 flex items-center gap-2 text-xs text-orange-600 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
                          <span className="shrink-0">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                          </span>
                          <span>{t("myPage.evidenceCapNote")}</span>
                        </div>
                      )}
                      <div className="mt-4 grid grid-cols-3 gap-4 text-sm">
                        <div className="p-3 bg-slate-50 rounded-lg">
                          <div className="text-slate-600 mb-1">{t("myPage.highestScore")}</div>
                          <div className="text-2xl font-bold text-slate-900">
                            {Math.max(...analyticsData.scoreHistory.map((e: any) => e.score))}
                          </div>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-lg">
                          <div className="text-slate-600 mb-1">{t("myPage.lowestScore")}</div>
                          <div className="text-2xl font-bold text-slate-900">
                            {Math.min(...analyticsData.scoreHistory.map((e: any) => e.score))}
                          </div>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-lg">
                          <div className="text-slate-600 mb-1">{t("myPage.scoreRange")}</div>
                          <div className="text-2xl font-bold text-slate-900">
                            {Math.max(...analyticsData.scoreHistory.map((e: any) => e.score)) - Math.min(...analyticsData.scoreHistory.map((e: any) => e.score))}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Simulation Score Trend Chart */}
                {simScoreTrendData.length > 1 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-cyan-600" />
                        {t("myPage.simulationScoreTrend")}
                      </CardTitle>
                      <CardDescription>{t("myPage.simulationScoreTrendDescription")}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="w-full h-80">
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart data={simScoreTrendData} margin={{ top: 5, right: 30, left: 0, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                            <XAxis dataKey="label" stroke="#64748b" style={{ fontSize: '11px' }} />
                            <YAxis yAxisId="score" stroke="#64748b" domain={[0, 100]} style={{ fontSize: '12px' }} />
                            <YAxis yAxisId="incidents" orientation="right" stroke="#f97316" style={{ fontSize: '12px' }} allowDecimals={false} />
                            <ChartTooltip
                              contentStyle={{ backgroundColor: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 12px' }}
                              formatter={(value: any, name: string) => {
                                if (name === 'simScore') return [t("myPage.scoreValue", { score: value }), t("myPage.simulationScoreLabel")];
                                if (name === 'incidents') return [t("myPage.incidentCount", { count: value }), t("myPage.incidentCountLabel")];
                                return [value, name];
                              }}
                              labelStyle={{ color: '#1e293b' }}
                            />
                            <Legend wrapperStyle={{ paddingTop: '20px' }} formatter={(value) => value === 'simScore' ? t("myPage.npcManagementScore") : t("myPage.incidentsLabel")} />
                            <Bar yAxisId="incidents" dataKey="incidents" fill="#fed7aa" stroke="#f97316" strokeWidth={1} name="incidents" barSize={20} />
                            <Line yAxisId="score" type="monotone" dataKey="simScore" stroke="#0891b2" strokeWidth={3} dot={{ r: 5, fill: '#0891b2' }} activeDot={{ r: 8 }} isAnimationActive={true} name="simScore" />
                          </ComposedChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-4 text-sm">
                        <div className="p-3 bg-slate-50 rounded-lg">
                          <div className="text-slate-600 mb-1">{t("myPage.highestScore")}</div>
                          <div className="text-2xl font-bold text-slate-900">{Math.max(...simScoreTrendData.map(d => d.simScore))}</div>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-lg">
                          <div className="text-slate-600 mb-1">{t("myPage.lowestScore")}</div>
                          <div className="text-2xl font-bold text-slate-900">{Math.min(...simScoreTrendData.map(d => d.simScore))}</div>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-lg">
                          <div className="text-slate-600 mb-1">{t("myPage.totalIncidents")}</div>
                          <div className="text-2xl font-bold text-slate-900">{simScoreTrendData.reduce((a, d) => a + d.incidents, 0)}<span className="text-sm font-normal text-slate-500 ml-1">건</span></div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Strengths and Improvements */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Top Strengths */}
                  {analyticsData.topStrengths && analyticsData.topStrengths.length > 0 && (
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-green-600">{t("myPage.topStrengths")}</CardTitle>
                        <CardDescription>{t("myPage.topStrengthsDescription")}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-4">
                          {analyticsData.topStrengths.map((strength: any, index: number) => (
                            <div key={index} className="pb-3 border-b last:border-b-0">
                              <div className="flex items-center gap-3 mb-2">
                                <Badge className="bg-green-50 text-green-700 border-green-200 shrink-0">
                                  {strength.count}회
                                </Badge>
                                <p className="font-semibold text-slate-900 text-sm">{strength.category}</p>
                              </div>
                              {strength.items && strength.items.length > 0 && (
                                <div className="ml-12 space-y-1">
                                  {strength.items.map((item: string, itemIndex: number) => (
                                    <p key={itemIndex} className="text-xs text-slate-600 leading-relaxed">
                                      • {item}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {/* Top Improvements */}
                  {analyticsData.topImprovements && analyticsData.topImprovements.length > 0 && (
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-orange-600">{t("myPage.improvementAreas")}</CardTitle>
                        <CardDescription>{t("myPage.improvementAreasDescription")}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-4">
                          {analyticsData.topImprovements.map((improvement: any, index: number) => (
                            <div key={index} className="pb-3 border-b last:border-b-0">
                              <div className="flex items-center gap-3 mb-2">
                                <Badge className="bg-orange-50 text-orange-700 border-orange-200 shrink-0">
                                  {improvement.count}회
                                </Badge>
                                <p className="font-semibold text-slate-900 text-sm">{improvement.category}</p>
                              </div>
                              {improvement.items && improvement.items.length > 0 && (
                                <div className="ml-12 space-y-1">
                                  {improvement.items.map((item: string, itemIndex: number) => (
                                    <p key={itemIndex} className="text-xs text-slate-600 leading-relaxed">
                                      • {item}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </div>
              </>
            )}
          </TabsContent>

          {/* 페르소나X 대화기록 탭 */}
          <TabsContent value="personax-history" className="space-y-6">
            <Card>
              <CardContent className="pt-6">
                {personaXRuns.length === 0 ? (
                  <div className="text-center py-8">
                    <div className="text-slate-600">{t("myPage.emptyPersonaHistory")}</div>
                    <Button
                      onClick={() => window.location.href = '/home'}
                      className="mt-4"
                    >
                      {t("myPage.startPersonaConversation")}
                    </Button>
                  </div>
                ) : (
                  <Accordion type="multiple" className="w-full">
                    {personaXRuns.map((scenarioRun) => {
                      const attemptNumber = scenarioAttemptNumbers.get(scenarioRun.id) || 1;
                      const firstPersonaRun = scenarioRun.personaRuns?.[0];
                      const personaDisplayName = firstPersonaRun?.personaName || firstPersonaRun?.personaId || t("myPage.persona");
                      const isCompleted = scenarioRun.status === 'completed';

                      return (
                        <AccordionItem
                          key={scenarioRun.id}
                          value={scenarioRun.id}
                          data-testid={`scenario-run-${scenarioRun.id}`}
                        >
                          <div className="flex items-center justify-between border-b">
                            <AccordionTrigger className="hover:no-underline flex-1 py-3">
                              <div className="flex flex-col items-start gap-1 text-left w-full pr-1">
                                <h3 className="font-semibold text-slate-900">{personaDisplayName}</h3>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs text-slate-500 flex items-center gap-1">
                                    <CalendarDays className="w-3 h-3" />
                                    {formatDate(scenarioRun.startedAt)}
                                  </span>
                                  <Badge variant="outline" className="text-xs py-0 bg-blue-50 text-blue-700 border-blue-200">
                                    #{attemptNumber}회
                                  </Badge>
                                  {isCompleted ? (
                                    <Badge className="text-xs py-0 bg-green-600">{t("myPage.completed")}</Badge>
                                  ) : (
                                    <Badge className="text-xs py-0 bg-yellow-600">{t("myPage.inProgress")}</Badge>
                                  )}
                                </div>
                              </div>
                            </AccordionTrigger>
                            <button
                              onClick={(e) => handleDeleteClick(scenarioRun.id, e)}
                              className="p-2 text-red-600 hover:text-red-700 hover:bg-red-50 rounded transition-colors mr-2 flex-shrink-0"
                              data-testid={`delete-scenario-run-${scenarioRun.id}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <AccordionContent>
                            <ScenarioRunDetails
                              scenarioRun={scenarioRun}
                              scenarioInfo={{ title: personaDisplayName, difficulty: 1, personas: [] }}
                              personaRuns={scenarioRun.personaRuns || []}
                              setStrategyReflectionRunId={setStrategyReflectionRunId}
                              isScenarioDeleted={false}
                            />
                          </AccordionContent>
                        </AccordionItem>
                      );
                    })}
                  </Accordion>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      {/* 삭제 확인 다이얼로그 */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("myPage.deleteRunTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("myPage.deleteRunDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteConfirm}
              className="bg-red-600 hover:bg-red-700"
              data-testid="confirm-delete-button"
            >
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 전략 회고 다이얼로그 */}
      {strategyReflectionRunId && (() => {
        const scenarioRun = scenarioRuns.find(sr => sr.id === strategyReflectionRunId);
        if (!scenarioRun) return null;
        
        const scenario = scenariosMap.get(scenarioRun.scenarioId);
        if (!scenario) return null;
        
        const completedPersonaRuns = scenarioRun.personaRuns.filter(pr => pr.status === 'completed');
        const completedPersonaIds = completedPersonaRuns.map(pr => pr.personaId);
        
        return (
          <Dialog open={true} onOpenChange={() => setStrategyReflectionRunId(null)}>
            <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
              <StrategyReflection
                personas={scenario.personas || []}
                completedPersonaIds={completedPersonaIds}
                onSubmit={async (reflection) => {
                  await submitStrategyReflectionMutation.mutateAsync({
                    runId: strategyReflectionRunId,
                    reflection,
                    personaIds: completedPersonaIds
                  });
                }}
                scenarioTitle={scenario.title}
              />
            </DialogContent>
          </Dialog>
        );
      })()}
    </div>
  );
}

// 시나리오 실행 상세 컴포넌트
function ScenarioRunDetails({ 
  scenarioRun, 
  scenarioInfo, 
  personaRuns,
  setStrategyReflectionRunId,
  isScenarioDeleted = false
}: { 
  scenarioRun: ScenarioRun; 
  scenarioInfo: any; 
  personaRuns: PersonaRun[];
  setStrategyReflectionRunId: (id: string) => void;
  isScenarioDeleted?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [showStrategyFeedback, setShowStrategyFeedback] = useState(false);
  const locale = i18n.language === "zh" ? "zh-CN" : i18n.language === "ja" ? "ja-JP" : i18n.language === "en" ? "en-US" : "ko-KR";
  const formatDate = (value: string | Date) => new Intl.DateTimeFormat(locale, {
    year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value));
  
  // ✨ 개선: 이미 부모에서 받아온 personaRuns 사용 (중복 쿼리 제거)
  const { data: scenarios = [] } = useQuery<any[]>({
    queryKey: ['/api/scenarios'],
    staleTime: 1000 * 60 * 30,
  });

  const scenario = scenarios.find(s => s.id === scenarioRun.scenarioId);

  const completedPersonaRuns = personaRuns.filter(pr => pr.status === 'completed');
  const hasMultiplePersonas = scenario?.personas && scenario.personas.length >= 2;
  const showStrategyReflectionButton = hasMultiplePersonas && !scenarioRun.strategyReflection && completedPersonaRuns.length >= 2;

  // sequenceAnalysis 데이터 (전략 평가 결과)
  const sequenceAnalysis = scenarioRun.sequenceAnalysis as {
    strategicScore?: number;
    strategicRationale?: string;
    sequenceEffectiveness?: string;
    alternativeApproaches?: string[];
    strategicInsights?: string;
    strengths?: string[];
    improvements?: string[];
  } | null;

  const getScoreGrade = (score: number) => {
    if (score >= 90) return { grade: 'S', color: 'text-purple-600 bg-purple-100', label: t('myPage.gradeLabel.excellent') };
    if (score >= 80) return { grade: 'A', color: 'text-green-600 bg-green-100', label: t('myPage.gradeLabel.veryGood') };
    if (score >= 70) return { grade: 'B', color: 'text-blue-600 bg-blue-100', label: t('myPage.gradeLabel.good') };
    if (score >= 60) return { grade: 'C', color: 'text-yellow-600 bg-yellow-100', label: t('myPage.gradeLabel.average') };
    return { grade: 'D', color: 'text-red-600 bg-red-100', label: t('myPage.gradeLabel.needsImprovement') };
  };

  return (
    <div className="space-y-4 pt-3">
      {/* 전략 회고가 있는 경우 */}
      {scenarioRun.strategyReflection && (
        <div className="bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-lg p-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h5 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                <Target className="w-4 h-4 text-green-600" />
                {t("myPage.strategyReflection")}
              </h5>
              {sequenceAnalysis && (
                <div className="flex items-center gap-2 flex-wrap">
                  {sequenceAnalysis.strategicScore !== undefined && (
                    <Badge className={`${getScoreGrade(sequenceAnalysis.strategicScore).color} border-0 font-bold`}>
                      {getScoreGrade(sequenceAnalysis.strategicScore).grade} ({Number(sequenceAnalysis.strategicScore).toFixed(1)}점)
                    </Badge>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowStrategyFeedback(true)}
                    className="text-xs bg-white hover:bg-purple-50 border-purple-300 text-purple-700"
                    data-testid={`strategy-feedback-button-${scenarioRun.id}`}
                  >
                    <Lightbulb className="w-3 h-3 mr-1" />
                    {t("myPage.viewAiStrategyEvaluation")}
                  </Button>
                </div>
              )}
            </div>
            <p className="text-sm text-slate-600 whitespace-pre-wrap leading-relaxed">
              {scenarioRun.strategyReflection}
            </p>
          </div>
        </div>
      )}
      
      {/* 전략 회고 작성 버튼 */}
      {showStrategyReflectionButton && (
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg p-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1">
              <h5 className="text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">
                <Target className="w-4 h-4 text-blue-600" />
                {t("myPage.writeStrategyReflection")}
              </h5>
              <p className="text-xs text-slate-600">
                {t("myPage.reflectionPrompt", { count: completedPersonaRuns.length })}
              </p>
            </div>
            <Button
              variant="default"
              size="sm"
              onClick={() => setStrategyReflectionRunId(scenarioRun.id)}
              data-testid={`strategy-reflection-button-${scenarioRun.id}`}
              className="bg-blue-600 hover:bg-blue-700 w-full sm:w-auto"
            >
              {t("myPage.writeReflection")}
            </Button>
          </div>
        </div>
      )}
      
      {/* 전략 평가 다이얼로그 */}
      <Dialog open={showStrategyFeedback} onOpenChange={setShowStrategyFeedback}>
        <DialogContent className="w-[95vw] max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <Lightbulb className="w-5 h-5 text-purple-600" />
              {t("myPage.aiStrategyEvaluation")}
            </DialogTitle>
          </DialogHeader>
          
          {sequenceAnalysis && (
            <div className="space-y-6 mt-4">
              {/* 전략 점수 */}
              {sequenceAnalysis.strategicScore !== undefined && (
                <div className="text-center p-6 bg-gradient-to-r from-purple-50 to-indigo-50 rounded-xl border border-purple-200">
                  <div className="text-5xl font-bold text-purple-700 mb-2">
                    {Number(sequenceAnalysis.strategicScore).toFixed(1)}
                    <span className="text-2xl text-purple-500">/100</span>
                  </div>
                  <Badge className={`${getScoreGrade(sequenceAnalysis.strategicScore).color} text-sm px-3 py-1`}>
                    {getScoreGrade(sequenceAnalysis.strategicScore).label}
                  </Badge>
                </div>
              )}

              {/* 전략적 근거 */}
              {sequenceAnalysis.strategicRationale && (
                <div className="p-4 bg-slate-50 rounded-lg border">
                  <h4 className="font-semibold text-slate-800 mb-2 flex items-center gap-2">
                    <Target className="w-4 h-4 text-slate-600" />
                    {t("myPage.strategicRationale")}
                  </h4>
                  <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap">
                    {sequenceAnalysis.strategicRationale}
                  </p>
                </div>
              )}

              {/* 순서 효과성 */}
              {sequenceAnalysis.sequenceEffectiveness && (
                <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
                  <h4 className="font-semibold text-blue-800 mb-2 flex items-center gap-2">
                    <ArrowRight className="w-4 h-4 text-blue-600" />
                    {t("myPage.sequenceEffectiveness")}
                  </h4>
                  <p className="text-sm text-blue-700 leading-relaxed whitespace-pre-wrap">
                    {sequenceAnalysis.sequenceEffectiveness}
                  </p>
                </div>
              )}

              {/* 강점 & 개선점 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sequenceAnalysis.strengths && sequenceAnalysis.strengths.length > 0 && (
                  <div className="p-4 bg-green-50 rounded-lg border border-green-200">
                    <h4 className="font-semibold text-green-800 mb-3 flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-green-600" />
                      {t("myPage.strengths")}
                    </h4>
                    <ul className="space-y-2">
                      {sequenceAnalysis.strengths.map((strength, idx) => (
                        <li key={idx} className="text-sm text-green-700 flex items-start gap-2">
                          <span className="text-green-500 mt-1">•</span>
                          <span>{strength}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {sequenceAnalysis.improvements && sequenceAnalysis.improvements.length > 0 && (
                  <div className="p-4 bg-amber-50 rounded-lg border border-amber-200">
                    <h4 className="font-semibold text-amber-800 mb-3 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600" />
                      {t("myPage.improvements")}
                    </h4>
                    <ul className="space-y-2">
                      {sequenceAnalysis.improvements.map((improvement, idx) => (
                        <li key={idx} className="text-sm text-amber-700 flex items-start gap-2">
                          <span className="text-amber-500 mt-1">•</span>
                          <span>{improvement}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* 대안적 접근법 */}
              {sequenceAnalysis.alternativeApproaches && sequenceAnalysis.alternativeApproaches.length > 0 && (
                <div className="p-4 bg-indigo-50 rounded-lg border border-indigo-200">
                  <h4 className="font-semibold text-indigo-800 mb-3 flex items-center gap-2">
                    <Lightbulb className="w-4 h-4 text-indigo-600" />
                    {t("myPage.alternativeApproaches")}
                  </h4>
                  <ul className="space-y-2">
                    {sequenceAnalysis.alternativeApproaches.map((approach, idx) => (
                      <li key={idx} className="text-sm text-indigo-700 flex items-start gap-2">
                        <span className="font-semibold text-indigo-500">{idx + 1}.</span>
                        <span>{approach}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 전략적 통찰 */}
              {sequenceAnalysis.strategicInsights && (
                <div className="p-4 bg-purple-50 rounded-lg border border-purple-200">
                  <h4 className="font-semibold text-purple-800 mb-2 flex items-center gap-2">
                    <Star className="w-4 h-4 text-purple-600" />
                    {t("myPage.strategicInsights")}
                  </h4>
                  <p className="text-sm text-purple-700 leading-relaxed whitespace-pre-wrap">
                    {sequenceAnalysis.strategicInsights}
                  </p>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      
      {/* 삭제된 시나리오 안내 메시지 */}
      {isScenarioDeleted && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-3">
          <div className="flex items-center gap-2 text-red-700">
            <AlertCircle className="w-4 h-4" />
            <span className="text-sm font-medium">{t("myPage.deletedScenarioNotice")}</span>
          </div>
        </div>
      )}

      {/* 모든 페르소나들 (시작 전/진행 중/완료) */}
      <div className="space-y-2">
        <h5 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-600" />
          {t("myPage.personaList", { count: isScenarioDeleted ? personaRuns.length : (scenario?.personas?.length || 0) })}
        </h5>
        <div className="space-y-2">
          {isScenarioDeleted ? (
            personaRuns.map((personaRun: PersonaRun) => {
              const isCompleted = personaRun.status === 'completed';
              const isActive = personaRun.status === 'active';
              const snapshot = personaRun.personaSnapshot as any;
              
              return (
                <div 
                  key={personaRun.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 bg-white border rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold ${
                      isCompleted ? 'bg-green-100 text-green-600' :
                      isActive ? 'bg-yellow-100 text-yellow-600' :
                      'bg-gray-100 text-gray-600'
                    }`}>
                      {personaRun.phase || '?'}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium text-slate-900">
                        {personaRun.personaName || snapshot?.name || personaRun.personaId}
                      </span>
                      {personaRun.mbtiType && (
                        <Badge variant="outline" className="text-xs bg-green-50 text-green-700 border-green-200">
                          {personaRun.mbtiType}
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-xs">
                        {t("myPage.turnCount", { count: personaRun.turnCount })}
                      </Badge>
                      <Badge className={`text-xs ${isCompleted ? 'bg-green-600' : isActive ? 'bg-yellow-600' : 'bg-gray-400'}`}>
                        {isCompleted ? t("myPage.completed") : isActive ? t("myPage.inProgress") : t("myPage.notStarted")}
                      </Badge>
                      {(() => {
                        const sim = getSimSummary(personaRun);
                        return (
                          <>
                            {sim !== null && sim.averageScore > 0 && (
                              isCompleted ? (
                                <a href={`/feedback/${personaRun.id}#simulation-incidents`}>
                                  <Badge variant="outline" className="text-xs bg-cyan-50 text-cyan-700 border-cyan-200 flex items-center gap-0.5 cursor-pointer hover:bg-cyan-100 transition-colors">
                                    <TrendingUp className="w-2.5 h-2.5" />
                                    {t("myPage.scoreValue", { score: sim.averageScore.toFixed(0) })}
                                  </Badge>
                                </a>
                              ) : (
                                <Badge variant="outline" className="text-xs bg-cyan-50 text-cyan-700 border-cyan-200 flex items-center gap-0.5">
                                  <TrendingUp className="w-2.5 h-2.5" />
                                  {t("myPage.scoreValue", { score: sim.averageScore.toFixed(0) })}
                                </Badge>
                              )
                            )}
                            {sim !== null && sim.totalIncidents > 0 && (
                              isCompleted ? (
                                <a href={`/feedback/${personaRun.id}#simulation-incidents`}>
                                  <Badge variant="outline" className="text-xs bg-orange-50 text-orange-700 border-orange-200 flex items-center gap-0.5 cursor-pointer hover:bg-orange-100 transition-colors">
                                    <Zap className="w-2.5 h-2.5" />
                                    {t("myPage.incidentCount", { count: sim.totalIncidents })}
                                  </Badge>
                                </a>
                              ) : (
                                <Badge variant="outline" className="text-xs bg-orange-50 text-orange-700 border-orange-200 flex items-center gap-0.5">
                                  <Zap className="w-2.5 h-2.5" />
                                  {t("myPage.incidentCount", { count: sim.totalIncidents })}
                                </Badge>
                              )
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pl-9 sm:pl-0">
                    {personaRun.score !== null && personaRun.score !== undefined && (
                      <div className="flex items-center gap-1">
                        <Star className="w-4 h-4 text-yellow-500" />
                        <span className={`font-semibold text-sm ${personaRun.score >= 80 ? 'text-green-600' : personaRun.score >= 60 ? 'text-yellow-600' : 'text-red-600'}`}>
                          {t("myPage.scoreValue", { score: Number(personaRun.score).toFixed(1) })}
                        </span>
                      </div>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => window.location.href = `/chat/${personaRun.id}`}
                    >
                      {t("myPage.viewConversation")}
                    </Button>
                    {isCompleted && (
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => window.location.href = `/feedback/${personaRun.id}`}
                      >
                        {t("myPage.viewFeedback")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            scenario?.personas?.map((persona: any, index: number) => {
            const personaRun = personaRuns.find(pr => pr.personaId === persona.id);
            const isCompleted = personaRun?.status === 'completed';
            const isActive = personaRun?.status === 'active';
            const isNotStarted = !personaRun;
            
            return (
              <div 
                key={persona.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 bg-white border rounded-lg hover:bg-slate-50 transition-colors"
                data-testid={`persona-${persona.id}`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold ${
                    isCompleted ? 'bg-green-100 text-green-600' :
                    isActive ? 'bg-yellow-100 text-yellow-600' :
                    'bg-gray-100 text-gray-600'
                  }`}>
                    {personaRun?.phase || '?'}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium text-slate-900">
                      {persona.department && <span className="text-slate-600 font-normal">{persona.department} </span>}
                      {persona.name}
                      {(persona.position || persona.role) && (
                        <span className="text-slate-600 font-normal"> {persona.position || persona.role}</span>
                      )}
                    </span>
                    {persona.mbti && (
                      <Badge variant="outline" className="text-xs bg-green-50 text-green-700 border-green-200">
                        {persona.mbti}
                      </Badge>
                    )}
                    {personaRun && (
                      <Badge variant="outline" className="text-xs">
                        {t("myPage.turnCount", { count: personaRun.turnCount })}
                      </Badge>
                    )}
                    <Badge className={`text-xs ${
                      isCompleted ? 'bg-green-600' :
                      isActive ? 'bg-yellow-600' :
                      'bg-gray-400'
                    }`}>
                      {isCompleted ? t("myPage.completed") : isActive ? t("myPage.inProgress") : t("myPage.notStarted")}
                    </Badge>
                    {(() => {
                      const sim = personaRun ? getSimSummary(personaRun) : null;
                      return (
                        <>
                          {sim !== null && sim.averageScore > 0 && (
                            isCompleted && personaRun ? (
                              <a href={`/feedback/${personaRun.id}#simulation-incidents`}>
                                <Badge variant="outline" className="text-xs bg-cyan-50 text-cyan-700 border-cyan-200 flex items-center gap-0.5 cursor-pointer hover:bg-cyan-100 transition-colors">
                                  <TrendingUp className="w-2.5 h-2.5" />
                                  {t("myPage.scoreValue", { score: sim.averageScore.toFixed(0) })}
                                </Badge>
                              </a>
                            ) : (
                              <Badge variant="outline" className="text-xs bg-cyan-50 text-cyan-700 border-cyan-200 flex items-center gap-0.5">
                                <TrendingUp className="w-2.5 h-2.5" />
                                {t("myPage.scoreValue", { score: sim.averageScore.toFixed(0) })}
                              </Badge>
                            )
                          )}
                          {sim !== null && sim.totalIncidents > 0 && (
                            isCompleted && personaRun ? (
                              <a href={`/feedback/${personaRun.id}#simulation-incidents`}>
                                <Badge variant="outline" className="text-xs bg-orange-50 text-orange-700 border-orange-200 flex items-center gap-0.5 cursor-pointer hover:bg-orange-100 transition-colors">
                                  <Zap className="w-2.5 h-2.5" />
                                  {t("myPage.incidentCount", { count: sim.totalIncidents })}
                                </Badge>
                              </a>
                            ) : (
                              <Badge variant="outline" className="text-xs bg-orange-50 text-orange-700 border-orange-200 flex items-center gap-0.5">
                                <Zap className="w-2.5 h-2.5" />
                                {t("myPage.incidentCount", { count: sim.totalIncidents })}
                              </Badge>
                            )
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-9 sm:pl-0">
                  {personaRun?.score !== null && personaRun?.score !== undefined && (
                    <div className="flex items-center gap-1">
                      <Star className="w-4 h-4 text-yellow-500" />
                      <span className={`font-semibold text-sm ${personaRun.score >= 80 ? 'text-green-600' : personaRun.score >= 60 ? 'text-yellow-600' : 'text-red-600'}`}>
                        {t("myPage.scoreValue", { score: Number(personaRun.score).toFixed(1) })}
                      </span>
                    </div>
                  )}
                  {isNotStarted ? (
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => window.location.href = `/home?scenarioId=${scenarioRun.scenarioId}&scenarioRunId=${scenarioRun.id}`}
                      data-testid={`start-persona-${persona.id}`}
                    >
                      {t("myPage.selectPersona")}
                    </Button>
                  ) : isActive ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.location.href = `/chat/${personaRun.id}`}
                        data-testid={`view-chat-${personaRun.id}`}
                      >
                        {t("myPage.viewConversation")}
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => window.location.href = `/home?resumePersonaRunId=${personaRun.id}`}
                        data-testid={`resume-persona-${personaRun.id}`}
                        className="bg-yellow-600 hover:bg-yellow-700"
                      >
                        {t("myPage.continue")}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => window.location.href = `/chat/${personaRun.id}`}
                        data-testid={`view-chat-${personaRun.id}`}
                      >
                        {t("myPage.viewConversation")}
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => window.location.href = `/feedback/${personaRun.id}`}
                        data-testid={`view-feedback-${personaRun.id}`}
                      >
                        {t("myPage.viewFeedback")}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })
          )}
          {!isScenarioDeleted && (!scenario?.personas || scenario.personas.length === 0) && (
            <div className="text-center py-4 text-slate-500">
              {t("myPage.scenarioInfoUnavailable")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
