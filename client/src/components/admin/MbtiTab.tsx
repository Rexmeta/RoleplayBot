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
import type { AnalyticsOverview, PerformanceData } from "./adminTypes";
import { useTranslation } from "react-i18next";

interface MbtiTabProps {
  overview: AnalyticsOverview | undefined;
  performance: PerformanceData | undefined;
  mbtiUsageData: Array<{ name: string; count: number }>;
}

export function MbtiTab({ overview, performance, mbtiUsageData }: MbtiTabProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card data-testid="card-mbti-usage">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.mbti.usage")} description={t("adminConsole.mbti.usageTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={mbtiUsageData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip formatter={(value, name) => [t("adminConsole.overview.times", { value }), name === 'count' ? t("adminConsole.mbti.useCount") : name]} />
                <Bar dataKey="count" fill="#8b5cf6" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card data-testid="card-mbti-performance">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.mbti.performance")} description={t("adminConsole.mbti.performanceTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={performance ? Object.entries(performance.mbtiPerformance).map(([mbti, data]) => ({
                name: mbti.toUpperCase(),
                average: data.average,
                count: data.count
              })) : []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis domain={[0, 100]} />
                <Tooltip formatter={(value, name) => [
                  name === 'average' ? t("adminConsole.history.points", { value }) : t("adminConsole.overview.times", { value }),
                  name === 'average' ? t("adminConsole.history.averageScore") : t("adminConsole.scenarios.sessionCount")
                ]} />
                <Bar dataKey="average" fill="#06b6d4" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <Card data-testid="card-mbti-details">
        <CardHeader>
          <CardTitle><CardInfo title={t("adminConsole.mbti.detail")} description={t("adminConsole.mbti.detailTooltip")} /></CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-2">{t("adminConsole.mbti.type")}</th>
                  <th className="text-left p-2">{t("adminConsole.history.averageScore")}</th>
                  <th className="text-left p-2">{t("adminConsole.scenarios.sessionCount")}</th>
                  <th className="text-left p-2">{t("adminConsole.mbti.share")}</th>
                  <th className="text-left p-2">{t("adminConsole.mbti.level")}</th>
                </tr>
              </thead>
              <tbody>
                {performance ? Object.entries(performance.mbtiPerformance).map(([mbti, data], index) => {
                  const usageCount = overview?.mbtiUsage[mbti] || 0;
                  const usagePercentage = overview?.totalSessions ? Math.round((usageCount / overview.totalSessions) * 100) : 0;
                  return (
                    <tr key={index} className="border-b hover:bg-slate-50" data-testid={`mbti-row-${index}`}>
                      <td className="p-2 font-medium">{mbti.toUpperCase()}</td>
                      <td className="p-2">
                        <span className={`font-semibold ${
                          data.average >= 80 ? 'text-green-600' :
                          data.average >= 70 ? 'text-blue-600' :
                          data.average >= 60 ? 'text-yellow-600' : 'text-red-600'
                        }`}>
                          {t("adminConsole.scenarios.points", { average: data.average })}
                        </span>
                      </td>
                      <td className="p-2">{t("adminConsole.overview.countTimes", { count: data.count })}</td>
                      <td className="p-2">{usagePercentage}%</td>
                      <td className="p-2">
                        <span className={`px-2 py-1 rounded-full text-xs ${
                          data.average >= 80 ? 'bg-green-100 text-green-800' :
                          data.average >= 70 ? 'bg-blue-100 text-blue-800' :
                          data.average >= 60 ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'
                        }`}>
                          {data.average >= 80 ? t("adminConsole.mbti.outstanding") :
                           data.average >= 70 ? t("adminConsole.scenarios.excellent") :
                           data.average >= 60 ? t("adminConsole.history.levelAverage") : t("adminConsole.history.levelNeedsWork")}
                        </span>
                      </td>
                    </tr>
                  );
                }) : []}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
