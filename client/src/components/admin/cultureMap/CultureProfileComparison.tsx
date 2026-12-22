import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  Legend,
} from "recharts";
import { Button } from "@/components/ui/button";
import { CULTURE_DIMENSIONS } from "@shared/cultureMap";
import type { CultureProfile } from "@shared/cultureMap";
import { compareCultureProfiles, cultureProfileConfidence, CULTURE_SIMILARITY_THRESHOLD } from "@shared/cultureComparison";
import { useLocalizedCulture } from "./useLocalizedCulture";
import { Copy, Eye, X } from "lucide-react";
import { CultureProfileTypeBadge, getCultureProfileTypeKey } from "./CultureProfileTypeBadge";

type CultureProfileComparisonProps = {
  profiles: CultureProfile[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onInspect: (profile: CultureProfile) => void;
  onDuplicate: (profile: CultureProfile) => void;
  duplicatePending: boolean;
};

const SERIES_COLORS = ["#61A9BD", "#CED14E", "#DD83C9", "#1F74AD", "#E98E2E"];
export function CultureProfileComparison({
  profiles: storedProfiles,
  onRemove,
  onClear,
  onInspect,
  onDuplicate,
  duplicatePending,
}: CultureProfileComparisonProps) {
  const { t, i18n } = useTranslation();
  const localize = useLocalizedCulture();
  const profiles = useMemo(() => storedProfiles.map(localize), [storedProfiles, localize]);
  const stored = (profile: CultureProfile) => storedProfiles.find((item) => item.id === profile.id) ?? profile;
  const [referenceId, setReferenceId] = useState(profiles[0]?.id ?? "");
  const validReferenceId = profiles.some((profile) => profile.id === referenceId) ? referenceId : profiles[0]?.id ?? "";
  const reference = profiles.find((profile) => profile.id === validReferenceId) ?? profiles[0];
  const comparisons = useMemo(
    () => reference ? profiles.filter((profile) => profile.id !== reference.id).map((profile) => ({
      profile,
      dimensions: compareCultureProfiles(reference, profile),
    })) : [],
    [profiles, reference],
  );
  const chartData = useMemo(() => CULTURE_DIMENSIONS.map((dimension) => {
    const row: Record<string, string | number> = {
      dimension: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`),
    };
    profiles.forEach((profile) => { row[profile.id] = profile.dimensions[dimension.key]; });
    return row;
  }), [profiles, i18n.language, t]);

  if (!profiles.length) {
    return (
      <section aria-labelledby="culture-compare-title" className="overflow-hidden rounded-md border border-slate-200 bg-white">
        <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-700">{t("admin.contentManagement.cultureManager.comparison.ui.workbench")}</p>
          <h3 id="culture-compare-title" className="mt-1 text-base font-semibold text-slate-900">{t("admin.contentManagement.cultureManager.comparison.ui.emptyTitle")}</h3>
        </div>
        <div className="px-4 py-8 text-center">
          <p className="font-medium text-slate-700">{t("admin.contentManagement.cultureManager.comparison.ui.chooseSaved")}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{t("admin.contentManagement.cultureManager.comparison.ui.emptyDescription")}</p>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="culture-compare-title" className="overflow-hidden rounded-md border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-teal-700">{t("admin.contentManagement.cultureManager.comparison.ui.workbench")} · {profiles.length}/5</p>
          <h3 id="culture-compare-title" className="mt-1 text-base font-semibold text-slate-900">{t("admin.contentManagement.cultureManager.comparison.ui.title")}</h3>
        </div>
        <Button type="button" variant="ghost" size="sm" className="h-8 self-start text-slate-600 sm:self-auto" onClick={onClear}>
          {t("admin.contentManagement.cultureManager.comparison.ui.clearAll")}
        </Button>
      </div>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2" aria-label={t("admin.contentManagement.cultureManager.comparison.ui.profileList")}>
          {profiles.map((profile) => (
            <span key={profile.id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs text-teal-950">
              <span className="truncate font-medium">{profile.country} · {profile.name}</span>
              <CultureProfileTypeBadge profile={profile} />
              <button type="button" aria-label={t("admin.contentManagement.cultureManager.comparison.remove", { name: profile.name })} onClick={() => onRemove(profile.id)} className="rounded-full p-0.5 hover:bg-teal-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
        {profiles.length < 2 ? (
          <div className="rounded border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center text-sm text-slate-600">
            {t("admin.contentManagement.cultureManager.comparison.ui.oneSelected")}
          </div>
        ) : (
          <>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,0.95fr)]">
              <div className="min-w-0 rounded-md border border-slate-100 bg-[#fbfcfa] p-2 sm:p-4">
                <div className="mb-2 flex flex-wrap items-end justify-between gap-2 px-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-800">{t("admin.contentManagement.cultureManager.comparison.ui.dimensionPositions")}</h4>
                    <p className="text-xs text-slate-500">{t("admin.contentManagement.cultureManager.comparison.ui.axes")}</p>
                  </div>
                </div>
                <div className="h-[320px] min-w-0 sm:h-[380px]" role="img" aria-label={`${profiles.map((profile) => `${profile.country} ${profile.name}, ${t(`admin.contentManagement.cultureManager.picker.${getCultureProfileTypeKey(profile)}`)}`).join(", ")} ${t("admin.contentManagement.cultureManager.comparison.ui.dimensionPositions")}.`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={chartData} outerRadius="68%">
                      <PolarGrid stroke="#d9e2dc" />
                      <PolarAngleAxis dataKey="dimension" tick={{ fill: "#475569", fontSize: 11 }} />
                      <PolarRadiusAxis angle={90} domain={[0, 100]} tickCount={6} tick={{ fill: "#64748b", fontSize: 10 }} />
                      {profiles.map((profile, index) => (
                        <Radar
                          key={profile.id}
                          name={`${profile.country} · ${profile.name} · ${t(`admin.contentManagement.cultureManager.picker.${getCultureProfileTypeKey(profile)}`)}`}
                          dataKey={profile.id}
                          stroke={SERIES_COLORS[index % SERIES_COLORS.length]}
                          fill={SERIES_COLORS[index % SERIES_COLORS.length]}
                          fillOpacity={0.09}
                          strokeWidth={2}
                          dot={{ r: 2.5, fill: SERIES_COLORS[index % SERIES_COLORS.length] }}
                        />
                      ))}
                      <Tooltip formatter={(value: number, name: string) => [`${value} / 100`, name]} />
                      <Legend wrapperStyle={{ fontSize: "11px", paddingTop: 8 }} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="space-y-3">
                <div className="rounded-md border border-slate-200 p-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-800">{t("admin.contentManagement.cultureManager.comparison.ui.readDifference")}</h4>
                      <p className="text-xs text-slate-500">{t("admin.contentManagement.cultureManager.comparison.ui.referenceChange")}</p>
                    </div>
                    <div className="min-w-48">
                      <label className="text-xs font-medium text-slate-600">
                        {t("admin.contentManagement.cultureManager.comparison.ui.reference")}
                        <select
                          aria-label={t("admin.contentManagement.cultureManager.comparison.ui.referenceAria")}
                          value={reference?.id}
                          onChange={(event) => {
                            setReferenceId(event.target.value);
                          }}
                          className="mt-1 block h-9 w-full rounded-md border border-input bg-white px-2 text-sm"
                        >
                          {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.country} · {profile.name} · {t(`admin.contentManagement.cultureManager.picker.${getCultureProfileTypeKey(profile)}`)}</option>)}
                        </select>
                      </label>
                      {reference && <div className="mt-1 flex flex-wrap items-center gap-2"><CultureProfileTypeBadge profile={reference} /><p className="text-xs text-slate-500">{t("admin.contentManagement.cultureManager.comparison.referenceConfidence", { confidence: t(`admin.contentManagement.cultureManager.origin.confidence.${cultureProfileConfidence(reference)}`) })}</p></div>}
                      {reference && <div className="mt-1.5 flex justify-end gap-1">
                        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => onInspect(stored(reference))}><Eye className="h-3 w-3" />{t("admin.contentManagement.cultureManager.comparison.ui.inspect")}</Button>
                        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" disabled={duplicatePending} onClick={() => onDuplicate(stored(reference))}><Copy className="h-3 w-3" />{t("admin.contentManagement.cultureManager.comparison.ui.duplicate")}</Button>
                      </div>}
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-500">{t("admin.contentManagement.cultureManager.comparison.ui.similarityNote", { threshold: CULTURE_SIMILARITY_THRESHOLD })}</p>
                </div>
                <div className="space-y-3">
                  {comparisons.map(({ profile, dimensions }) => (
                    <article key={profile.id} className="rounded-md border border-slate-200 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2"><h5 className="font-semibold text-slate-900">{profile.country} <span className="font-normal text-slate-500">· {profile.name}</span></h5><CultureProfileTypeBadge profile={profile} /></div>
                          <p className="mt-0.5 text-xs text-slate-500">{t("admin.contentManagement.cultureManager.comparison.ui.sourceConfidence", { confidence: t(`admin.contentManagement.cultureManager.origin.confidence.${cultureProfileConfidence(profile)}`) })}</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button type="button" variant="outline" size="sm" className="h-8 gap-1 px-2" onClick={() => onInspect(stored(profile))}><Eye className="h-3.5 w-3.5" />{t("admin.contentManagement.cultureManager.comparison.ui.inspect")}</Button>
                          <Button type="button" variant="outline" size="sm" className="h-8 gap-1 px-2" disabled={duplicatePending} onClick={() => onDuplicate(stored(profile))}><Copy className="h-3.5 w-3.5" />{t("admin.contentManagement.cultureManager.comparison.ui.duplicate")}</Button>
                          <Button type="button" variant="ghost" size="sm" aria-label={t("admin.contentManagement.cultureManager.comparison.remove", { name: profile.name })} className="h-8 w-8 p-0" onClick={() => onRemove(profile.id)}><X className="h-4 w-4" /></Button>
                        </div>
                      </div>
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[440px] text-left text-xs">
                          <caption className="sr-only">{t("admin.contentManagement.cultureManager.comparison.ui.caption", { reference: reference?.name, profile: profile.name })}</caption>
                          <thead><tr className="border-b border-slate-100 text-slate-500"><th className="py-2 pr-2 font-medium">{t("admin.contentManagement.cultureManager.comparison.ui.dimension")}</th><th className="px-2 py-2 text-right font-medium">{t("admin.contentManagement.cultureManager.comparison.ui.baseline")}</th><th className="px-2 py-2 text-right font-medium">{t("admin.contentManagement.cultureManager.comparison.ui.profile")}</th><th className="px-2 py-2 text-right font-medium">{t("admin.contentManagement.cultureManager.comparison.ui.difference")}</th><th className="py-2 pl-2 text-right font-medium">{t("admin.contentManagement.cultureManager.comparison.ui.interpretation")}</th></tr></thead>
                          <tbody>
                            {dimensions.map((item) => (
                              <tr key={item.key} className="border-b border-slate-50 last:border-0">
                                <th scope="row" className="py-2 pr-2 font-medium text-slate-800">
                                  <span className="block">{t(`admin.contentManagement.cultureManager.comparison.dimensions.${item.key}.label`)}</span>
                                  <span className="font-normal text-slate-500">{t(`admin.contentManagement.cultureManager.comparison.dimensions.${item.key}.low`)} ↔ {t(`admin.contentManagement.cultureManager.comparison.dimensions.${item.key}.high`)}</span>
                                </th>
                                <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600">{item.referenceValue}</td>
                                <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-800">{item.value}</td>
                                <td className={`px-2 py-2 text-right font-mono tabular-nums ${item.similar ? "text-slate-500" : "font-semibold text-teal-800"}`}>{item.delta > 0 ? "+" : ""}{item.delta}</td>
                                <td className="py-2 pl-2 text-right text-slate-600">{t(item.similar ? "admin.contentManagement.cultureManager.comparison.ui.similar" : "admin.contentManagement.cultureManager.comparison.ui.different")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <p className="mt-2 text-xs leading-relaxed text-slate-600">{dimensions.map((item) => t(item.similar
                          ? "admin.contentManagement.cultureManager.comparison.ui.descriptionSimilar"
                          : "admin.contentManagement.cultureManager.comparison.ui.descriptionDifferent", {
                            profile: profile.name,
                            reference: reference?.name,
                            dimension: t(`admin.contentManagement.cultureManager.comparison.dimensions.${item.key}.label`),
                            direction: t(`admin.contentManagement.cultureManager.comparison.dimensions.${item.key}.${item.delta > 0 ? "high" : "low"}`),
                            delta: Math.abs(item.delta),
                          })).join(" ")}</p>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
              <p><strong>{t("admin.contentManagement.cultureManager.comparison.ui.notOfficialTitle")}</strong> — {t("admin.contentManagement.cultureManager.comparison.ui.notOfficialBody")}</p>
              <p className="mt-1">{t("admin.contentManagement.cultureManager.comparison.ui.cloneNotice")}</p>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">{t("admin.contentManagement.cultureManager.comparison.ui.notApplied")}</p>
          </>
        )}
      </div>
    </section>
  );
}
