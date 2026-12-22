import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { authFetch } from "@/lib/authFetch";
import { Activity, ArrowDownToLine, ArrowUpFromLine, Zap, DollarSign, AlertCircle, Info, Users, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

interface DailyRow {
  date: string;
  requestCount: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedTokens: number;
  totalCostUsd: number;
}

interface FeatureRow {
  feature: string;
  requestCount: number;
  totalTokens: number;
  totalCostUsd: number;
}

interface ModelRow {
  model: string;
  provider: string;
  requestCount: number;
  totalTokens: number;
  totalCostUsd: number;
}

interface UserRow {
  userId: string | null;
  userName: string;
  userEmail: string;
  requestCount: number;
  totalTokens: number;
  totalCostUsd: number;
}

interface UsageSummary {
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCachedTokens: number;
  totalCostUsd: number;
}

interface UsageResponse {
  rows: DailyRow[];
  summary: UsageSummary;
  byFeature: FeatureRow[];
  byModel: ModelRow[];
  byUser: UserRow[];
}

function getDefaultDates() {
  const today = new Date();
  const from = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
  const to = today.toISOString().slice(0, 10);
  return { from, to };
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function fmtCost(n: number): string {
  if (n === 0) return "$0.00";
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

const FEATURE_COLORS = ["#8b5cf6", "#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#06b6d4", "#ec4899"];
const MODEL_COLORS   = ["#6366f1", "#14b8a6", "#f97316", "#84cc16", "#e11d48", "#0ea5e9"];
const USER_BAR_COLOR = "#3b82f6";

const FEATURE_LABELS: Record<string, string> = {
  get conversation() { return i18n.t("adminConsole.apiUsage.conversation"); },
  get feedback() { return i18n.t("adminConsole.apiUsage.feedback"); },
  get voice() { return i18n.t("adminConsole.apiUsage.voice"); },
  get emotion() { return i18n.t("adminConsole.apiUsage.emotion"); },
  get strategy() { return i18n.t("adminConsole.apiUsage.strategy"); },
  get translation() { return i18n.t("adminConsole.dashboard.translations"); },
  get scenario_generation() { return i18n.t("adminConsole.apiUsage.scenarioGen"); },
  get image_generation() { return i18n.t("adminConsole.apiUsage.imageGen"); },
};

function featureLabel(f: string): string {
  return FEATURE_LABELS[f] ?? f;
}

interface ApiUsageTabProps {
  userRole?: string;
}

function UserDrillDownModal({
  user,
  from,
  to,
  onClose,
}: {
  user: UserRow;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data, isLoading, isError } = useQuery<UsageResponse>({
    queryKey: ["/api/admin/analytics/ai-usage", from, to, user.userId],
    queryFn: () =>
      authFetch(
        `/api/admin/analytics/ai-usage?from=${from}&to=${to}&userId=${encodeURIComponent(user.userId ?? "")}`
      ),
    staleTime: 1000 * 60 * 2,
    enabled: !!user.userId,
  });

  const byFeature = (data?.byFeature ?? []).map((r) => ({
    ...r,
    feature: featureLabel(r.feature),
  }));
  const byModel = data?.byModel ?? [];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="w-5 h-5 text-violet-500" />
            {t("adminConsole.apiUsage.userDetail", { userName: user.userName })}
          </DialogTitle>
          <p className="text-sm text-slate-500 mt-1">{user.userEmail} · {from} ~ {to}</p>
        </DialogHeader>

        {isLoading ? (
          <div className="space-y-3 py-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : isError ? (
          <div className="flex items-center gap-2 text-red-600 py-8 justify-center">
            <AlertCircle className="w-5 h-5" />
            {t("adminConsole.apiUsage.loadFailed")}
          </div>
        ) : !user.userId ? (
          <p className="text-slate-500 text-sm py-6 text-center">{t("adminConsole.apiUsage.noUserId")}</p>
        ) : (
          <div className="space-y-5 mt-2">
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-blue-50 rounded-lg p-3 text-center">
                <p className="text-xs text-slate-500 mb-1">{t("adminConsole.apiUsage.requests")}</p>
                <p className="text-xl font-bold text-slate-800">{user.requestCount.toLocaleString()}</p>
              </div>
              <div className="bg-violet-50 rounded-lg p-3 text-center">
                <p className="text-xs text-slate-500 mb-1">{t("adminConsole.apiUsage.totalTokens")}</p>
                <p className="text-xl font-bold text-slate-800">{fmt(user.totalTokens)}</p>
              </div>
              <div className="bg-green-50 rounded-lg p-3 text-center">
                <p className="text-xs text-slate-500 mb-1">{t("adminConsole.apiUsage.estimatedCost")}</p>
                <p className="text-xl font-bold text-slate-800">{fmtCost(user.totalCostUsd)}</p>
              </div>
            </div>

            {byFeature.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-700 mb-3">{t("adminConsole.apiUsage.byFeature")}</h3>
                <div className="flex flex-col gap-4">
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie
                        data={byFeature}
                        dataKey="totalTokens"
                        nameKey="feature"
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        label={({ feature, percent }) =>
                          `${feature}: ${(percent * 100).toFixed(0)}%`
                        }
                      >
                        {byFeature.map((_, i) => (
                          <Cell key={i} fill={FEATURE_COLORS[i % FEATURE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number, name: string) => [
                          fmt(value),
                          name === "totalTokens" ? t("adminConsole.apiUsage.tokens") : name,
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>

                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-slate-500">
                          <th className="text-left py-2 pr-4">{t("adminConsole.apiUsage.feature")}</th>
                          <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.requests")}</th>
                          <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.totalTokens")}</th>
                          <th className="text-right py-2">{t("adminConsole.apiUsage.estimatedCost")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {byFeature.map((r, i) => (
                          <tr key={i} className="border-b last:border-0 hover:bg-slate-50">
                            <td className="py-2 pr-4 font-medium flex items-center gap-2">
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0"
                                style={{ background: FEATURE_COLORS[i % FEATURE_COLORS.length] }}
                              />
                              {r.feature}
                            </td>
                            <td className="text-right py-2 pr-4">{r.requestCount.toLocaleString()}</td>
                            <td className="text-right py-2 pr-4">{fmt(r.totalTokens)}</td>
                            <td className="text-right py-2 text-slate-600">{fmtCost(r.totalCostUsd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {byModel.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-700 mb-3">{t("adminConsole.apiUsage.byModel")}</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-slate-500">
                        <th className="text-left py-2 pr-4">{t("adminConsole.apiUsage.model")}</th>
                        <th className="text-left py-2 pr-4">{t("adminConsole.apiUsage.provider")}</th>
                        <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.requests")}</th>
                        <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.totalTokens")}</th>
                        <th className="text-right py-2">{t("adminConsole.apiUsage.estimatedCost")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {byModel.map((r, i) => (
                        <tr key={i} className="border-b last:border-0 hover:bg-slate-50">
                          <td className="py-2 pr-4 font-medium">{r.model}</td>
                          <td className="py-2 pr-4 text-slate-500">{r.provider}</td>
                          <td className="text-right py-2 pr-4">{r.requestCount.toLocaleString()}</td>
                          <td className="text-right py-2 pr-4">{fmt(r.totalTokens)}</td>
                          <td className="text-right py-2 text-slate-600">{fmtCost(r.totalCostUsd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {byFeature.length === 0 && byModel.length === 0 && (
              <p className="text-center text-slate-500 py-8 text-sm">{t("adminConsole.apiUsage.noPeriodData")}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ApiUsageTab({ userRole }: ApiUsageTabProps = {}) {
  const { t } = useTranslation();
  const defaults = getDefaultDates();
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [appliedFrom, setAppliedFrom] = useState(defaults.from);
  const [appliedTo, setAppliedTo] = useState(defaults.to);
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);

  const {
    data: usageData,
    isLoading,
    isError,
  } = useQuery<UsageResponse>({
    queryKey: ["/api/admin/analytics/ai-usage", appliedFrom, appliedTo],
    queryFn: () => authFetch(`/api/admin/analytics/ai-usage?from=${appliedFrom}&to=${appliedTo}`),
    staleTime: 1000 * 60 * 2,
  });

  function handleApply() {
    setAppliedFrom(from);
    setAppliedTo(to);
  }

  const isOperator = userRole === "operator";

  const summary = usageData?.summary;
  const rows = usageData?.rows ?? [];
  const byFeature = (usageData?.byFeature ?? []).map(r => ({ ...r, feature: featureLabel(r.feature) }));
  const byModel = usageData?.byModel ?? [];
  const byUser = usageData?.byUser ?? [];

  const summaryCards = [
    {
      label: t("adminConsole.apiUsage.totalRequests"),
      value: summary ? fmt(summary.totalRequests) : "–",
      icon: <Activity className="w-5 h-5 text-blue-500" />,
      bg: "bg-blue-50",
    },
    {
      label: t("adminConsole.apiUsage.inputTokens"),
      value: summary ? fmt(summary.totalInputTokens) : "–",
      icon: <ArrowDownToLine className="w-5 h-5 text-violet-500" />,
      bg: "bg-violet-50",
    },
    {
      label: t("adminConsole.apiUsage.outputTokens"),
      value: summary ? fmt(summary.totalOutputTokens) : "–",
      icon: <ArrowUpFromLine className="w-5 h-5 text-emerald-500" />,
      bg: "bg-emerald-50",
    },
    {
      label: t("adminConsole.apiUsage.totalTokens"),
      value: summary ? fmt(summary.totalInputTokens + summary.totalOutputTokens) : "–",
      icon: <Zap className="w-5 h-5 text-amber-500" />,
      bg: "bg-amber-50",
    },
    {
      label: t("adminConsole.apiUsage.estimatedCost"),
      value: summary ? fmtCost(summary.totalCostUsd ?? 0) : "–",
      icon: <DollarSign className="w-5 h-5 text-green-500" />,
      bg: "bg-green-50",
    },
  ];

  return (
    <div className="space-y-6">
      <div
        className={`flex items-start gap-3 p-4 rounded-lg border ${
          isOperator
            ? "bg-blue-50 border-blue-200 text-blue-800"
            : "bg-slate-50 border-slate-200 text-slate-700"
        }`}
      >
        <Info className={`w-5 h-5 mt-0.5 flex-shrink-0 ${isOperator ? "text-blue-500" : "text-slate-500"}`} />
        <span className="text-sm font-medium">
          {isOperator
            ? t("adminConsole.apiUsage.orgScopeNote")
            : t("adminConsole.apiUsage.allScopeNote")}
        </span>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="w-5 h-5" />
            {t("adminConsole.apiUsage.title")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label htmlFor="usage-from">{t("adminConsole.apiUsage.startDate")}</Label>
              <Input
                id="usage-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="w-40"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="usage-to">{t("adminConsole.apiUsage.endDate")}</Label>
              <Input
                id="usage-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="w-40"
              />
            </div>
            <Button onClick={handleApply} disabled={isLoading}>
              {t("adminConsole.apiUsage.query")}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {summaryCards.map((card) => (
          <Card key={card.label} className={card.bg}>
            <CardContent className="pt-5">
              <div className="flex items-center gap-2 mb-1">
                {card.icon}
                <span className="text-xs font-medium text-slate-600">{card.label}</span>
              </div>
              {isLoading ? (
                <Skeleton className="h-8 w-24" />
              ) : (
                <p className="text-2xl font-bold text-slate-800">{card.value}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("adminConsole.apiUsage.dailyTokens")}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2 py-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : isError ? (
            <div className="flex items-center gap-2 text-red-600 py-8 justify-center">
              <AlertCircle className="w-5 h-5" />
              {t("adminConsole.apiUsage.loadFailed")}
            </div>
          ) : rows.length === 0 ? (
            <p className="text-center text-slate-500 py-12">
              {t("adminConsole.apiUsage.noSelectedData")}
            </p>
          ) : (
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={rows} margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis tickFormatter={(v) => fmt(v)} tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number, name: string) => [
                    fmt(value),
                    name === "inputTokens" ? t("adminConsole.apiUsage.inputTokens") : name === "outputTokens" ? t("adminConsole.apiUsage.outputTokens") : name,
                  ]}
                />
                <Legend
                  formatter={(value) =>
                    value === "inputTokens" ? t("adminConsole.apiUsage.inputTokens") : value === "outputTokens" ? t("adminConsole.apiUsage.outputTokens") : value
                  }
                />
                <Bar dataKey="inputTokens"  stackId="tokens" fill="#8b5cf6" name="inputTokens" />
                <Bar dataKey="outputTokens" stackId="tokens" fill="#10b981" name="outputTokens" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("adminConsole.apiUsage.byFeature")}</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : byFeature.length === 0 ? (
              <p className="text-center text-slate-500 py-12 text-sm">{t("adminConsole.overview.noData")}</p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie
                    data={byFeature}
                    dataKey="totalTokens"
                    nameKey="feature"
                    cx="50%"
                    cy="50%"
                    outerRadius={90}
                    label={({ feature, percent }) =>
                      `${feature}: ${(percent * 100).toFixed(0)}%`
                    }
                  >
                    {byFeature.map((_, i) => (
                      <Cell key={i} fill={FEATURE_COLORS[i % FEATURE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number, name: string) => [fmt(value), name === "totalTokens" ? t("adminConsole.apiUsage.tokens") : name]}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("adminConsole.apiUsage.byModel")}</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-64 w-full" />
            ) : byModel.length === 0 ? (
              <p className="text-center text-slate-500 py-12 text-sm">{t("adminConsole.overview.noData")}</p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart
                  data={byModel}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" tickFormatter={(v) => fmt(v)} tick={{ fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="model"
                    tick={{ fontSize: 11 }}
                    width={120}
                    tickFormatter={(v: string) => (v.length > 18 ? v.slice(0, 18) + "…" : v)}
                  />
                  <Tooltip
                    formatter={(value: number, name: string) => [
                      fmt(value),
                      name === "totalTokens" ? t("adminConsole.apiUsage.totalTokens") : name,
                    ]}
                  />
                  {byModel.map((_, i) => null)}
                  <Bar dataKey="totalTokens" name="totalTokens" radius={[0, 3, 3, 0]}>
                    {byModel.map((_, i) => (
                      <Cell key={i} fill={MODEL_COLORS[i % MODEL_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {rows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("adminConsole.apiUsage.featureDetail")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="text-left py-2 pr-4">{t("adminConsole.apiUsage.feature")}</th>
                    <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.requests")}</th>
                    <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.totalTokens")}</th>
                    <th className="text-right py-2">{t("adminConsole.apiUsage.estimatedCost")}</th>
                  </tr>
                </thead>
                <tbody>
                  {byFeature.map((r, i) => (
                    <tr key={i} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="py-2 pr-4 font-medium">{r.feature}</td>
                      <td className="text-right py-2 pr-4">{r.requestCount.toLocaleString()}</td>
                      <td className="text-right py-2 pr-4">{fmt(r.totalTokens)}</td>
                      <td className="text-right py-2 text-slate-600">{fmtCost(r.totalCostUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="w-5 h-5" />
            {t("adminConsole.apiUsage.byUser")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2 py-4">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-full" />
            </div>
          ) : byUser.length === 0 ? (
            <p className="text-center text-slate-500 py-8 text-sm">
              {t("adminConsole.apiUsage.noUserData")}
            </p>
          ) : (
            <div className="space-y-6">
              {(() => {
                const top10 = [...byUser]
                  .sort((a, b) => b.totalTokens - a.totalTokens)
                  .slice(0, 10)
                  .map((r) => ({
                    ...r,
                    label: r.userName || r.userEmail || t("adminConsole.apiUsage.unknown"),
                  }));
                const chartHeight = Math.max(160, top10.length * 40 + 24);
                const labelWidth = Math.min(
                  160,
                  Math.max(80, ...top10.map((r) => r.label.length * 8))
                );
                return (
                  <div>
                    <p className="text-xs font-medium text-slate-500 mb-2">
                      {t("adminConsole.apiUsage.topUsers", { count: top10.length })}
                    </p>
                    <ResponsiveContainer width="100%" height={chartHeight}>
                      <BarChart
                        data={top10}
                        layout="vertical"
                        margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis
                          type="number"
                          tickFormatter={(v) => fmt(v)}
                          tick={{ fontSize: 11 }}
                        />
                        <YAxis
                          type="category"
                          dataKey="label"
                          tick={{ fontSize: 11 }}
                          width={labelWidth}
                          tickFormatter={(v: string) =>
                            v.length > 20 ? v.slice(0, 20) + "…" : v
                          }
                        />
                        <Tooltip
                          formatter={(value: number, name: string) => [
                            fmt(value),
                            name === "totalTokens" ? t("adminConsole.apiUsage.totalTokens") : name,
                          ]}
                          labelFormatter={(label) => t("adminConsole.apiUsage.userLabel", { label })}
                        />
                        <Bar
                          dataKey="totalTokens"
                          name="totalTokens"
                          fill={USER_BAR_COLOR}
                          radius={[0, 3, 3, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                );
              })()}
              <div>
                <p className="text-xs text-slate-400 mb-3">{t("adminConsole.apiUsage.rowHint")}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-slate-500">
                        <th className="text-left py-2 pr-4">{t("adminConsole.language.name")}</th>
                        <th className="text-left py-2 pr-4">{t("adminConsole.participants.email")}</th>
                        <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.requests")}</th>
                        <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.totalTokens")}</th>
                        <th className="text-right py-2 pr-4">{t("adminConsole.apiUsage.estimatedCost")}</th>
                        <th className="w-6" />
                      </tr>
                    </thead>
                    <tbody>
                      {byUser.map((r, i) => {
                        const clickable = !!r.userId;
                        return (
                          <tr
                            key={r.userId ?? i}
                            className={`border-b last:border-0 transition-colors ${
                              clickable
                                ? "hover:bg-violet-50 cursor-pointer"
                                : "opacity-70"
                            }`}
                            onClick={clickable ? () => setSelectedUser(r) : undefined}
                          >
                            <td className="py-2 pr-4 font-medium">{r.userName}</td>
                            <td className="py-2 pr-4 text-slate-500">{r.userEmail || "—"}</td>
                            <td className="text-right py-2 pr-4">{r.requestCount.toLocaleString()}</td>
                            <td className="text-right py-2 pr-4">{fmt(r.totalTokens)}</td>
                            <td className="text-right py-2 pr-4 text-slate-600">{fmtCost(r.totalCostUsd)}</td>
                            <td className="py-2 text-slate-400">
                              {clickable && <ChevronRight className="w-4 h-4" />}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedUser && (
        <UserDrillDownModal
          user={selectedUser}
          from={appliedFrom}
          to={appliedTo}
          onClose={() => setSelectedUser(null)}
        />
      )}
    </div>
  );
}
