import { useTranslation } from "react-i18next";
import type { CultureProfileInput } from "@shared/cultureMap";

export function CultureOriginNotice({
  origin,
  assessment,
  sources = [],
}: {
  origin?: CultureProfileInput["origin"];
  assessment?: CultureProfileInput["assessment"];
  sources?: CultureProfileInput["sources"];
}) {
  const { t } = useTranslation();
  if (!origin && !assessment) return null;
  const original = origin?.originalProfile;
  const confidenceLabel = (value: "low" | "medium" | "high") => t(`cultureMap.confidence.${value}`);
  return <>
    {origin && original && <aside className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-medium">{t("cultureMap.editorialNotice")}</p>
      <p className="mt-1">{t("cultureMap.origin.officialNotice", { confidence: confidenceLabel(original.confidence) })}</p>
      <p className="mt-1 text-xs">{t("cultureMap.origin.countryCode")} {original.countryCode} · {t("cultureMap.origin.datasetVersion", { version: original.profileVersion })} · {t("cultureMap.origin.schema")} {original.schemaVersion} · {origin.createdOn}</p>
      <details className="mt-2">
        <summary className="cursor-pointer font-medium">{t("cultureMap.origin.viewSource")}</summary>
        <p className="mt-2">{t("cultureMap.origin.axisTransform", { original: original.dimensions.persuading, adapted: 100 - original.dimensions.persuading })}</p>
        <p className="mt-2 break-words">{t("cultureMap.origin.method", { method: origin.method })}</p>
        <p className="mt-1 break-words">{t("cultureMap.origin.importantNotice", { notice: origin.importantNotice })}</p>
        <p className="mt-1">{t("cultureMap.origin.referenceNotice")}</p>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-white/70 p-2 text-xs">{JSON.stringify(original, null, 2)}</pre>
      </details>
    </aside>}
    {assessment?.kind === "organization_editorial_estimate" && <aside className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-medium">{assessment.notice}</p>
      <p className="mt-1">{t("cultureMap.origin.companyEstimate", { confidence: confidenceLabel(assessment.confidence) })}</p>
      <p className="mt-1 text-xs">{t("cultureMap.origin.reviewedAt", { date: assessment.sourceReviewedAt ?? t("cultureMap.card.unregistered") })} · {t("cultureMap.origin.revision", { revision: assessment.revision ?? t("cultureMap.card.unregistered") })}</p>
      {sources.length > 0 && <ul aria-label={t("cultureMap.origin.companySources")} className="mt-2 list-inside list-disc space-y-1 text-sm">
        {sources.map((source) => (
          <li key={`${source.url}:${source.title}`} className="break-words">
            <a
              href={source.url}
              target="_blank"
              rel="noreferrer"
              title={`${source.title}${source.locator ? ` · ${source.locator}` : ""}${source.note ? ` — ${source.note}` : ""}`}
              className="text-teal-800 underline underline-offset-2 hover:text-teal-950"
            >
              {source.title}
            </a>
          </li>
        ))}
      </ul>}
      {sources.length === 0 && <p className="mt-1 text-xs">{t("cultureMap.origin.noSources")}</p>}
    </aside>}
  </>;
}
