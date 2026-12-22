import { useTranslation } from "react-i18next";
import { CULTURE_DIMENSIONS, isSystemCultureProfile } from "@shared/cultureMap";
import type { CultureProfile } from "@shared/cultureMap";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Copy, Ellipsis, History, Trash2 } from "lucide-react";
import { useLocalizedCulture } from "./useLocalizedCulture";
import { getCultureProfileTypeKey } from "./CultureProfileTypeBadge";

type CultureProfileCardProps = {
  profile: CultureProfile;
  selected: boolean;
  comparisonIndex: number;
  comparisonLimitReached: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  isEditing: boolean;
  duplicatePending: boolean;
  onToggleComparison: () => void;
  onInspect: () => void;
  onDuplicate: () => void;
  onHistory: () => void;
  onDelete: () => void;
};

export function CultureProfileCard({
  profile: storedProfile,
  selected,
  comparisonIndex,
  comparisonLimitReached,
  isOwner,
  isAdmin,
  isEditing,
  duplicatePending,
  onToggleComparison,
  onInspect,
  onDuplicate,
  onHistory,
  onDelete,
}: CultureProfileCardProps) {
  const { t } = useTranslation();
  const localize = useLocalizedCulture();
  const profile = localize(storedProfile);
  const canDelete = !isSystemCultureProfile(profile) && (isAdmin || isOwner);
  const deleteLabel = t(canDelete ? "admin.contentManagement.cultureManager.card.delete" : "admin.contentManagement.cultureManager.card.cannotDelete");

  return (
    <li className={`min-w-0 rounded-lg border p-3 transition-colors ${isEditing ? "border-teal-500 bg-teal-50/60" : "border-slate-200 bg-white hover:border-slate-300"}`}>
      <div className="mb-2 flex min-w-0 items-center gap-2 border-b border-slate-100 pb-2">
        <button
          type="button"
          onClick={onInspect}
          className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-slate-900 underline-offset-4 hover:text-teal-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
          aria-label={t("admin.contentManagement.cultureManager.card.preview", { name: profile.name })}
        >
          {profile.name}
        </button>
        <span className="shrink-0 font-mono text-[11px] text-slate-500">v{profile.version}</span>
        <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 text-xs font-medium text-slate-700 hover:bg-teal-50">
          <span>{t("admin.contentManagement.cultureManager.card.compare")}</span>
          <input
            type="checkbox"
            checked={selected}
            disabled={!selected && comparisonLimitReached}
            onChange={onToggleComparison}
            aria-label={t(selected ? "admin.contentManagement.cultureManager.card.removeFromCompare" : "admin.contentManagement.cultureManager.card.addToCompare", { country: profile.country, name: profile.name })}
            className="h-4 w-4 accent-teal-700"
          />
        </label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t("admin.contentManagement.cultureManager.card.menu", { name: profile.name })}>
              <Ellipsis className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onSelect={onDuplicate} disabled={duplicatePending}>
              <Copy aria-hidden="true" />
              {t("admin.contentManagement.cultureManager.card.duplicate")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onHistory}>
              <History aria-hidden="true" />
              {t("admin.contentManagement.cultureManager.card.history")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDelete} disabled={!canDelete} className="text-red-700 focus:text-red-800">
              <Trash2 aria-hidden="true" />
              {deleteLabel}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <button type="button" onClick={onInspect} className="mb-3 block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2">
        <span className={`mb-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
          profile.assessment?.kind === "organization_editorial_estimate"
            ? "bg-amber-100 text-amber-900"
            : profile.origin
              ? "bg-teal-100 text-teal-900"
              : "bg-slate-100 text-slate-700"
        }`}>
          {profile.assessment?.kind === "organization_editorial_estimate"
            ? t("admin.contentManagement.cultureManager.picker.company")
            : profile.origin
              ? t("admin.contentManagement.cultureManager.picker.country")
              : t("admin.contentManagement.cultureManager.picker.custom")}
        </span>
        <span className="block truncate text-xs text-slate-600">{profile.country}{profile.region ? ` · ${profile.region}` : ""}</span>
        <span className="mt-1 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{t(`admin.contentManagement.cultureManager.card.${profile.visibility === "shared" ? "shared" : "private"}`)}</span>
      </button>

      <div aria-label={t("admin.contentManagement.cultureManager.card.dimensions", { name: profile.name })} className="space-y-2 border-t border-slate-100 pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">{t("admin.contentManagement.cultureManager.card.behavior")}</p>
          <p className="text-[10px] text-slate-500">{t("admin.contentManagement.cultureManager.card.scale")}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          {CULTURE_DIMENSIONS.map((dimension) => {
            const value = profile.dimensions[dimension.key];
            return (
              <div key={dimension.key} className="min-w-0" title={t("admin.contentManagement.cultureManager.card.axisTip", { dimension: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`), value, low: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.low`), high: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.high`) })}>
                <div className="flex items-center justify-between gap-1 text-[10px] leading-tight">
                  <dt className="truncate font-medium text-slate-700">{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`)}</dt>
                  <dd className="shrink-0 font-mono tabular-nums text-slate-800">{value}</dd>
                </div>
                <div
                  className="relative mt-1 h-1.5 rounded-full bg-slate-100"
                  role="meter"
                  aria-label={t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={value}
                  aria-valuetext={t("admin.contentManagement.cultureManager.card.valueText", { value, low: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.low`), high: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.high`) })}
                >
                  <span className="absolute inset-y-0 left-0 rounded-full bg-teal-700/50" style={{ width: `${value}%` }} />
                  <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-teal-800 bg-white" style={{ left: `${value}%` }} />
                </div>
                <div className="mt-0.5 flex justify-between gap-1 text-[9px] leading-tight text-slate-500">
                  <span className="truncate">{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.low`)}</span>
                  <span className="truncate text-right">{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.high`)}</span>
                </div>
              </div>
            );
          })}
        </dl>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 pt-2 text-[10px] leading-relaxed text-slate-600">
        {selected && <span className="font-medium text-teal-800">{t("admin.contentManagement.cultureManager.card.comparisonIndex", { index: comparisonIndex })}</span>}
        {comparisonLimitReached && !selected && <span className="text-amber-800">{t("admin.contentManagement.cultureManager.card.limitReached")}</span>}
        {profile.assessment ? (
          <div className="w-full space-y-1">
            <p title={profile.assessment.notice}>
              {t("admin.contentManagement.cultureManager.card.systemEstimate")}
            </p>
            <p>
              {t("admin.contentManagement.cultureManager.card.reviewDate", { date: profile.assessment.sourceReviewedAt ?? "—", revision: profile.assessment.revision ?? "—" })}
            </p>
               {profile.sources.length > 0 && (
              <ul aria-label={t("admin.contentManagement.cultureManager.card.sources", { name: profile.name })} className="list-inside list-disc space-y-0.5">
                {profile.sources.map((source) => (
                  <li key={`${source.url}:${source.title}`} className="truncate">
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
              </ul>
            )}
          </div>
        ) : profile.origin ? (
          <span title={profile.origin.importantNotice}>
            {t(isSystemCultureProfile(profile) ? "admin.contentManagement.cultureManager.card.systemOrigin" : "admin.contentManagement.cultureManager.card.copiedOrigin")} · {t("admin.contentManagement.cultureManager.card.reviewConfidenceVersion", { confidence: t(`admin.contentManagement.cultureManager.origin.confidence.${profile.origin.originalProfile.confidence}`), version: profile.origin.originalProfile.profileVersion })}
          </span>
        ) : (
          <span>{profile.sources.length ? t("admin.contentManagement.cultureManager.card.sourceCount", { count: profile.sources.length }) : t("admin.contentManagement.cultureManager.card.noSources")}</span>
        )}
      </div>
    </li>
  );
}
