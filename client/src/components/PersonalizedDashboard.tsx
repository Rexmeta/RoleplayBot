import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronDown, Play } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { type ComplexScenario } from "@/lib/scenario-system";

interface DashboardSummary {
  resumeScenario: {
    scenarioRunId: string;
    scenarioId: string;
    scenarioName: string;
    startedAt: string;
  } | null;
  lastCompletedScenario: {
    scenarioRunId: string;
    scenarioId: string;
    scenarioName: string;
    completedAt: string;
    score: number | null;
  } | null;
  recommendedScenarioId: string | null;
  isRecommendationRechallenge: boolean;
  totalCompleted: number;
  totalScenarios: number;
  averageScore: number | null;
  totalPracticeCount: number;
  categoryScores: {
    categoryId: string;
    categoryName: string;
    averageScore: number;
    count: number;
  }[];
}

interface PersonalizedDashboardProps {
  onResumeScenario?: (scenarioRunId: string, scenarioId: string) => void;
  onRecommendedScenario?: (scenarioId: string) => void;
  scenarios?: ComplexScenario[];
  /** "sidebar" renders a compact version for the scenario library sidebar */
  variant?: "default" | "sidebar";
}

function formatDate(dateStr: string, t: (key: string, options?: Record<string, unknown>) => string, language: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return t("dashboard.today");
  if (diffDays === 1) return t("dashboard.yesterday");
  if (diffDays < 7) return t("dashboard.daysAgo", { count: diffDays });
  const locale = language === "zh" ? "zh-CN" : language === "ja" ? "ja-JP" : language === "en" ? "en-US" : "ko-KR";
  return date.toLocaleDateString(locale, { month: "long", day: "numeric" });
}

function ScoreBadge({ score, t }: { score: number | null; t: (key: string, options?: Record<string, unknown>) => string }) {
  if (score === null) return <span className="text-slate-400 text-sm">{t("dashboard.noScore")}</span>;
  const color =
    score >= 80
      ? "text-green-600 bg-green-50"
      : score >= 60
      ? "text-yellow-600 bg-yellow-50"
      : "text-red-600 bg-red-50";
  return (
    <span className={`text-sm font-semibold px-2 py-0.5 rounded-full ${color}`}>
      {t("dashboard.scoreValue", { score: Number(score).toFixed(1) })}
    </span>
  );
}

export default function PersonalizedDashboard({
  onResumeScenario,
  onRecommendedScenario,
  scenarios = [],
  variant = "default",
}: PersonalizedDashboardProps) {
  const { t, i18n } = useTranslation();
  const { user, isLoading: authLoading, isAuthenticated } = useAuth();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const summaryUserId = !authLoading && isAuthenticated && user?.id && !user.isGuest
    ? user.id
    : null;

  const { data: summary, isLoading } = useQuery<DashboardSummary>({
    // The URL is shared, but the response belongs exclusively to this account.
    queryKey: ["/api/dashboard/summary", summaryUserId],
    queryFn: async ({ signal }) => {
      if (!summaryUserId) throw new Error("An authenticated learner is required");
      const token = localStorage.getItem("authToken");
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch("/api/dashboard/summary", {
        credentials: "include",
        headers,
        signal,
      });
      if (!res.ok) throw new Error("Failed to fetch dashboard summary");
      return res.json();
    },
    enabled: summaryUserId !== null,
    // Never carry an old observer's data over an account-key change, even if
    // the application later enables keepPreviousData in its query defaults.
    placeholderData: undefined,
    staleTime: 1000 * 60 * 5,
  });

  if (!summaryUserId || !user) return null;

  if (isLoading && variant === "sidebar") {
    return (
      <div className="space-y-2" data-testid="dashboard-sidebar-loading">
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-10 rounded-xl" />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mb-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-20 rounded-xl mb-4" />
        <Skeleton className="h-36 rounded-xl" />
      </div>
    );
  }

  if (!summary) return null;

  const recommendedScenario = summary.recommendedScenarioId
    ? scenarios.find((s) => s.id === summary.recommendedScenarioId)
    : null;
  const resumeScenario = summary.resumeScenario
    ? scenarios.find((s) => s.id === summary.resumeScenario?.scenarioId)
    : null;
  const lastCompletedScenario = summary.lastCompletedScenario
    ? scenarios.find((s) => s.id === summary.lastCompletedScenario?.scenarioId)
    : null;

  const completionRate =
    summary.totalScenarios > 0
      ? Math.min(100, Math.round((summary.totalCompleted / summary.totalScenarios) * 100))
      : 0;

  if (variant === "sidebar") {
    const resume = summary.resumeScenario;
    return (
      <div className="space-y-2" data-testid="dashboard-sidebar">
        {resume && (
          <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-3" data-testid="dashboard-resume-card">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-indigo-700">{t("dashboard.resume")}</p>
            <p className="mt-1 text-sm font-semibold leading-snug text-slate-900 line-clamp-2">{resumeScenario?.title ?? resume.scenarioName}</p>
            <p className="mt-0.5 text-xs text-slate-500">{t("dashboard.startedDate", { date: formatDate(resume.startedAt, t, i18n.language) })}</p>
            <Button
              size="sm"
              className="mt-2.5 h-9 w-full rounded-lg bg-indigo-700 text-xs text-white hover:bg-indigo-800"
              onClick={() => onResumeScenario?.(resume.scenarioRunId, resume.scenarioId)}
              data-testid="button-resume-scenario"
            >
              <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {t("dashboard.resumePractice")}
            </Button>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setSummaryOpen((v) => !v)}
            aria-expanded={summaryOpen}
            aria-controls="learning-summary-panel"
            className="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            data-testid="toggle-learning-summary"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-800">{t("dashboard.learningSummary")}</span>
              <span className="block text-xs text-slate-500">
                {t("dashboard.completedCount", { completed: summary.totalCompleted, total: summary.totalScenarios })} · {completionRate}%
              </span>
            </span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none ${summaryOpen ? "rotate-180" : ""}`} aria-hidden />
          </button>
          {summaryOpen && (
            <div id="learning-summary-panel" className="space-y-3 border-t border-slate-100 px-3 pb-3 pt-2.5 text-xs" data-testid="learning-summary-panel">
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-indigo-600" style={{ width: `${completionRate}%` }} />
              </div>
              <dl className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-slate-500">{t("dashboard.averageScore")}</dt>
                  <dd className="font-semibold text-slate-800">{summary.averageScore !== null ? t("dashboard.scoreValue", { score: summary.averageScore }) : "—"}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">{t("dashboard.totalPractice")}</dt>
                  <dd className="font-semibold text-slate-800">{t("dashboard.practiceCount", { count: summary.totalPracticeCount })}</dd>
                </div>
              </dl>
              {summary.lastCompletedScenario && (
                <div>
                  <p className="text-slate-500">{t("dashboard.recentlyCompleted")}</p>
                  <p className="font-medium text-slate-800 line-clamp-2">{lastCompletedScenario?.title ?? summary.lastCompletedScenario.scenarioName}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-slate-400">{formatDate(summary.lastCompletedScenario.completedAt, t, i18n.language)}</span>
                    <ScoreBadge score={summary.lastCompletedScenario.score} t={t} />
                  </div>
                </div>
              )}
              {recommendedScenario && (
                <div>
                  <p className="text-slate-500">{summary.isRecommendationRechallenge ? t("dashboard.rechallenge") : t("dashboard.todaysRecommendation")}</p>
                  <button
                    type="button"
                    onClick={() => onRecommendedScenario?.(recommendedScenario.id)}
                    className="mt-0.5 text-left font-medium text-indigo-800 underline-offset-2 hover:underline"
                    data-testid="button-recommended-scenario"
                  >
                    {recommendedScenario.title}
                  </button>
                </div>
              )}
              {summary.categoryScores.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-slate-500">{t("dashboard.categoryAverage")}</p>
                  {summary.categoryScores.map((cat) => (
                    <div key={cat.categoryId} className="flex items-center gap-2">
                      <span className="w-20 shrink-0 truncate text-slate-600" title={cat.categoryName}>{cat.categoryName}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-indigo-400" style={{ width: `${cat.averageScore}%` }} />
                      </div>
                      <span className="w-9 shrink-0 text-right font-semibold text-slate-700">{cat.averageScore}</span>
                    </div>
                  ))}
                </div>
              )}
              <Link href="/mypage" className="inline-block font-medium text-indigo-800 underline-offset-2 hover:underline" data-testid="link-mypage-summary">
                {t("dashboard.viewAllHistory")}
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mb-8">
      <div className="flex items-center gap-2 mb-4">
        <h2 className="text-lg font-bold text-slate-800">
          {t("dashboard.learningStatus", { name: user.name })}
        </h2>
        <span className="text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
          {t("dashboard.personalized")}
        </span>
      </div>

      {/* 세 카드 행 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        {/* 이어하기 카드 */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-2 shadow-sm">
          <div className="flex items-center gap-2 text-indigo-600 font-semibold text-sm">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            {t("dashboard.resume")}
          </div>
          {summary.resumeScenario ? (
            <>
              <p className="text-slate-800 font-medium text-sm leading-tight line-clamp-2">
                {resumeScenario?.title ?? summary.resumeScenario.scenarioName}
              </p>
              <p className="text-xs text-slate-400">
                {t("dashboard.startedDate", { date: formatDate(summary.resumeScenario.startedAt, t, i18n.language) })}
              </p>
              <Button
                size="sm"
                className="mt-auto bg-indigo-600 hover:bg-indigo-700 text-white text-xs"
                onClick={() =>
                  onResumeScenario?.(
                    summary.resumeScenario!.scenarioRunId,
                    summary.resumeScenario!.scenarioId
                  )
                }
              >
                {t("dashboard.resumePractice")}
              </Button>
            </>
          ) : (
            <p className="text-slate-400 text-sm mt-1">{t("dashboard.noActiveScenario")}</p>
          )}
        </div>

        {/* 최근 연습 카드 */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-2 shadow-sm">
          <div className="flex items-center gap-2 text-emerald-600 font-semibold text-sm">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
            {t("dashboard.lastPracticedScenario")}
          </div>
          {summary.lastCompletedScenario ? (
            <>
              <p className="text-slate-800 font-medium text-sm leading-tight line-clamp-2">
                {lastCompletedScenario?.title ?? summary.lastCompletedScenario.scenarioName}
              </p>
              <div className="flex items-center gap-2">
                <p className="text-xs text-slate-400">
                  {t("dashboard.completedDate", { date: formatDate(summary.lastCompletedScenario.completedAt, t, i18n.language) })}
                </p>
                <ScoreBadge score={summary.lastCompletedScenario.score} t={t} />
              </div>
            </>
          ) : (
            <p className="text-slate-400 text-sm mt-1">{t("dashboard.noCompletedScenario")}</p>
          )}
        </div>

        {/* 오늘의 추천 카드 */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-2 shadow-sm">
          <div className="flex items-center gap-2 text-amber-600 font-semibold text-sm">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            {t("dashboard.todaysRecommendation")}
          </div>
          {recommendedScenario ? (
            <>
              <p className="text-slate-800 font-medium text-sm leading-tight line-clamp-2">
                {recommendedScenario.title}
              </p>
              <p className="text-xs text-slate-400">
                {summary.isRecommendationRechallenge ? t("dashboard.rechallenge") : t("dashboard.incompleteScenario")}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-auto border-amber-300 text-amber-700 hover:bg-amber-50 text-xs"
                onClick={() => onRecommendedScenario?.(recommendedScenario.id)}
              >
                {t("dashboard.challenge")}
              </Button>
            </>
          ) : (
            <p className="text-slate-400 text-sm mt-1">{t("dashboard.noRecommendation")}</p>
          )}
        </div>
      </div>

      {/* 학습 진행률 통계 칩 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4 shadow-sm">
        <div className="flex flex-wrap gap-4 items-center">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 text-sm">{t("dashboard.completed")}</span>
            <span className="font-bold text-slate-800 text-sm">
              {summary.totalCompleted} / {summary.totalScenarios}
            </span>
            <div className="w-20 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-500 rounded-full transition-all"
                style={{ width: `${completionRate}%` }}
              />
            </div>
            <span className="text-xs text-slate-400">{completionRate}%</span>
          </div>
          <div className="w-px h-5 bg-slate-200 hidden md:block" />
          <div className="flex items-center gap-2">
            <span className="text-slate-500 text-sm">{t("dashboard.averageScore")}</span>
            <span className="font-bold text-slate-800 text-sm">
              {summary.averageScore !== null ? t("dashboard.scoreValue", { score: summary.averageScore }) : "—"}
            </span>
          </div>
          <div className="w-px h-5 bg-slate-200 hidden md:block" />
          <div className="flex items-center gap-2">
            <span className="text-slate-500 text-sm">{t("dashboard.totalPractice")}</span>
            <span className="font-bold text-slate-800 text-sm">
              {t("dashboard.practiceCount", { count: summary.totalPracticeCount })}
            </span>
          </div>
        </div>
      </div>

      {/* 스킬별 성장 바 그래프 */}
      {summary.categoryScores.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-700 mb-3">{t("dashboard.categoryAverageScore")}</h3>
          <div className="space-y-2.5">
            {summary.categoryScores.map((cat) => (
              <div key={cat.categoryId} className="flex items-center gap-3">
                <span className="text-xs text-slate-600 w-28 shrink-0 truncate" title={cat.categoryName}>
                  {cat.categoryName}
                </span>
                <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-400 rounded-full transition-all"
                    style={{ width: `${cat.averageScore}%` }}
                  />
                </div>
                <span className="text-xs font-semibold text-slate-600 w-10 text-right shrink-0">
                  {t("dashboard.scoreValue", { score: cat.averageScore })}
                </span>
                <span className="text-xs text-slate-400 w-10 shrink-0">
                  {t("dashboard.practiceCount", { count: cat.count })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
