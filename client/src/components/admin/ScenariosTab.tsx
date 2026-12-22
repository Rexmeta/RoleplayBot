import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { CardInfo } from "./AdminCardInfo";
import { useQuery } from "@tanstack/react-query";
import { useState, Fragment } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

interface ScenariosTabProps {
  scenarioPerformanceData: Array<{ name: string; average: number; sessionCount: number; difficulty: number; personaCount?: number }>;
  scenarioPopularityData: Array<{ name: string; sessions: number }>;
  difficultyPopularityData: Array<{ difficulty: string; count: number }>;
  scenarioDifficultyData: Array<{ personaCount: number; count: number }>;
}

interface BenchmarkGroup {
  benchmarkGroup: string;
  scenarioCount: number;
  scenarioTitles: string[];
  averageScore: number | null;
  sessionCount: number;
}

interface ScenarioDetail {
  scenarioId: number;
  scenarioTitle: string;
  sessionCount: number;
  averageScore: number | null;
  scoreDistribution: Record<string, number>;
}

interface BenchmarkGroupDetail {
  groupName: string;
  groupAverage: number | null;
  scenarios: ScenarioDetail[];
}

const DIST_BUCKETS = ['0-20', '21-40', '41-60', '61-80', '81-100'];

function scoreColor(score: number | null) {
  if (score === null) return 'text-slate-400';
  if (score >= 80) return 'text-green-600';
  if (score >= 70) return 'text-blue-600';
  if (score >= 60) return 'text-yellow-600';
  return 'text-red-600';
}

function ScoreDiffBadge({ score, groupAverage }: { score: number | null; groupAverage: number | null }) {
  const { t } = useTranslation();
  if (score === null || groupAverage === null) return null;
  const diff = score - groupAverage;
  if (diff === 0) return <span className="ml-1 text-xs text-slate-400">{t("adminConsole.scenarios.avgSuffix")}</span>;
  return (
    <span className={`ml-1 text-xs font-medium ${diff > 0 ? 'text-green-600' : 'text-red-500'}`}>
      {t("adminConsole.scenarios.diffPoints", { value: diff > 0 ? '+' : '', diff })}
    </span>
  );
}

function BenchmarkGroupDetailRow({ groupName }: { groupName: string }) {
  const { t } = useTranslation();
  const { data, isLoading } = useQuery<BenchmarkGroupDetail>({
    queryKey: ['/api/admin/analytics/benchmark-groups', groupName],
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <tr>
        <td colSpan={5} className="px-4 py-6 text-center text-sm text-slate-400 bg-violet-50/40">
          {t("adminConsole.scenarios.loading")}
        </td>
      </tr>
    );
  }

  if (!data) return null;

  return (
    <tr>
      <td colSpan={5} className="p-0">
        <div className="bg-violet-50/60 border-b border-violet-100 px-4 py-3 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-violet-700 uppercase tracking-wide">
              {t("adminConsole.scenarios.groupDetail")}{" "}
              {data.groupAverage !== null
                ? <span className={scoreColor(data.groupAverage)}>{t("adminConsole.scenarios.groupPoints", { groupAverage: data.groupAverage })}</span>
                : <span className="text-slate-400">{t("adminConsole.overview.noData")}</span>}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-violet-200 text-xs text-slate-500">
                  <th className="text-left py-1.5 px-2 font-semibold">{t("adminConsole.dashboard.scenarios")}</th>
                  <th className="text-left py-1.5 px-2 font-semibold">{t("adminConsole.scenarios.sessionCount")}</th>
                  <th className="text-left py-1.5 px-2 font-semibold">{t("adminConsole.history.averageScore")}</th>
                  <th className="text-left py-1.5 px-2 font-semibold">{t("adminConsole.performance.distribution")}</th>
                </tr>
              </thead>
              <tbody>
                {data.scenarios.map((sc) => {
                  const totalSessions = Object.values(sc.scoreDistribution).reduce((a, b) => a + b, 0);
                  return (
                    <tr key={sc.scenarioId} className="border-b border-violet-100 hover:bg-violet-100/40">
                      <td className="py-2 px-2 font-medium text-slate-700 max-w-xs">{sc.scenarioTitle}</td>
                      <td className="py-2 px-2 text-slate-600">{t("adminConsole.overview.sessionTimes", { sessionCount: sc.sessionCount })}</td>
                      <td className="py-2 px-2">
                        {sc.averageScore === null ? (
                          <span className="text-slate-400 text-xs">{t("adminConsole.overview.noData")}</span>
                        ) : (
                          <span className={`font-semibold ${scoreColor(sc.averageScore)}`}>
                            {t("adminConsole.scenarios.avgPoints", { averageScore: sc.averageScore })}
                            <ScoreDiffBadge score={sc.averageScore} groupAverage={data.groupAverage} />
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2">
                        {totalSessions === 0 ? (
                          <span className="text-slate-400 text-xs">{t("adminConsole.scenarios.none")}</span>
                        ) : (
                          <div className="flex items-center gap-1 min-w-[200px]">
                            {DIST_BUCKETS.map((bucket) => {
                              const count = sc.scoreDistribution[bucket] ?? 0;
                              const pct = totalSessions > 0 ? Math.round((count / totalSessions) * 100) : 0;
                              const colors: Record<string, string> = {
                                '0-20': 'bg-red-400',
                                '21-40': 'bg-orange-400',
                                '41-60': 'bg-yellow-400',
                                '61-80': 'bg-blue-400',
                                '81-100': 'bg-green-400',
                              };
                              if (pct === 0) return null;
                              return (
                                <div
                                  key={bucket}
                                  className={`h-4 rounded-sm ${colors[bucket]} relative group/bar`}
                                  style={{ width: `${pct}%`, minWidth: pct > 0 ? '4px' : '0' }}
                                  title={t("adminConsole.scenarios.bucketSummary", { bucket, count, pct })}
                                />
                              );
                            })}
                            <span className="text-xs text-slate-400 ml-1 whitespace-nowrap">{t("adminConsole.scenarios.totalTimes", { totalSessions })}</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap gap-3 pt-1">
            {DIST_BUCKETS.map((bucket) => {
              const colors: Record<string, string> = {
                '0-20': 'bg-red-400',
                '21-40': 'bg-orange-400',
                '41-60': 'bg-yellow-400',
                '61-80': 'bg-blue-400',
                '81-100': 'bg-green-400',
              };
              return (
                <div key={bucket} className="flex items-center gap-1 text-xs text-slate-500">
                  <div className={`w-3 h-3 rounded-sm ${colors[bucket]}`} />
                  {t("adminConsole.scenarios.bucket", { bucket })}
                </div>
              );
            })}
          </div>
        </div>
      </td>
    </tr>
  );
}

export function ScenariosTab({
  scenarioPerformanceData,
  scenarioPopularityData,
  difficultyPopularityData,
  scenarioDifficultyData,
}: ScenariosTabProps) {
  const { t } = useTranslation();
  const { data: benchmarkGroups, isLoading: benchmarkLoading } = useQuery<BenchmarkGroup[]>({
    queryKey: ["/api/admin/analytics/benchmark-groups"],
    staleTime: 60_000,
  });

  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);

  function toggleGroup(groupName: string) {
    setExpandedGroup(prev => prev === groupName ? null : groupName);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card data-testid="card-scenario-popularity">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.scenarios.popularity")} description={t("adminConsole.scenarios.popularityTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={scenarioPopularityData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="sessions" fill="#10b981" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card data-testid="card-scenario-performance">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.scenarios.performance")} description={t("adminConsole.scenarios.performanceTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={scenarioPerformanceData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis domain={[0, 100]} />
                <Tooltip />
                <Bar dataKey="average" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card data-testid="card-difficulty-popularity">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.scenarios.difficultyPopularity")} description={t("adminConsole.scenarios.difficultyTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={difficultyPopularityData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="difficulty" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="count" fill="#8b5cf6" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card data-testid="card-persona-count-popularity">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.scenarios.byPersonaCount")} description={t("adminConsole.scenarios.byPersonaCountTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={scenarioDifficultyData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="personaCount" label={{ value: t("adminConsole.scenarios.personaCount"), position: "insideBottom", offset: -5 }} />
                <YAxis label={{ value: t("adminConsole.scenarios.sessionCount"), angle: -90, position: "insideLeft" }} />
                <Tooltip formatter={(value) => [t("adminConsole.overview.times", { value }), t("adminConsole.scenarios.sessionCount")]} labelFormatter={(label) => t("adminConsole.scenarios.personas", { label })} />
                <Bar dataKey="count" fill="#8b5cf6" name={t("adminConsole.scenarios.sessionCount")} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <Card data-testid="card-scenario-details">
        <CardHeader>
          <CardTitle><CardInfo title={t("adminConsole.scenarios.detail")} description={t("adminConsole.scenarios.detailTooltip")} /></CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-2">{t("adminConsole.dashboard.scenarios")}</th>
                  <th className="text-left p-2">{t("adminConsole.history.averageScore")}</th>
                  <th className="text-left p-2">{t("adminConsole.scenarios.sessionCount")}</th>
                  <th className="text-left p-2">{t("adminConsole.performance.difficulty")}</th>
                  <th className="text-left p-2">{t("adminConsole.scenarios.personaCount")}</th>
                  <th className="text-left p-2">{t("adminConsole.userEditor.state")}</th>
                </tr>
              </thead>
              <tbody>
                {scenarioPerformanceData.map((scenario, index) => (
                  <tr key={index} className="border-b hover:bg-slate-50" data-testid={`scenario-row-${index}`}>
                    <td className="p-2 font-medium">{scenario.name}</td>
                    <td className="p-2">
                      <span className={`font-semibold ${
                        scenario.average >= 80 ? 'text-green-600' :
                        scenario.average >= 70 ? 'text-blue-600' :
                        scenario.average >= 60 ? 'text-yellow-600' : 'text-red-600'
                      }`}>
                        {t("adminConsole.scenarios.points", { average: scenario.average })}
                      </span>
                    </td>
                    <td className="p-2">{t("adminConsole.overview.sessionTimes", { sessionCount: scenario.sessionCount })}</td>
                    <td className="p-2">
                      {'★'.repeat(Math.min(scenario.difficulty, 4))}{'☆'.repeat(Math.max(0, 4 - scenario.difficulty))}
                    </td>
                    <td className="p-2">{t("adminConsole.overview.people", { value: scenario.personaCount || 0 })}</td>
                    <td className="p-2">
                      <span className={`px-2 py-1 rounded-full text-xs ${
                        scenario.average >= 75 ? 'bg-green-100 text-green-800' :
                        scenario.average >= 65 ? 'bg-yellow-100 text-yellow-800' :
                        'bg-red-100 text-red-800'
                      }`}>
                        {scenario.average >= 75 ? t("adminConsole.scenarios.excellent") : scenario.average >= 65 ? t("adminConsole.history.levelAverage") : t("adminConsole.history.levelNeedsWork")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Benchmark Group Comparison */}
      {(benchmarkLoading || (benchmarkGroups && benchmarkGroups.length > 0)) && (
        <Card data-testid="card-benchmark-groups">
          <CardHeader>
            <CardTitle>
              <CardInfo
                title={t("adminConsole.scenarios.benchmark")}
                description={t("adminConsole.scenarios.benchmarkTooltip")}
              />
            </CardTitle>
          </CardHeader>
          <CardContent>
            {benchmarkLoading ? (
              <div className="flex items-center justify-center h-24 text-slate-400 text-sm">{t("adminConsole.scenarios.loading")}</div>
            ) : benchmarkGroups && benchmarkGroups.length > 0 ? (
              <div className="space-y-4">
                {benchmarkGroups.some(bg => bg.sessionCount > 0) ? (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={benchmarkGroups.map(bg => ({
                      name: bg.benchmarkGroup,
                      average: bg.averageScore ?? 0,
                      sessions: bg.sessionCount,
                    }))}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis domain={[0, 100]} />
                      <Tooltip
                        formatter={(value, name) => [
                          name === 'average' ? t("adminConsole.history.points", { value }) : t("adminConsole.overview.times", { value }),
                          name === 'average' ? t("adminConsole.history.averageScore") : t("adminConsole.scenarios.sessionCount"),
                        ]}
                      />
                      <Bar dataKey="average" fill="#7c3aed" name="average" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-24 text-slate-400 text-sm">
                    {t("adminConsole.scenarios.noSessionData")}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b bg-slate-50">
                        <th className="text-left p-2 font-semibold w-6"></th>
                        <th className="text-left p-2 font-semibold">{t("adminConsole.scenarios.group")}</th>
                        <th className="text-left p-2 font-semibold">{t("adminConsole.scenarios.scenarioCount")}</th>
                        <th className="text-left p-2 font-semibold">{t("adminConsole.scenarios.sessionCount")}</th>
                        <th className="text-left p-2 font-semibold">{t("adminConsole.history.averageScore")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {benchmarkGroups.map((bg, idx) => {
                        const isExpanded = expandedGroup === bg.benchmarkGroup;
                        return (
                          <Fragment key={idx}>
                            <tr
                              className="border-b hover:bg-violet-50 cursor-pointer select-none transition-colors"
                              onClick={() => toggleGroup(bg.benchmarkGroup)}
                              data-testid={`benchmark-row-${idx}`}
                            >
                              <td className="p-2 text-slate-400">
                                {isExpanded
                                  ? <ChevronDown className="w-4 h-4 text-violet-600" />
                                  : <ChevronRight className="w-4 h-4" />}
                              </td>
                              <td className="p-2 font-medium text-violet-700">
                                <span className="bg-violet-100 px-2 py-0.5 rounded-full text-xs">{bg.benchmarkGroup}</span>
                              </td>
                              <td className="p-2 text-slate-600">{t("adminConsole.scenarios.countUnit", { scenarioCount: bg.scenarioCount })}</td>
                              <td className="p-2">
                                {bg.sessionCount === 0 ? (
                                  <span className="text-slate-400 text-xs italic">{t("adminConsole.scenarios.noSessions")}</span>
                                ) : (
                                  <span className="text-slate-600">{t("adminConsole.overview.sessionTimes", { sessionCount: bg.sessionCount })}</span>
                                )}
                              </td>
                              <td className="p-2">
                                {bg.averageScore === null ? (
                                  <span className="text-slate-400 text-xs">{t("adminConsole.overview.noData")}</span>
                                ) : (
                                  <span className={`font-semibold ${
                                    bg.averageScore >= 80 ? 'text-green-600' :
                                    bg.averageScore >= 70 ? 'text-blue-600' :
                                    bg.averageScore >= 60 ? 'text-yellow-600' : 'text-red-600'
                                  }`}>
                                    {t("adminConsole.scenarios.avgPoints", { averageScore: bg.averageScore })}
                                  </span>
                                )}
                              </td>
                            </tr>
                            {isExpanded && (
                              <BenchmarkGroupDetailRow groupName={bg.benchmarkGroup} />
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
