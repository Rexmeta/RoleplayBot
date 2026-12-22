import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
} from "recharts";
import { useLocation } from "wouter";
import { CardInfo } from "./AdminCardInfo";
import type { PerformanceData, TrendsData } from "./adminTypes";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

interface PerformanceTabProps {
  performance: PerformanceData | undefined;
  trends: TrendsData | undefined;
  scoreDistributionData: Array<{ name: string; value: number; color: string }>;
  categoryData: Array<{ category: string; average: number }>;
}

export function PerformanceTab({ performance, trends, scoreDistributionData, categoryData }: PerformanceTabProps) {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="card-enhanced" data-testid="card-perf-average">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.performance.overallAverage")} description={t("adminConsole.performance.overallTooltip")} /></CardTitle>
            <i className="fas fa-chart-bar text-blue-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-600" data-testid="perf-average-value">
              {t("adminConsole.history.points", { value: (performance?.averageScore ?? 0).toFixed(1) })}
            </div>
            <p className="text-xs text-slate-600 mt-1">{t("adminConsole.performance.basedOn", { value: performance?.totalFeedbacks || 0 })}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-perf-highest">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.performance.highest")} description={t("adminConsole.performance.highestTooltip")} /></CardTitle>
            <i className="fas fa-trophy text-yellow-500"></i>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-600" data-testid="perf-highest-value">
              {t("adminConsole.history.points", { value: performance?.highestScore || 0 })}
            </div>
            <p className="text-xs text-slate-600 mt-1">{t("adminConsole.performance.allTime")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-perf-completion">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.performance.completion")} description={t("adminConsole.performance.completionTooltip")} /></CardTitle>
            <i className="fas fa-check-circle text-green-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-600" data-testid="perf-completion-value">
              {performance?.feedbackCompletionRate || 0}%
            </div>
            <p className="text-xs text-slate-600 mt-1">{t("adminConsole.performance.withFeedback")}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="card-enhanced" data-testid="card-score-distribution">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-pie-chart text-purple-600"></i>
              <CardInfo title={t("adminConsole.performance.distribution")} description={t("adminConsole.performance.distributionTooltip")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={scoreDistributionData}
                  cx="50%"
                  cy="50%"
                  labelLine={false}
                  label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                  outerRadius={80}
                  fill="#8884d8"
                  dataKey="value"
                >
                  {scoreDistributionData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-score-trend">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-chart-line text-indigo-600"></i>
              <CardInfo title={t("adminConsole.performance.scoreTrend")} description={t("adminConsole.performance.scoreTrendTooltip")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={trends?.performanceTrends || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="session" label={{ value: t("adminConsole.performance.session"), position: "insideBottom", offset: -5 }} />
                <YAxis domain={[0, 100]} label={{ value: t("adminConsole.performance.score"), angle: -90, position: "insideLeft" }} />
                <Tooltip formatter={(value) => [t("adminConsole.history.points", { value }), t("adminConsole.performance.score")]} />
                <Line type="monotone" dataKey="score" stroke="#6366f1" strokeWidth={2} dot={{ fill: "#6366f1" }} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card data-testid="card-category-performance">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-tags text-blue-600"></i>
              <CardInfo title={t("adminConsole.performance.byCategory")} description={t("adminConsole.performance.byCategoryTooltip")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={categoryData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" domain={[0, 5]} />
                <YAxis dataKey="category" type="category" width={80} tick={{ fontSize: 12 }} />
                <Tooltip formatter={(value) => [t("adminConsole.history.points", { value }), t("adminConsole.performance.average")]} />
                <Bar dataKey="average" fill="#3b82f6" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-top-strengths">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-thumbs-up text-green-600"></i>
              <CardInfo title={t("adminConsole.performance.topStrengths")} description={t("adminConsole.performance.topStrengthsTooltip")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {performance?.topStrengths?.length ? performance.topStrengths.map((item, index) => (
                <div key={index} className="flex items-start gap-3 p-2 bg-green-50 rounded-lg" data-testid={`strength-${index}`}>
                  <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                    index === 0 ? 'bg-green-500 text-white' :
                    index === 1 ? 'bg-green-400 text-white' :
                    'bg-green-200 text-green-700'
                  }`}>
                    {index + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-700 line-clamp-2">{item.text}</p>
                    <p className="text-xs text-green-600 mt-1">{t("adminConsole.performance.mentions", { count: item.count })}</p>
                  </div>
                </div>
              )) : <p className="text-slate-500 text-sm text-center py-4">{t("adminConsole.overview.noData")}</p>}
            </div>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-top-improvements">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-arrow-up text-orange-600"></i>
              <CardInfo title={t("adminConsole.performance.topImprovements")} description={t("adminConsole.performance.topImprovementsTooltip")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {performance?.topImprovements?.length ? performance.topImprovements.map((item, index) => (
                <div key={index} className="flex items-start gap-3 p-2 bg-orange-50 rounded-lg" data-testid={`improvement-${index}`}>
                  <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                    index === 0 ? 'bg-orange-500 text-white' :
                    index === 1 ? 'bg-orange-400 text-white' :
                    'bg-orange-200 text-orange-700'
                  }`}>
                    {index + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-slate-700 line-clamp-2">{item.text}</p>
                    <p className="text-xs text-orange-600 mt-1">{t("adminConsole.performance.mentions", { count: item.count })}</p>
                  </div>
                </div>
              )) : <p className="text-slate-500 text-sm text-center py-4">{t("adminConsole.overview.noData")}</p>}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="card-enhanced" data-testid="card-recent-sessions">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <i className="fas fa-list-alt text-slate-600"></i>
            {t("adminConsole.performance.recentSessions")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50">
                  <th className="p-3 text-left font-semibold">{t("adminConsole.performance.score")}</th>
                  <th className="p-3 text-left font-semibold">{t("adminConsole.dashboard.scenarios")}</th>
                  <th className="p-3 text-left font-semibold">MBTI</th>
                  <th className="p-3 text-left font-semibold">{t("adminConsole.performance.difficulty")}</th>
                  <th className="p-3 text-left font-semibold">{t("adminConsole.performance.rubric")}</th>
                  <th className="p-3 text-left font-semibold">{t("adminConsole.performance.user")}</th>
                  <th className="p-3 text-left font-semibold">{t("adminConsole.performance.completedAt")}</th>
                </tr>
              </thead>
              <tbody>
                {performance?.recentSessions?.map((session, index) => {
                  const difficultyLabels: Record<number, string> = { 1: t("adminConsole.performance.veryEasy"), 2: t("adminConsole.language.defaultBadge"), 3: t("adminConsole.performance.challenging"), 4: t("adminConsole.performance.expert") };
                  const scoreColor = session.score >= 90 ? 'text-green-600' :
                                    session.score >= 80 ? 'text-blue-600' :
                                    session.score >= 70 ? 'text-yellow-600' :
                                    session.score >= 60 ? 'text-orange-600' : 'text-red-600';
                  return (
                    <tr key={session.id} className="border-b hover:bg-slate-50" data-testid={`session-row-${index}`}>
                      <td className={`p-3 font-bold ${scoreColor}`}>{t("adminConsole.history.points", { value: Number(session.score).toFixed(1) })}</td>
                      <td className="p-3 truncate max-w-[260px]">{session.scenarioName}</td>
                      <td className="p-3">
                        <span className="px-2 py-1 bg-purple-100 text-purple-800 rounded text-xs font-bold">
                          {session.mbti}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded text-xs ${
                          session.difficulty === 4 ? 'bg-red-100 text-red-700' :
                          session.difficulty === 3 ? 'bg-orange-100 text-orange-700' :
                          session.difficulty === 2 ? 'bg-blue-100 text-blue-700' :
                          'bg-green-100 text-green-700'
                        }`}>
                          {difficultyLabels[session.difficulty] || t("adminConsole.language.defaultBadge")}
                        </span>
                      </td>
                      <td className="p-3">
                        {session.criteriaSetVersion != null ? (
                          session.personaRunId ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/feedback/${session.personaRunId}#rubric`)}
                              title={t("adminConsole.history.rubricTooltip", { criteriaSetVersion: session.criteriaSetVersion })}
                              className="text-[10px] px-1.5 py-0.5 rounded border border-indigo-200 text-indigo-600 bg-indigo-50 hover:bg-indigo-100 font-mono transition-colors inline-block cursor-pointer"
                            >
                              v{session.criteriaSetVersion}
                            </button>
                          ) : (
                            <span
                              title={t("adminConsole.performance.rubricVersion", { criteriaSetVersion: session.criteriaSetVersion })}
                              className="text-[10px] px-1.5 py-0.5 rounded border border-indigo-200 text-indigo-600 bg-indigo-50 font-mono inline-block"
                            >
                              v{session.criteriaSetVersion}
                            </span>
                          )
                        ) : (
                          <span className="text-slate-300 text-xs">—</span>
                        )}
                      </td>
                      <td className="p-3 text-slate-500 max-w-[100px] truncate" title={session.userId}>
                        {session.userName || session.userId.slice(0, 8)}
                      </td>
                      <td className="p-3 text-slate-500">
                        {new Date(session.completedAt).toLocaleDateString(i18n.language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </td>
                    </tr>
                  );
                })}
                {(!performance?.recentSessions || performance.recentSessions.length === 0) && (
                  <tr><td colSpan={7} className="p-4 text-center text-slate-500">{t("adminConsole.performance.noRecent")}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
