import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CardInfo } from "./AdminCardInfo";
import type { AnalyticsOverview } from "./adminTypes";
import { useTranslation } from "react-i18next";

interface OverviewTabProps {
  overview: AnalyticsOverview | undefined;
  scenarioPopularityData: Array<{ name: string; sessions: number }>;
  mbtiUsageData: Array<{ name: string; count: number }>;
}

export function OverviewTab({ overview }: OverviewTabProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="card-enhanced" data-testid="card-session-summary">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.overview.sessions")} description={t("adminConsole.overview.sessionsTooltip")} /></CardTitle>
            <i className="fas fa-chart-line text-blue-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="session-summary">
              {overview?.completedSessions || 0}/{overview?.totalSessions || 0}
            </div>
            <p className="text-xs text-slate-600">{t("adminConsole.overview.completionRate", { value: overview?.completionRate || 0 })}</p>
            {(overview?.abandonedSessions ?? 0) > 0 && (
              <p className="text-xs text-amber-600 mt-1" data-testid="abandoned-sessions-count">
                {t("adminConsole.overview.abandoned", { abandonedSessions: overview!.abandonedSessions })}
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-average-score">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.history.averageScore")} description={t("adminConsole.overview.scoreTooltip")} /></CardTitle>
            <i className="fas fa-star text-yellow-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="average-score">{t("adminConsole.history.points", { value: overview?.averageScore != null ? Number(overview.averageScore).toFixed(1) : '0.0' })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.overview.sessionAverage")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-participation">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.overview.participation")} description={t("adminConsole.overview.participationTooltip")} /></CardTitle>
            <i className="fas fa-users text-green-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="participation-rate">{overview?.participationRate || 0}%</div>
            <p className="text-xs text-slate-600">{t("adminConsole.overview.userRatio", { value: overview?.activeUsers || 0, value2: overview?.totalUsers || 0 })}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="card-enhanced" data-testid="card-dau-wau-mau">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-calendar text-purple-600"></i>
              {t("adminConsole.overview.activityPeriods")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="dau" className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="dau" data-testid="tab-dau">{t("adminConsole.overview.daily")}</TabsTrigger>
                <TabsTrigger value="wau" data-testid="tab-wau">{t("adminConsole.overview.weekly")}</TabsTrigger>
                <TabsTrigger value="mau" data-testid="tab-mau">{t("adminConsole.overview.monthly")}</TabsTrigger>
              </TabsList>
              <TabsContent value="dau" className="mt-4">
                <div className="text-3xl font-bold text-purple-600" data-testid="dau-value">{t("adminConsole.overview.people", { value: overview?.dau || 0 })}</div>
                <p className="text-sm text-slate-600 mt-2">{t("adminConsole.overview.activeToday")}</p>
              </TabsContent>
              <TabsContent value="wau" className="mt-4">
                <div className="text-3xl font-bold text-indigo-600" data-testid="wau-value">{t("adminConsole.overview.people", { value: overview?.wau || 0 })}</div>
                <p className="text-sm text-slate-600 mt-2">{t("adminConsole.overview.activeWeek")}</p>
              </TabsContent>
              <TabsContent value="mau" className="mt-4">
                <div className="text-3xl font-bold text-teal-600" data-testid="mau-value">{t("adminConsole.overview.people", { value: overview?.mau || 0 })}</div>
                <p className="text-sm text-slate-600 mt-2">{t("adminConsole.overview.activeMonth")}</p>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-sessions-per-user">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.overview.sessionsPerUser")} description={t("adminConsole.overview.sessionsPerUserTooltip")} /></CardTitle>
            <i className="fas fa-user-clock text-orange-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="sessions-per-user-value">{t("adminConsole.overview.times", { value: overview?.sessionsPerUser || 0 })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.overview.avgSessions")}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="card-enhanced" data-testid="card-new-users">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.overview.newUsers")} description={t("adminConsole.overview.newUsersTooltip")} /></CardTitle>
            <i className="fas fa-user-plus text-green-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="new-users-value">{t("adminConsole.overview.people", { value: overview?.newUsers || 0 })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.overview.oneSession")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-returning-users">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.overview.returning")} description={t("adminConsole.overview.returningTooltip")} /></CardTitle>
            <i className="fas fa-user-check text-blue-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="returning-users-value">{t("adminConsole.overview.people", { value: overview?.returningUsers || 0 })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.overview.twoPlus")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-returning-rate">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.overview.returnRate")} description={t("adminConsole.overview.returnRateTooltip")} /></CardTitle>
            <i className="fas fa-redo text-yellow-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="returning-rate-value">{overview?.returningRate || 0}%</div>
            <p className="text-xs text-slate-600">{t("adminConsole.overview.returnRatio")}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="card-enhanced" data-testid="card-top-users">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-trophy text-yellow-500"></i>
              {t("adminConsole.overview.topUsers")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {overview?.topActiveUsers?.slice(0, 5).map((user, index) => (
                <div key={user.userId} className="flex justify-between items-center p-2 bg-slate-50 rounded" data-testid={`top-user-${index}`}>
                  <span className="flex items-center gap-2">
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      index === 0 ? 'bg-yellow-400 text-yellow-900' :
                      index === 1 ? 'bg-gray-300 text-gray-700' :
                      index === 2 ? 'bg-orange-300 text-orange-800' :
                      'bg-slate-200 text-slate-600'
                    }`}>
                      {index + 1}
                    </span>
                    <span className="text-sm truncate max-w-[100px]">{user.userId.slice(0, 8)}...</span>
                  </span>
                  <span className="text-sm font-semibold text-corporate-600">{t("adminConsole.overview.sessionTimes", { sessionCount: user.sessionCount })}</span>
                </div>
              )) || <p className="text-slate-500 text-sm">{t("adminConsole.overview.noData")}</p>}
            </div>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-top-scenarios">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-fire text-red-500"></i>
              {t("adminConsole.overview.popularScenarios")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {overview?.topScenarios?.map((scenario, index) => (
                <div key={scenario.id} className="flex justify-between items-center p-2 bg-slate-50 rounded" data-testid={`top-scenario-${index}`}>
                  <span className="flex items-center gap-2">
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      index === 0 ? 'bg-red-400 text-white' :
                      index === 1 ? 'bg-red-300 text-red-800' :
                      'bg-slate-200 text-slate-600'
                    }`}>
                      {index + 1}
                    </span>
                    <span className="text-sm truncate max-w-[120px]">{scenario.name}</span>
                  </span>
                  <span className="text-sm font-semibold text-green-600">{t("adminConsole.overview.countTimes", { count: scenario.count })}</span>
                </div>
              )) || <p className="text-slate-500 text-sm">{t("adminConsole.overview.noData")}</p>}
            </div>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-hardest-scenarios">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-skull text-slate-600"></i>
              {t("adminConsole.overview.hardScenarios")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {overview?.hardestScenarios?.map((scenario, index) => (
                <div key={scenario.id} className="flex justify-between items-center p-2 bg-slate-50 rounded" data-testid={`hardest-scenario-${index}`}>
                  <span className="flex items-center gap-2">
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      index === 0 ? 'bg-slate-700 text-white' :
                      index === 1 ? 'bg-slate-500 text-white' :
                      'bg-slate-200 text-slate-600'
                    }`}>
                      {index + 1}
                    </span>
                    <span className="text-sm truncate max-w-[120px]">{scenario.name}</span>
                  </span>
                  <span className="text-sm font-semibold text-red-600">{t("adminConsole.history.points", { value: Number(scenario.averageScore).toFixed(1) })}</span>
                </div>
              )) || <p className="text-slate-500 text-sm">{t("adminConsole.overview.noData")}</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
