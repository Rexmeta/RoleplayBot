import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { CardInfo } from "./AdminCardInfo";
import type { TrendsData } from "./adminTypes";
import { useTranslation } from "react-i18next";

interface TrendsTabProps {
  trends: TrendsData | undefined;
}

export function TrendsTab({ trends }: TrendsTabProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6">
        <Card data-testid="card-daily-usage">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.trends.dailyUsage")} description={t("adminConsole.trends.dailyUsageTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={trends?.dailyUsage || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="sessions" stroke="#3b82f6" name={t("adminConsole.trends.started")} />
                <Line type="monotone" dataKey="completed" stroke="#10b981" name={t("adminConsole.trends.completed")} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card data-testid="card-performance-trends">
          <CardHeader>
            <CardTitle><CardInfo title={t("adminConsole.trends.performance")} description={t("adminConsole.trends.performanceTooltip")} /></CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={trends?.performanceTrends || []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="session" />
                <YAxis domain={[0, 100]} />
                <Tooltip />
                <Line type="monotone" dataKey="score" stroke="#f59e0b" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
