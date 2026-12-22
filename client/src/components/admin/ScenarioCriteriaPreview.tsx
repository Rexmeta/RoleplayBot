import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { ScoringRubric } from "@shared/schema/types";

interface CriteriaDetails {
  id: string;
  name: string;
  description?: string | null;
  status?: string;
  dimensions: {
    id: string;
    key: string;
    name: string;
    description?: string | null;
    weight: number;
    minScore: number;
    maxScore: number;
    displayOrder?: number;
    isActive: boolean;
    scoringRubric?: ScoringRubric[] | null;
  }[];
}

/** Read-only authoring preview; never changes the selected rubric or its weights. */
export function ScenarioCriteriaPreview({ criteriaSetId }: { criteriaSetId?: string }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const query = useQuery<CriteriaDetails>({
    queryKey: ["/api/admin/evaluation-criteria", criteriaSetId, lang],
    enabled: !!criteriaSetId,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/admin/evaluation-criteria/${encodeURIComponent(criteriaSetId!)}?lang=${encodeURIComponent(lang)}`);
      return response.json();
    },
  });

  if (!criteriaSetId) return (
    <p className="mt-3 text-xs text-slate-500">{t("admin.contentManagement.scenario.criteriaPreview.defaultExplanation")}</p>
  );
  if (query.isLoading) return <p role="status" className="mt-3 text-sm text-slate-500">{t("admin.contentManagement.scenario.criteriaPreview.loading")}</p>;
  if (query.isError) return (
    <div role="alert" className="mt-3 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
      {t("admin.contentManagement.scenario.criteriaPreview.loadFailed")}
      <Button type="button" variant="outline" size="sm" className="ml-2" onClick={() => query.refetch()}>{t("admin.contentManagement.overrideUi.retry")}</Button>
    </div>
  );
  if (!query.data) return null;
  const criteria = query.data;
  const dimensions = [...(criteria.dimensions ?? [])].sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  return (
    <section aria-label={t("admin.contentManagement.scenario.criteriaPreview.selectedCriteria")} className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold text-slate-800">{criteria.name}</h4>
        <Badge variant="outline">{t("admin.contentManagement.scenario.criteriaPreview.dimensionCount", { count: dimensions.length })}</Badge>
      </div>
      {criteria.description && <p className="whitespace-pre-wrap text-sm text-slate-600">{criteria.description}</p>}
      {criteria.status && criteria.status !== "approved" && (
        <p className="text-xs text-amber-700">{t("admin.contentManagement.scenario.criteriaPreview.notApproved")}</p>
      )}
      {!dimensions.length && <p className="text-sm text-slate-500">{t("admin.contentManagement.scenario.criteriaPreview.noDimensions")}</p>}
      {dimensions.map(dimension => (
        <article key={dimension.id || dimension.key} className="space-y-2 rounded-md border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-slate-800">{dimension.name}</span>
            <Badge variant="outline">{t("admin.contentManagement.scenario.criteriaPreview.weight", { weight: dimension.weight })}</Badge>
            <span className="text-xs text-slate-500">{t("admin.contentManagement.scenario.criteriaPreview.scoreRange", { min: dimension.minScore, max: dimension.maxScore })}</span>
            {dimension.isActive === false && <Badge variant="secondary">{t("admin.contentManagement.scenario.criteriaPreview.inactive")}</Badge>}
          </div>
          {dimension.description && <p className="whitespace-pre-wrap text-sm text-slate-600">{dimension.description}</p>}
          {!!dimension.scoringRubric?.length && (
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-700">{t("admin.contentManagement.scenario.criteriaPreview.showBands")}</summary>
              <ul className="mt-2 space-y-3 border-t pt-2">
                {dimension.scoringRubric.map((band, index) => (
                  <li key={`${band.score}-${index}`} className="space-y-1">
                    <p className="font-medium">{t("admin.contentManagement.scenario.criteriaPreview.bandLabel", { score: band.score, label: band.label })}</p>
                    <p className="whitespace-pre-wrap text-slate-600">{band.description}</p>
                    {band.behaviorAnchor && <p className="whitespace-pre-wrap text-slate-600">{t("admin.contentManagement.scenario.criteriaPreview.behaviorExample")} {band.behaviorAnchor}</p>}
                    {!!band.positiveIndicators?.length && <p className="whitespace-pre-wrap text-slate-600">{t("admin.contentManagement.scenario.criteriaPreview.positiveIndicators")} {band.positiveIndicators.join(" · ")}</p>}
                    {!!band.negativeIndicators?.length && <p className="whitespace-pre-wrap text-slate-600">{t("admin.contentManagement.scenario.criteriaPreview.negativeIndicators")} {band.negativeIndicators.join(" · ")}</p>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </article>
      ))}
    </section>
  );
}
