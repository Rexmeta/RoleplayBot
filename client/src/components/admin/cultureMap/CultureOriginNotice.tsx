import { useTranslation } from "react-i18next";
import type { CultureProfileInput } from "@shared/cultureMap";
import { useLocalizedCulture } from "./useLocalizedCulture";

export function CultureOriginNotice({
  origin,
  assessment: storedAssessment,
  sources: storedSources = [],
}: {
  origin?: CultureProfileInput["origin"];
  assessment?: CultureProfileInput["assessment"];
  sources?: CultureProfileInput["sources"];
}) {
  const { t } = useTranslation();
  const localize = useLocalizedCulture();
  const { assessment, sources = [] } = localize({ assessment: storedAssessment, sources: storedSources, origin });
  if (!origin && !assessment) return null;
  const original = origin?.originalProfile;
  return <>
    {origin && original && <aside className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-medium">{t("admin.contentManagement.cultureManager.origin.editorialNotice")}</p>
      <p className="mt-1">{t("admin.contentManagement.cultureManager.origin.notOfficial", { confidence: t(`admin.contentManagement.cultureManager.origin.confidence.${original.confidence}`) })}</p>
      <p className="mt-1 text-xs">{t("admin.contentManagement.cultureManager.origin.countryMeta", { code: original.countryCode, profileVersion: original.profileVersion, schemaVersion: original.schemaVersion, createdOn: origin.createdOn })}</p>
      <details className="mt-2">
        <summary className="cursor-pointer font-medium">{t("admin.contentManagement.cultureManager.origin.showOriginal")}</summary>
        <p className="mt-2">{t("admin.contentManagement.cultureManager.origin.axisTransform", { original: original.dimensions.persuading, adapted: 100 - original.dimensions.persuading })}</p>
        <p className="mt-2 break-words">{t("admin.contentManagement.cultureManager.origin.method")}: {origin.method}</p>
        <p className="mt-1 break-words">{t("admin.contentManagement.cultureManager.origin.notice")}: {origin.importantNotice}</p>
        <p className="mt-1">{t("admin.contentManagement.cultureManager.origin.referenceCaveat")}</p>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-white/70 p-2 text-xs">{JSON.stringify(original, null, 2)}</pre>
      </details>
    </aside>}
    {assessment?.kind === "organization_editorial_estimate" && <aside className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-medium">{assessment.notice}</p>
      <p className="mt-1">{t("admin.contentManagement.cultureManager.origin.companyEstimated", { confidence: t(`admin.contentManagement.cultureManager.origin.confidence.${assessment.confidence}`) })}</p>
      <p className="mt-1 text-xs">{t("admin.contentManagement.cultureManager.origin.reviewDate", { date: assessment.sourceReviewedAt ?? "—", revision: assessment.revision ?? "—" })}</p>
      {sources.length > 0 && <ul aria-label={t("admin.contentManagement.cultureManager.origin.companySources")} className="mt-2 list-inside list-disc space-y-1 text-sm">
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
      {sources.length === 0 && <p className="mt-1 text-xs">{t("admin.contentManagement.cultureManager.origin.noSources")}</p>}
    </aside>}
  </>;
}
