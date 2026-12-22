import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CardInfo } from "./AdminCardInfo";
import type { AnalyticsOverview } from "./adminTypes";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

interface ContentTabProps {
  scenarios: any[];
  personas: any[];
  overview: AnalyticsOverview | undefined;
}

export function ContentTab({ scenarios, personas, overview }: ContentTabProps) {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="card-enhanced" data-testid="card-total-scenarios">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.content.totalScenarios")} description={t("adminConsole.content.totalScenariosTooltip")} /></CardTitle>
            <i className="fas fa-folder text-blue-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">{t("adminConsole.content.countUnit", { count: scenarios.length })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.content.registeredScenarios")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-total-personas">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.content.totalPersonas")} description={t("adminConsole.content.totalPersonasTooltip")} /></CardTitle>
            <i className="fas fa-user-circle text-purple-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-600">{t("adminConsole.content.countUnit", { count: personas.length })}</div>
            <p className="text-xs text-slate-600">{t("adminConsole.content.registeredPersonas")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-avg-personas-per-scenario">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.content.perScenario")} description={t("adminConsole.content.perScenarioTooltip")} /></CardTitle>
            <i className="fas fa-users-cog text-green-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              {t("adminConsole.overview.people", { value: scenarios.length > 0
                ? (scenarios.reduce((sum: number, s: any) => sum + (s.personas?.length || 0), 0) / scenarios.length).toFixed(1)
                : 0 })}
            </div>
            <p className="text-xs text-slate-600">{t("adminConsole.content.perScenarioLabel")}</p>
          </CardContent>
        </Card>

        <Card className="card-enhanced" data-testid="card-recent-update">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium"><CardInfo title={t("adminConsole.content.lastUpdate")} description={t("adminConsole.content.lastUpdateTooltip")} /></CardTitle>
            <i className="fas fa-clock text-teal-600"></i>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-teal-600">
              {overview?.lastContentUpdate
                ? new Date(overview.lastContentUpdate).toLocaleDateString(i18n.language, { year: '2-digit', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                : t("adminConsole.content.noUpdate")}
            </div>
            <p className="text-xs text-slate-600">{t("adminConsole.content.lastModified")}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card data-testid="card-scenario-list">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-list text-blue-600"></i>
              <CardInfo title={t("adminConsole.content.scenarioList")} description={t("adminConsole.content.scenarioListTooltip")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-100 sticky top-0">
                  <tr>
                    <th className="p-2 text-left">{t("adminConsole.content.scenarioName")}</th>
                    <th className="p-2 text-center">{t("adminConsole.history.persona")}</th>
                    <th className="p-2 text-center">{t("adminConsole.history.averageScore")}</th>
                    <th className="p-2 text-center">{t("adminConsole.mbti.useCount")}</th>
                  </tr>
                </thead>
                <tbody>
                  {scenarios.map((scenario: any, index: number) => {
                    const usageCount = overview?.scenarioStats?.[scenario.id]?.count || 0;
                    const avgScore = overview?.scenarioAverages?.find((s: any) => s.id === scenario.id)?.averageScore || 0;
                    return (
                      <tr key={scenario.id} className="border-b hover:bg-slate-50" data-testid={`content-scenario-row-${index}`}>
                        <td className="p-2 font-medium truncate max-w-[180px]" title={scenario.title}>
                          {scenario.title}
                        </td>
                        <td className="p-2 text-center">{t("adminConsole.overview.people", { value: scenario.personas?.length || 0 })}</td>
                        <td className="p-2 text-center font-semibold text-corporate-600">{t("adminConsole.history.points", { value: avgScore > 0 ? avgScore.toFixed(1) : '-' })}</td>
                        <td className="p-2 text-center font-semibold text-slate-600">{t("adminConsole.content.usageTimes", { usageCount })}</td>
                      </tr>
                    );
                  })}
                  {scenarios.length === 0 && (
                    <tr><td colSpan={4} className="p-4 text-center text-slate-500">{t("adminConsole.content.noScenarios")}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card data-testid="card-persona-list">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <i className="fas fa-users text-purple-600"></i>
              <CardInfo title={t("adminConsole.content.personaList")} description={t("adminConsole.content.personaListTooltip")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-100 sticky top-0">
                  <tr>
                    <th className="p-2 text-left">MBTI</th>
                    <th className="p-2 text-left">{t("adminConsole.language.name")}</th>
                    <th className="p-2 text-center">{t("adminConsole.history.averageScore")}</th>
                    <th className="p-2 text-center">{t("adminConsole.mbti.useCount")}</th>
                  </tr>
                </thead>
                <tbody>
                  {personas.map((persona: any, index: number) => {
                    const mbtiKey = persona.mbti ? persona.mbti.toLowerCase() : '';
                    const usageCount = mbtiKey ? (overview?.mbtiUsage?.[mbtiKey] || 0) : 0;
                    const avgScore = overview?.mbtiAverages?.find((m: any) => m.mbti.toLowerCase() === mbtiKey)?.averageScore || 0;
                    return (
                      <tr key={persona.id || index} className="border-b hover:bg-slate-50" data-testid={`content-persona-row-${index}`}>
                        <td className="p-2">
                          <span className="px-2 py-1 bg-purple-100 text-purple-800 rounded text-xs font-bold">
                            {persona.mbti?.toUpperCase() || 'N/A'}
                          </span>
                        </td>
                        <td className="p-2 font-medium">{persona.name || persona.mbti?.toUpperCase()}</td>
                        <td className="p-2 text-center font-semibold text-corporate-600">{t("adminConsole.history.points", { value: avgScore > 0 ? avgScore.toFixed(1) : '-' })}</td>
                        <td className="p-2 text-center font-semibold text-slate-600">{t("adminConsole.content.usageTimes", { usageCount })}</td>
                      </tr>
                    );
                  })}
                  {personas.length === 0 && (
                    <tr><td colSpan={4} className="p-4 text-center text-slate-500">{t("adminConsole.content.noPersonas")}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
