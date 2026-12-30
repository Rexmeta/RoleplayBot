import { useLocalizedQuery } from "@/hooks/useLocalizedQuery";
import { ImpactPanel } from "@/components/admin/ImpactPanel";
import { Calibration } from "@/components/admin/Calibration";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { EnterpriseDirectory } from "@/components/admin/EnterpriseDirectory";
import { CoachGatewayUsage } from "@/components/admin/CoachGatewayUsage";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminWorkspace, WorkspacePanel, type WorkspaceSectionDef } from "@/components/admin/contentEditor";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { AppHeader } from "@/components/AppHeader";
import { useState, useEffect } from "react";
import { Activity, BarChart3, Brain, Filter, Heart, Languages, Library, LineChart, ListChecks, RefreshCw, ShoppingBag, Users } from "lucide-react";
import { authFetch, authFetchRaw } from "@/lib/authFetch";
import { TranslationDashboard } from "@/components/admin/TranslationDashboard";
import { StoreRevenueTab } from "@/components/admin/StoreRevenueTab";
import { OverviewTab } from "@/components/admin/OverviewTab";
import { PerformanceTab } from "@/components/admin/PerformanceTab";
import { ScenariosTab } from "@/components/admin/ScenariosTab";
import { MbtiTab } from "@/components/admin/MbtiTab";
import { TrendsTab } from "@/components/admin/TrendsTab";
import { EmotionsTab } from "@/components/admin/EmotionsTab";
import { ContentTab } from "@/components/admin/ContentTab";
import { ParticipantsTab } from "@/components/admin/ParticipantsTab";
import { ApiUsageTab } from "@/components/admin/ApiUsageTab";
import type {
  AnalyticsOverview,
  PerformanceData,
  TrendsData,
  Participant,
} from "@/components/admin/adminTypes";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

interface Category {
  id: string;
  name: string;
}

const DASHBOARD_SECTIONS: WorkspaceSectionDef[] = [
  { id: "participants", get label() { return i18n.t("adminConsole.dashboard.participants"); }, get description() { return i18n.t("adminConsole.dashboard.participantsDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupResults"); }, icon: Users },
  { id: "overview", get label() { return i18n.t("adminConsole.dashboard.overview"); }, get description() { return i18n.t("adminConsole.dashboard.overviewDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupResults"); }, icon: BarChart3 },
  { id: "performance", get label() { return i18n.t("adminConsole.dashboard.performance"); }, get description() { return i18n.t("adminConsole.dashboard.performanceDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupResults"); }, icon: ListChecks },
  { id: "trends", get label() { return i18n.t("adminConsole.dashboard.trends"); }, get description() { return i18n.t("adminConsole.dashboard.trendsDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupResults"); }, icon: LineChart },
  { id: "scenarios", get label() { return i18n.t("adminConsole.dashboard.scenarios"); }, get description() { return i18n.t("adminConsole.dashboard.scenariosDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupContent"); }, icon: Library },
  { id: "mbti", label: "MBTI", get description() { return i18n.t("adminConsole.dashboard.mbtiDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupContent"); }, icon: Brain },
  { id: "emotions", get label() { return i18n.t("adminConsole.dashboard.emotions"); }, get description() { return i18n.t("adminConsole.dashboard.emotionsDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupContent"); }, icon: Heart },
  { id: "content", get label() { return i18n.t("adminConsole.dashboard.content"); }, get description() { return i18n.t("adminConsole.dashboard.contentDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupContent"); }, icon: Library },
  { id: "api-usage", get label() { return i18n.t("adminConsole.dashboard.apiUsage"); }, get description() { return i18n.t("adminConsole.dashboard.apiUsageDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupOperations"); }, icon: Activity },
  { id: "store-revenue", get label() { return i18n.t("adminConsole.dashboard.store"); }, get description() { return i18n.t("adminConsole.dashboard.storeDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupOperations"); }, icon: ShoppingBag },
  { id: "translations", get label() { return i18n.t("adminConsole.dashboard.translations"); }, get description() { return i18n.t("adminConsole.dashboard.translationsDesc"); }, get group() { return i18n.t("adminConsole.dashboard.groupOperations"); }, icon: Languages },
];

const ANALYTICS_STALE_TIME = 1000 * 60 * 2;
const ANALYTICS_REFETCH_INTERVAL = 1000 * 60 * 2;

function getRelativeTime(timestamp: number): string {
  if (!timestamp) return '';
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 10) return i18n.t("adminConsole.dashboard.updatedNow");
  if (diffSec < 60) return i18n.t("adminConsole.dashboard.updatedSeconds", { diffSec });
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return i18n.t("adminConsole.dashboard.updatedMinutes", { mins });
  const hours = Math.floor(mins / 60);
  return i18n.t("adminConsole.dashboard.updatedHours", { hours });
}

/** A refused or failed request must not be read as statistics. */
async function fetchAnalytics(url: string) {
  const response = await authFetchRaw(url);
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  return response.json();
}

export default function AdminDashboard() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: studioAvailable } = useQuery({
    queryKey: ["/api/competency/status", user?.id],
    enabled: (user?.role === "admin" || user?.role === "operator") && !user.assignedCategoryId,
    queryFn: async () => (await authFetchRaw("/api/competency/status")).ok,
    retry: false,
    staleTime: 60000,
  });
  const [activeTab, setActiveTab] = useState('participants');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [, setRelativeTick] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => setRelativeTick(n => n + 1), 30_000);
    return () => clearInterval(interval);
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await queryClient.invalidateQueries({
      predicate: (query) => {
        const key = query.queryKey[0];
        return typeof key === 'string' && key.startsWith('/api/admin/analytics');
      },
    });
    setIsRefreshing(false);
  };

  const { data: categories = [] } = useLocalizedQuery<Category[]>('/api/categories');

  const categoryParam = selectedCategoryId !== 'all' ? `?categoryId=${selectedCategoryId}` : '';

  const { data: overview, isLoading: overviewLoading, isFetching: overviewFetching, dataUpdatedAt: overviewUpdatedAt } = useQuery<AnalyticsOverview>({
    queryKey: ["/api/admin/analytics/overview", selectedCategoryId],
    queryFn: () => fetchAnalytics(`/api/admin/analytics/overview${categoryParam}`),
    staleTime: ANALYTICS_STALE_TIME,
    gcTime: 1000 * 60 * 30,
    refetchInterval: ANALYTICS_REFETCH_INTERVAL,
  });

  const { data: performance, isLoading: performanceLoading, isFetching: performanceFetching, dataUpdatedAt: performanceUpdatedAt } = useQuery<PerformanceData>({
    queryKey: ["/api/admin/analytics/performance", selectedCategoryId],
    queryFn: () => fetchAnalytics(`/api/admin/analytics/performance${categoryParam}`),
    staleTime: ANALYTICS_STALE_TIME,
    gcTime: 1000 * 60 * 30,
    refetchInterval: ANALYTICS_REFETCH_INTERVAL,
  });

  const { data: trends, isLoading: trendsLoading, isFetching: trendsFetching, dataUpdatedAt: trendsUpdatedAt } = useQuery<TrendsData>({
    queryKey: ["/api/admin/analytics/trends", selectedCategoryId],
    queryFn: () => fetchAnalytics(`/api/admin/analytics/trends${categoryParam}`),
    staleTime: ANALYTICS_STALE_TIME,
    gcTime: 1000 * 60 * 30,
    refetchInterval: ANALYTICS_REFETCH_INTERVAL,
  });

  const { data: scenarios = [] } = useQuery({
    queryKey: ['/api/scenarios', selectedCategoryId],
    queryFn: () => authFetch(`/api/scenarios${categoryParam}`),
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  });

  const { data: personas = [] } = useQuery({
    queryKey: ['/api/admin/personas'],
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
    select: (data: unknown) => Array.isArray(data) ? data : [],
  });

  const { data: participantsData, isLoading: participantsLoading } = useQuery<{ participants: Participant[] }>({
    queryKey: ['/api/admin/analytics/participants', selectedCategoryId],
    queryFn: () => fetchAnalytics(`/api/admin/analytics/participants${categoryParam}`),
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 15,
  });

  if (overviewLoading || performanceLoading || trendsLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-corporate-600"></div>
      </div>
    );
  }

  const scoreDistributionData = performance ? [
    { name: t("adminConsole.dashboard.gradeExcellent"), value: performance.scoreRanges.excellent, color: "#10b981" },
    { name: t("adminConsole.dashboard.gradeGreat"), value: performance.scoreRanges.good, color: "#3b82f6" },
    { name: t("adminConsole.dashboard.gradeAverage"), value: performance.scoreRanges.average, color: "#f59e0b" },
    { name: t("adminConsole.dashboard.gradeNeedsWork"), value: performance.scoreRanges.needsImprovement, color: "#f97316" },
    { name: t("adminConsole.dashboard.gradePoor"), value: performance.scoreRanges.poor, color: "#ef4444" }
  ] : [];

  const categoryData = performance ? Object.entries(performance.categoryPerformance).map(([_, data]) => ({
    category: data.name,
    average: data.average,
    count: data.count
  })) : [];

  const scenarioPopularityData = overview ? Object.entries(overview.scenarioStats).map(([_, data]) => ({
    name: data.name,
    sessions: data.count,
    difficulty: data.difficulty
  })) : [];

  const mbtiUsageData = overview ? Object.entries(overview.mbtiUsage).map(([mbtiId, count]) => ({
    name: mbtiId.toUpperCase(),
    count,
    percentage: Math.round((count / overview.totalSessions) * 100)
  })) : [];

  const scenarioPerformanceData = performance ? Object.entries(performance.scenarioPerformance).map(([scenarioId, data]) => {
    const scenario = scenarios.find((s: any) => s.id === scenarioId);
    return {
      name: data.name || scenario?.title || scenarioId,
      average: data.average,
      sessionCount: data.sessionCount,
      difficulty: data.difficulty || scenario?.difficulty || 1,
      personaCount: data.personaCount || 0
    };
  }) : [];

  const difficultyPopularityData = overview?.difficultyUsage
    ? overview.difficultyUsage.map((d: any) => ({ difficulty: `Lv${d.level}`, count: d.count }))
    : [];

  const scenarioDifficultyData = scenarios.reduce((acc: any[], scenario: any) => {
    const personaCount = scenario.personas?.length || 0;
    if (personaCount === 0) return acc;
    const sessionCount = overview?.scenarioStats?.[scenario.id]?.count || 0;
    const existing = acc.find(d => d.personaCount === personaCount);
    if (existing) existing.count += sessionCount;
    else acc.push({ personaCount, count: sessionCount });
    return acc;
  }, []).sort((a: any, b: any) => a.personaCount - b.personaCount);

  const analyticsTimestamps = [
    overviewUpdatedAt,
    performanceUpdatedAt,
    trendsUpdatedAt,
  ].filter(t => t > 0);
  const oldestUpdatedAt = analyticsTimestamps.length > 0 ? Math.min(...analyticsTimestamps) : 0;
  const anyAnalyticsFetching =
    overviewFetching || performanceFetching || trendsFetching;

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader
        title={t("adminConsole.dashboard.title")}
        subtitle={t("adminConsole.dashboard.subtitle")}
      />
      <AdminWorkspace
        testId="admin-dashboard"
        idPrefix="admin-dashboard"
        title={t("adminConsole.dashboard.title")}
        breadcrumb={t("adminConsole.dashboard.workspaceTitle")}
        sections={DASHBOARD_SECTIONS}
        active={activeTab}
        onActiveChange={setActiveTab}
        footerNote={t("adminConsole.dashboard.readOnlyNote")}
        headerActions={<>
          {studioAvailable && <Button asChild variant="outline" size="sm"><a href="/admin/competency">역량모델 관리</a></Button>}
          {oldestUpdatedAt > 0 && (
            <span
              className="hidden text-xs text-slate-500 tabular-nums md:inline"
              data-testid="last-updated-label"
              aria-live="polite"
            >
              {anyAnalyticsFetching || isRefreshing ? t("adminConsole.dashboard.refreshing") : getRelativeTime(oldestUpdatedAt)}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing || anyAnalyticsFetching}
            data-testid="refresh-dashboard-btn"
            className="flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing || anyAnalyticsFetching ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isRefreshing || anyAnalyticsFetching ? t("adminConsole.dashboard.refreshing") : t("adminConsole.dashboard.refresh")}</span>
          </Button>
        </>}
        toolbar={(user?.role === 'admin' || (user?.role === 'operator' && user?.assignedCategoryId)) ? <>
        {user?.role === 'admin' && (
          <div className="flex flex-wrap items-center gap-3 w-full p-4 bg-white rounded-lg border shadow-sm">
            <Filter className="w-5 h-5 text-slate-500" />
            <span className="text-sm font-medium text-slate-700">{t("adminConsole.dashboard.categoryFilter")}</span>
            <Select value={selectedCategoryId} onValueChange={setSelectedCategoryId}>
              <SelectTrigger className="w-full sm:w-[200px]" data-testid="category-filter-select">
                <SelectValue placeholder={t("adminConsole.dashboard.allCategories")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("adminConsole.dashboard.allCategories")}</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedCategoryId !== 'all' && (
              <span className="text-xs text-slate-500">{t("adminConsole.dashboard.selectedOnly")}</span>
            )}
          </div>
        )}

        {user?.role === 'operator' && user?.assignedCategoryId && (
          <div className="flex items-center gap-3 w-full p-4 bg-blue-50 rounded-lg border border-blue-200">
            <Filter className="w-5 h-5 text-blue-500" />
            <span className="text-sm font-medium text-blue-700">
              {t("adminConsole.dashboard.categoryOnly", { value: categories.find(c => String(c.id) === String(user.assignedCategoryId))?.name || t("adminConsole.dashboard.assignedCategory") })}
            </span>
          </div>
        )}
        </> : undefined}
      >
          <WorkspacePanel id="participants">
            {activeTab === "participants" && user?.role === "admin" && !user.assignedCategoryId && <PrivacyPanel userId={user.id} admin />}
            {activeTab === "participants" && user?.id && !user.assignedCategoryId && (user.role === "operator" || user.role === "admin") && <EnterpriseDirectory userId={user.id} />}
            <ParticipantsTab
              participantsData={participantsData}
              participantsLoading={participantsLoading}
            />
          </WorkspacePanel>

          <WorkspacePanel id="overview">
            <OverviewTab
              overview={overview}
              scenarioPopularityData={scenarioPopularityData}
              mbtiUsageData={mbtiUsageData}
            />
          </WorkspacePanel>

          <WorkspacePanel id="performance">
            {activeTab === "performance" && user?.id && !user.assignedCategoryId && (user.role === "admin" || user.role === "operator") && <ImpactPanel key={user.id} reviewer={user.id} />}
            {activeTab === "performance" && user?.id && (user.role === "admin" || user.role === "operator") && <Calibration key={user.id} reviewer={user.id} />}
            <PerformanceTab
              performance={performance}
              trends={trends}
              scoreDistributionData={scoreDistributionData}
              categoryData={categoryData}
            />
          </WorkspacePanel>

          <WorkspacePanel id="scenarios">
            <ScenariosTab
              scenarioPerformanceData={scenarioPerformanceData}
              scenarioPopularityData={scenarioPopularityData}
              difficultyPopularityData={difficultyPopularityData}
              scenarioDifficultyData={scenarioDifficultyData}
            />
          </WorkspacePanel>

          <WorkspacePanel id="mbti">
            <MbtiTab
              overview={overview}
              performance={performance}
              mbtiUsageData={mbtiUsageData}
            />
          </WorkspacePanel>

          <WorkspacePanel id="emotions">
            <EmotionsTab selectedCategoryId={selectedCategoryId} />
          </WorkspacePanel>

          <WorkspacePanel id="trends">
            <TrendsTab trends={trends} />
          </WorkspacePanel>

          <WorkspacePanel id="content">
            <ContentTab
              scenarios={scenarios}
              personas={personas}
              overview={overview}
            />
          </WorkspacePanel>

          <WorkspacePanel id="api-usage">
            {activeTab === "api-usage" && user?.id && !user.assignedCategoryId && (user.role === "admin" || user.role === "operator") && <CoachGatewayUsage userId={user.id} />}
            <ApiUsageTab userRole={user?.role} />
          </WorkspacePanel>

          <WorkspacePanel id="store-revenue">
            <StoreRevenueTab />
          </WorkspacePanel>

          <WorkspacePanel id="translations">
            <TranslationDashboard />
          </WorkspacePanel>
      </AdminWorkspace>
    </div>
  );
}
