import { useState } from "react";
import { isPersonaXScenarioId } from "@shared/personaX";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { CardInfo } from "./AdminCardInfo";
import { authFetch } from "@/lib/authFetch";
import type { EmotionData, ScenarioEmotionData, DifficultyEmotionData, PersonaEmotionData } from "./adminTypes";
import { useTranslation } from "react-i18next";

const EMOTION_COLORS = ['#ef4444', '#f97316', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#06b6d4', '#6366f1', '#84cc16', '#14b8a6'];

const INSIGHT_THRESHOLD = 15;

type PersonaType = 'mbti' | 'user' | 'all';

function computeInsightBadges(
  personaEmotions: Array<{ emotion: string; percentage: number }>,
  globalAverages: Record<string, number>
): Array<{ emotion: string; diff: number }> {
  return personaEmotions
    .filter(e => {
      const avg = globalAverages[e.emotion] ?? 0;
      return e.percentage - avg >= INSIGHT_THRESHOLD;
    })
    .map(e => ({ emotion: e.emotion, diff: e.percentage - (globalAverages[e.emotion] ?? 0) }))
    .sort((a, b) => b.diff - a.diff);
}

interface EmotionsTabProps {
  selectedCategoryId?: string;
}

type TimeWindow = 'all' | '30d';

export function EmotionsTab({ selectedCategoryId = 'all' }: EmotionsTabProps) {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const [expandedPersonaId, setExpandedPersonaId] = useState<string | null>(null);
  const [personaType, setPersonaType] = useState<PersonaType>('mbti');
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('all');

  const categoryParam = selectedCategoryId !== 'all' ? `categoryId=${selectedCategoryId}` : '';
  const personaTypeParam = `personaType=${personaType}`;

  const buildUrl = (base: string) => {
    const parts = [categoryParam, personaTypeParam].filter(Boolean);
    return `${base}${parts.length ? `?${parts.join('&')}` : ''}`;
  };

  const { data: emotions } = useQuery<EmotionData>({
    queryKey: ["/api/admin/analytics/emotions", selectedCategoryId, personaType],
    queryFn: () => authFetch(buildUrl('/api/admin/analytics/emotions')),
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 30,
  });

  const { data: scenarioEmotions } = useQuery<ScenarioEmotionData>({
    queryKey: ["/api/admin/analytics/emotions/by-scenario", selectedCategoryId, personaType],
    queryFn: () => authFetch(buildUrl('/api/admin/analytics/emotions/by-scenario')),
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 30,
  });

  const { data: difficultyEmotions } = useQuery<DifficultyEmotionData>({
    queryKey: ["/api/admin/analytics/emotions/by-difficulty", selectedCategoryId, personaType],
    queryFn: () => authFetch(buildUrl('/api/admin/analytics/emotions/by-difficulty')),
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 30,
  });

  const buildPersonaUrl = () => {
    const params = new URLSearchParams();
    if (selectedCategoryId && selectedCategoryId !== 'all') params.set('categoryId', selectedCategoryId);
    params.set('personaType', personaType);
    if (timeWindow === '30d') params.set('since', '30d');
    const qs = params.toString();
    return `/api/admin/analytics/emotions/by-persona${qs ? `?${qs}` : ''}`;
  };

  const { data: personaEmotions, isFetching: personaEmotionsFetching } = useQuery<PersonaEmotionData>({
    queryKey: ["/api/admin/analytics/emotions/by-persona", selectedCategoryId, personaType, timeWindow],
    queryFn: () => authFetch(buildPersonaUrl()),
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 30,
  });

  const activePersonaEmotions = personaEmotions;

  const globalAverages: Record<string, number> = {};
  if (timeWindow === '30d' && personaEmotions?.personaStats?.length) {
    const aggregated: Record<string, number> = {};
    let total = 0;
    for (const persona of personaEmotions.personaStats) {
      for (const e of persona.emotions) {
        aggregated[e.emotion] = (aggregated[e.emotion] ?? 0) + e.count;
        total += e.count;
      }
    }
    if (total > 0) {
      for (const [emotion, count] of Object.entries(aggregated)) {
        globalAverages[emotion] = Math.round((count / total) * 100);
      }
    }
  } else if (emotions?.emotions) {
    const total = emotions.totalEmotions || 1;
    emotions.emotions.forEach(e => {
      globalAverages[e.emotion] = Math.round((e.count / total) * 100);
    });
  }

  const personaTypeLabels: Record<PersonaType, string> = {
    mbti: t("adminConsole.emotions.mbtiPersona"),
    user: t("adminConsole.emotions.userCreated"),
    all: t("adminConsole.emotions.all"),
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
          {(['mbti', 'user', 'all'] as PersonaType[]).map((type) => (
            <button
              key={type}
              onClick={() => { setPersonaType(type); setExpandedPersonaId(null); }}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                personaType === type
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {personaTypeLabels[type]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="card-enhanced" data-testid="card-total-emotions">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.emotions.total")} description={t("adminConsole.emotions.totalTooltip")} /></CardTitle>
            <i className="fas fa-heart text-pink-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-pink-600">{t("adminConsole.overview.times", { value: emotions?.totalEmotions || 0 })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.emotions.recorded")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-unique-emotions">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.emotions.types")} description={t("adminConsole.emotions.typesTooltip")} /></CardTitle>
            <i className="fas fa-theater-masks text-purple-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-600">{t("adminConsole.emotions.typeCount", { value: emotions?.uniqueEmotions || 0 })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.emotions.variety")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-top-emotion">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.emotions.top")} description={t("adminConsole.emotions.topTooltip")} /></CardTitle>
            <i className="fas fa-star text-yellow-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">
              {emotions?.emotions?.[0] ? `${emotions.emotions[0].emoji} ${emotions.emotions[0].emotion}` : '-'}
            </div>
            <p className="text-xs text-slate-600">
              {emotions?.emotions?.[0] ? t("adminConsole.emotions.countPercent", { count: emotions.emotions[0].count, percentage: emotions.emotions[0].percentage }) : t("adminConsole.overview.noData")}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card data-testid="card-emotion-distribution">
        <CardHeader>
          <CardTitle><CardInfo title={t("adminConsole.emotions.distribution")} description={t("adminConsole.emotions.distributionTooltip")} /></CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie
                data={emotions?.emotions?.map((e, i) => ({
                  name: `${e.emoji} ${e.emotion}`,
                  value: e.count,
                  fill: EMOTION_COLORS[i % EMOTION_COLORS.length]
                })) || []}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                outerRadius={100}
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
              >
                {emotions?.emotions?.map((_, i) => (
                  <Cell key={`cell-${i}`} fill={EMOTION_COLORS[i % EMOTION_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(value: number) => [t("adminConsole.overview.times", { value }), t("adminConsole.emotions.frequency")]} />
            </PieChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <div className="border-t pt-6">
        <h3 className="text-lg font-semibold text-slate-800 mb-4 flex items-center gap-2">
          <i className="fas fa-signal text-orange-500"></i>
          {t("adminConsole.emotions.byDifficulty")}
        </h3>

        {!difficultyEmotions?.difficultyStats?.length ? (
          <div className="text-center py-8 text-slate-500">{t("adminConsole.emotions.noDifficulty")}</div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              {difficultyEmotions.difficultyStats.map((diff) => {
                const difficultyColors: Record<number, string> = {
                  1: 'bg-green-100 border-green-300',
                  2: 'bg-blue-100 border-blue-300',
                  3: 'bg-orange-100 border-orange-300',
                  4: 'bg-red-100 border-red-300'
                };
                return (
                  <div key={diff.difficulty} className={`border-2 rounded-lg p-4 ${difficultyColors[diff.difficulty] || 'bg-slate-100 border-slate-300'}`}>
                    <div className="flex justify-between items-center mb-3">
                      <div>
                        <span className="font-bold text-lg">{diff.difficultyName}</span>
                        <span className="ml-2 text-sm text-slate-500">Lv.{diff.difficulty}</span>
                      </div>
                      {diff.topEmotion && (
                        <span className="text-2xl" title={t("adminConsole.emotions.main", { emotion: diff.topEmotion.emotion })}>
                          {diff.topEmotion.emoji}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600 mb-3">{t("adminConsole.emotions.totalExpressions", { totalCount: diff.totalCount })}</p>
                    <div className="flex flex-wrap gap-2">
                      {diff.emotions.slice(0, 4).map((e) => (
                        <span
                          key={e.emotion}
                          className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-white/80 text-slate-700"
                        >
                          {e.emoji} {e.percentage}%
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <Card data-testid="card-difficulty-emotion-chart">
              <CardHeader>
                <CardTitle><CardInfo title={t("adminConsole.emotions.difficultyCompare")} description={t("adminConsole.emotions.difficultyCompareTooltip")} /></CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={difficultyEmotions.difficultyStats.map(d => ({
                    name: d.difficultyName,
                    count: d.totalCount,
                    topEmotion: d.topEmotion?.emoji || ''
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" />
                    <YAxis />
                    <Tooltip
                      formatter={(value: number) => [t("adminConsole.overview.times", { value }), t("adminConsole.emotions.expressionCount")]}
                      labelFormatter={(label) => {
                        const diff = difficultyEmotions.difficultyStats.find(d => d.difficultyName === label);
                        return diff?.topEmotion ? t("adminConsole.emotions.mainLabel", { label, emoji: diff.topEmotion.emoji, emotion: diff.topEmotion.emotion }) : label;
                      }}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {difficultyEmotions.difficultyStats.map((d, idx) => {
                        const colors = ['#22c55e', '#3b82f6', '#f97316', '#ef4444'];
                        return <Cell key={`cell-${idx}`} fill={colors[d.difficulty - 1] || '#8b5cf6'} />;
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      <div className="border-t pt-6">
        <h3 className="text-lg font-semibold text-slate-800 mb-4 flex items-center gap-2">
          <i className="fas fa-folder-open text-purple-500"></i>
          {t("adminConsole.emotions.byScenario")}
        </h3>

        {!scenarioEmotions?.scenarios?.length ? (
          <div className="text-center py-8 text-slate-500">{t("adminConsole.emotions.noScenario")}</div>
        ) : (
          <>
            <div className="space-y-4 mb-6">
              {scenarioEmotions.scenarios.slice(0, 6).map((scenario) => (
                <div key={scenario.scenarioId} className="border rounded-lg p-4">
                  <div className="flex justify-between items-start mb-3">
                    <div>
                      <h4 className="font-medium text-slate-900">{scenario.scenarioName}</h4>
                      <p className="text-sm text-slate-500">{t("adminConsole.emotions.totalExpressions", { totalCount: scenario.totalCount })}</p>
                    </div>
                    {scenario.topEmotion && (
                      <div className="text-right">
                        <span className="text-2xl">{scenario.topEmotion.emoji}</span>
                        <p className="text-xs text-slate-500">{t("adminConsole.emotions.main", { emotion: scenario.topEmotion.emotion })}</p>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {scenario.emotions.slice(0, 5).map((e) => (
                      <span
                        key={e.emotion}
                        className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-800"
                      >
                        {e.emoji} {e.emotion} ({e.percentage}%)
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <Card data-testid="card-scenario-emotion-chart">
              <CardHeader>
                <CardTitle><CardInfo title={t("adminConsole.emotions.scenarioCompare")} description={t("adminConsole.emotions.scenarioCompareTooltip")} /></CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={scenarioEmotions.scenarios.slice(0, 8).map(s => ({
                    name: s.scenarioName.length > 15 ? s.scenarioName.slice(0, 15) + '...' : s.scenarioName,
                    count: s.totalCount,
                    topEmotion: s.topEmotion?.emoji || ''
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" angle={-15} textAnchor="end" height={80} />
                    <YAxis />
                    <Tooltip formatter={(value: number) => [t("adminConsole.overview.times", { value }), t("adminConsole.emotions.expressionCount")]} />
                    <Bar dataKey="count" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      <div className="border-t pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
            <i className="fas fa-user-circle text-indigo-500"></i>
            {t("adminConsole.emotions.byPersona")}
          </h3>
          <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
            <button
              className={`px-3 py-1 text-xs rounded-md transition-colors ${timeWindow === 'all' ? 'bg-white text-slate-800 shadow-sm font-medium' : 'text-slate-500 hover:text-slate-700'}`}
              onClick={() => setTimeWindow('all')}
            >
              {t("adminConsole.emotions.allTime")}
            </button>
            <button
              className={`px-3 py-1 text-xs rounded-md transition-colors ${timeWindow === '30d' ? 'bg-white text-slate-800 shadow-sm font-medium' : 'text-slate-500 hover:text-slate-700'}`}
              onClick={() => setTimeWindow('30d')}
            >
              {t("adminConsole.emotions.last30")}
            </button>
          </div>
        </div>

        {personaEmotionsFetching && !activePersonaEmotions ? (
          <div className="text-center py-8 text-slate-400 text-sm">{t("adminConsole.emotions.loading")}</div>
        ) : !activePersonaEmotions?.personaStats?.length ? (
          <div className="text-center py-8 text-slate-500">
            {personaType === 'user'
              ? t("adminConsole.emotions.noPersonaX")
              : timeWindow === '30d' ? t("adminConsole.emotions.noRecentPersona")
              : t("adminConsole.emotions.noPersona")}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {activePersonaEmotions.personaStats.map((persona) => {
              const insights = computeInsightBadges(persona.emotions, globalAverages);
              const isExpanded = expandedPersonaId === persona.personaId;
              const top5 = persona.emotions.slice(0, 5);
              const isUserPersona = isPersonaXScenarioId(persona.personaId);

              return (
                <div
                  key={persona.personaId}
                  className="border rounded-lg p-4 bg-white shadow-sm hover:shadow-md transition-shadow cursor-pointer"
                  onClick={() => setExpandedPersonaId(isExpanded ? null : persona.personaId)}
                >
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h4 className="font-semibold text-slate-900 text-base">{persona.personaName}</h4>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        {persona.mbtiType && (
                          <span className="text-xs text-indigo-600 font-medium bg-indigo-50 px-1.5 py-0.5 rounded inline-block">
                            {persona.mbtiType}
                          </span>
                        )}
                        {isUserPersona && (
                          <span className="text-xs text-emerald-600 font-medium bg-emerald-50 px-1.5 py-0.5 rounded inline-block">
                            PersonaX
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-slate-500">{t("adminConsole.emotions.totalTimes", { totalCount: persona.totalCount })}</p>
                      {persona.topEmotion && (
                        <span className="text-xl" title={persona.topEmotion.emotion}>{persona.topEmotion.emoji}</span>
                      )}
                    </div>
                  </div>

                  {insights.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-3">
                      {insights.map(ins => (
                        <Badge key={ins.emotion} variant="destructive" className="text-xs px-2 py-0.5">
                          {t("adminConsole.emotions.frequentWarning", { emotion: ins.emotion })}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {persona.topEmotion && (
                    <p className="text-sm text-slate-600 mb-3">
                      {t("adminConsole.emotions.topLabel")}{" "} <span className="font-medium">{persona.topEmotion.emoji} {persona.topEmotion.emotion}</span>
                      <span className="text-slate-400 ml-1">({persona.topEmotion.percentage}%)</span>
                    </p>
                  )}

                  <div className="space-y-1.5 mb-3">
                    {top5.map((e, i) => (
                      <div key={e.emotion} className="flex items-center gap-2 text-xs">
                        <span className="w-14 text-right text-slate-500 shrink-0">{e.emoji} {e.emotion}</span>
                        <div className="flex-1 bg-slate-100 rounded-full h-2 overflow-hidden">
                          <div
                            className="h-2 rounded-full"
                            style={{ width: `${e.percentage}%`, backgroundColor: EMOTION_COLORS[i % EMOTION_COLORS.length] }}
                          />
                        </div>
                        <span className="w-8 text-slate-500 shrink-0">{e.percentage}%</span>
                      </div>
                    ))}
                  </div>

                  {isExpanded && (
                    <div className="mt-3 border-t pt-3" onClick={e => e.stopPropagation()}>
                      <ResponsiveContainer width="100%" height={200}>
                        <PieChart>
                          <Pie
                            data={persona.emotions.map((e, i) => ({
                              name: `${e.emoji} ${e.emotion}`,
                              value: e.count,
                              fill: EMOTION_COLORS[i % EMOTION_COLORS.length]
                            }))}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            outerRadius={70}
                            label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                            labelLine={false}
                          >
                            {persona.emotions.map((_, i) => (
                              <Cell key={`cell-${i}`} fill={EMOTION_COLORS[i % EMOTION_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(value: number) => [t("adminConsole.overview.times", { value }), t("adminConsole.emotions.frequency")]} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}

                  <div className="mt-3 flex justify-between items-center" onClick={e => e.stopPropagation()}>
                    <span className="text-xs text-slate-400">
                      {isExpanded ? t("adminConsole.emotions.collapse") : t("adminConsole.emotions.expand")}
                    </span>
                    {!isUserPersona && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-xs h-7"
                        onClick={() => navigate(`/persona/${persona.personaId}`)}
                      >
                        <i className="fas fa-external-link-alt mr-1"></i>
                        {t("adminConsole.emotions.goToSettings")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
