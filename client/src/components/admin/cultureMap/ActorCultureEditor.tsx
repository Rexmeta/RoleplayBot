import { CultureOriginNotice } from "./CultureOriginNotice";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { CULTURE_DIMENSIONS } from "@shared/cultureMap";
import type { ActorCulture, CultureProfile, CultureProfileInput, CultureSelection, CultureValues } from "@shared/cultureMap";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { CultureProfilePicker } from "./CultureProfilePicker";
import { CultureProfileTypeBadge } from "./CultureProfileTypeBadge";
import { useLocalizedCulture } from "./useLocalizedCulture";

type VersionEntry = { version: number; content: CultureProfileInput; createdAt: string };
type Props = {
  value?: ActorCulture;
  onChange: (value: ActorCulture) => void;
  onValidityChange?: (incomplete: boolean) => void;
  actorKey: string;
};

export function ActorCultureEditor({ value, onChange, onValidityChange, actorKey }: Props) {
  const { t } = useTranslation();
  const localize = useLocalizedCulture();
  const existingEnabled = value && "enabled" in value && value.enabled === true ? value : undefined;
  const [enabled, setEnabled] = useState(Boolean(existingEnabled));
  const [profileId, setProfileId] = useState(existingEnabled ? existingEnabled.profileId : "");
  const [version, setVersion] = useState(existingEnabled ? existingEnabled.profileVersion : 0);
  const [intensity, setIntensity] = useState(existingEnabled ? existingEnabled.intensity : 70);
  const [overrides, setOverrides] = useState<Partial<CultureValues>>(existingEnabled ? existingEnabled.overrides : {});
  const profilesQuery = useQuery<CultureProfile[]>({
    queryKey: ["/api/admin/culture-profiles"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/culture-profiles")).json(),
  });
  const versionsQuery = useQuery<VersionEntry[]>({
    queryKey: ["/api/admin/culture-profiles", profileId, "versions"],
    enabled: !!profileId,
    queryFn: async () => (await apiRequest("GET", `/api/admin/culture-profiles/${profileId}/versions`)).json(),
  });
  const profile = profilesQuery.data?.find((item) => item.id === profileId);
  const versions = useMemo(() => {
    const entries = versionsQuery.data ?? [];
    const hasCurrent = entries.some((entry) => entry.version === profile?.version);
    return hasCurrent || !profile ? entries : [...entries, { version: profile.version, content: profile, createdAt: profile.updatedAt }];
  }, [versionsQuery.data, profile]);
  const selectedVersion = version || profile?.version || 0;
  const selectedContent = versions.find((entry) => entry.version === selectedVersion)?.content
    ?? (profile?.version === selectedVersion ? profile : undefined);
  const snapshot = value && "snapshotVersion" in value ? value : undefined;
  // Snapshots store base text only; borrow that exact version's translations for display.
  const shownSnapshot = snapshot && localize({
    ...snapshot,
    translations: versions.find((entry) => entry.version === snapshot.profileVersion)?.content.translations,
  });
  const shownContent = selectedContent && localize(selectedContent);
  const displayedSnapshotDimensions = snapshot
    ? { ...snapshot.dimensions, ...snapshot.overrides }
    : undefined;
  const setIncomplete = (incomplete: boolean) => onValidityChange?.(incomplete);
  const toggle = (checked: boolean) => {
    setEnabled(checked);
    if (!checked) {
      setIncomplete(false);
      onChange({ enabled: false });
    } else if (profileId && selectedVersion > 0) {
      setIncomplete(false);
      onChange({ enabled: true, profileId, profileVersion: selectedVersion, intensity, overrides });
    } else {
      setIncomplete(true);
    }
  };
  const update = (next: Partial<CultureSelection>) => {
    const nextProfileId = next.profileId ?? profileId;
    const nextVersion = next.profileVersion ?? selectedVersion;
    const nextIntensity = next.intensity ?? intensity;
    const nextOverrides = next.overrides ?? overrides;
    if (!nextProfileId || nextVersion < 1) {
      setIncomplete(true);
      return;
    }
    setIncomplete(false);
    onChange({ enabled: true, profileId: nextProfileId, profileVersion: nextVersion, intensity: nextIntensity, overrides: nextOverrides });
  };
  const chooseProfile = (id: string) => {
    const chosen = profilesQuery.data?.find((item) => item.id === id);
    if (!chosen) return;
    const changedProfile = id !== profileId;
    const nextOverrides = changedProfile ? {} : overrides;
    setProfileId(id);
    setVersion(chosen.version);
    setOverrides(nextOverrides);
    if (enabled) {
      setIncomplete(false);
      onChange({ enabled: true, profileId: id, profileVersion: chosen.version, intensity, overrides: nextOverrides });
    }
  };
  const chooseVersion = (rawVersion: string) => {
    const nextVersion = Number(rawVersion);
    setVersion(nextVersion);
    if (enabled) update({ profileVersion: nextVersion });
  };
  const setOverride = (key: keyof CultureValues, rawValue: string) => {
    const numeric = Number(rawValue);
    if (!Number.isFinite(numeric)) return;
    const next = { ...overrides, [key]: Math.max(0, Math.min(100, numeric)) };
    setOverrides(next);
    if (enabled) update({ overrides: next });
  };
  const clearOverride = (key: keyof CultureValues) => {
    const next = { ...overrides };
    delete next[key];
    setOverrides(next);
    if (enabled) update({ overrides: next });
  };
  const refreshSnapshotToLatest = () => {
    if (!profile) return;
    setVersion(profile.version);
    setIncomplete(false);
    onChange({ enabled: true, profileId: profile.id, profileVersion: profile.version, intensity, overrides });
  };

  return <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3">
    <div className="flex items-center justify-between gap-3">
      <div><Label htmlFor={`culture-enabled-${actorKey}`} className="font-medium">{t("admin.contentManagement.cultureManager.actorEditor.enabled")}</Label><p className="text-xs text-slate-500">{t("admin.contentManagement.cultureManager.actorEditor.independent")}</p></div>
      <input id={`culture-enabled-${actorKey}`} type="checkbox" checked={enabled} onChange={(event) => toggle(event.target.checked)} aria-label={t("admin.contentManagement.cultureManager.actorEditor.enabled")} className="h-4 w-4 accent-teal-700" />
    </div>

    {snapshot && <section aria-label={t("admin.contentManagement.cultureManager.actorEditor.snapshotAria")} className="mt-3 rounded border border-teal-200 bg-white p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h4 className="font-medium text-slate-800">{shownSnapshot?.name}</h4><div className="flex items-center gap-2"><span className="text-xs text-slate-500">{t("admin.contentManagement.cultureManager.actorEditor.savedSnapshot", { version: snapshot.profileVersion })}</span>{profile && profile.version !== snapshot.profileVersion && <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={refreshSnapshotToLatest}>{t("admin.contentManagement.cultureManager.actorEditor.refreshLatest")}</Button>}</div></div>
      <p className="mt-1 text-sm text-slate-600">{shownSnapshot?.country}{snapshot.region ? ` · ${shownSnapshot?.region}` : ""}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">{CULTURE_DIMENSIONS.map((dimension) => <div key={dimension.key} className="flex justify-between gap-2 text-xs"><dt className="text-slate-500">{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`)}</dt><dd className="font-mono text-slate-800">{displayedSnapshotDimensions?.[dimension.key]}</dd></div>)}</dl>
      <p className="mt-2 text-xs text-slate-500">{t("admin.contentManagement.cultureManager.actorEditor.snapshotPersisted")}</p>
    </section>}

    {enabled && <div className="mt-4 space-y-4">
      {profilesQuery.isLoading ? <div className="h-10 animate-pulse rounded bg-slate-200" aria-label={t("admin.contentManagement.cultureManager.actorEditor.profilesLoading")} />
        : profilesQuery.isError ? <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t("admin.contentManagement.cultureManager.actorEditor.profilesFailed")}<Button type="button" variant="link" onClick={() => profilesQuery.refetch()}>{t("admin.contentManagement.cultureManager.actorEditor.retry")}</Button></div>
        : <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`culture-profile-${actorKey}`}>{t("admin.contentManagement.cultureManager.actorEditor.profile")}</Label>
            <CultureProfilePicker
              id={`culture-profile-${actorKey}`}
              profiles={profilesQuery.data ?? []}
              selectedId={profileId}
              onSelect={chooseProfile}
            />
          </div>
          <div><Label htmlFor={`culture-version-${actorKey}`}>{t("admin.contentManagement.cultureManager.actorEditor.appliedVersion")}</Label>
            <Select value={String(selectedVersion || "")} onValueChange={chooseVersion} disabled={!profileId || versionsQuery.isLoading}>
              <SelectTrigger id={`culture-version-${actorKey}`} className="bg-white"><SelectValue placeholder={versionsQuery.isLoading ? t("admin.contentManagement.cultureManager.actorEditor.versionLoading") : t("admin.contentManagement.cultureManager.actorEditor.selectVersion")} /></SelectTrigger>
              <SelectContent>{versions.map((entry) => <SelectItem key={entry.version} value={String(entry.version)}>v{entry.version}{entry.version === profile?.version ? ` · ${t("admin.contentManagement.cultureManager.actorEditor.latest")}` : ""}</SelectItem>)}</SelectContent>
            </Select>
            {versionsQuery.isLoading && <p role="status" className="mt-1 text-xs text-slate-500">{t("admin.contentManagement.cultureManager.actorEditor.historyLoading")}</p>}
            {versionsQuery.isError && <p role="alert" className="mt-1 text-xs text-red-700">{t("admin.contentManagement.cultureManager.actorEditor.historyFailed")} <Button type="button" variant="link" className="h-auto p-0" onClick={() => versionsQuery.refetch()}>{t("admin.contentManagement.cultureManager.actorEditor.retry")}</Button></p>}
            {profileId && !profile && !versionsQuery.isLoading && !versionsQuery.isError && <p role="status" className="mt-1 text-xs text-amber-800">{t("admin.contentManagement.cultureManager.actorEditor.missingProfile")}</p>}
          </div>
        </div>}

      {enabled && !profileId && <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{t("admin.contentManagement.cultureManager.actorEditor.profileRequired")}</p>}
      {enabled && profileId && !selectedContent && !versionsQuery.isLoading && <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{t("admin.contentManagement.cultureManager.actorEditor.versionContentFailed")}</p>}
      <CultureOriginNotice
        origin={selectedContent?.origin ?? snapshot?.origin}
        assessment={selectedContent?.assessment ?? snapshot?.assessment}
        sources={selectedContent?.sources ?? snapshot?.sources}
      />
      {selectedContent && <div className="rounded border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><h4 className="truncate text-sm font-semibold">{shownContent?.name}</h4><CultureProfileTypeBadge profile={selectedContent} /></div><span className="text-xs text-slate-500">{t("admin.contentManagement.cultureManager.actorEditor.versionDimensions", { version: selectedVersion })}</span></div>
        <p className="text-xs text-slate-500">{shownContent?.country}{selectedContent.region ? ` · ${shownContent?.region}` : ""}</p>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">{CULTURE_DIMENSIONS.map((dimension) => <div key={dimension.key} className="flex justify-between gap-2 text-xs"><dt className="text-slate-500">{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`)}</dt><dd className="font-mono">{selectedContent.dimensions[dimension.key]}</dd></div>)}</dl>
      </div>}
      <div>
        <div className="mb-1 flex items-center justify-between"><Label htmlFor={`culture-intensity-${actorKey}`}>{t("admin.contentManagement.cultureManager.actorEditor.intensity")}</Label><output className="font-mono text-xs">{intensity}</output></div>
        <Slider id={`culture-intensity-${actorKey}`} min={0} max={100} step={1} value={[intensity]} onValueChange={(values) => { const next = values[0] ?? 70; setIntensity(next); if (enabled) update({ intensity: next }); }} disabled={!profileId || !selectedContent} aria-label={t("admin.contentManagement.cultureManager.actorEditor.intensityAria")} />
        <p className="mt-1 text-xs text-slate-500">{t("admin.contentManagement.cultureManager.actorEditor.intensityDescription")}</p>
      </div>
      {selectedContent && <details className="rounded border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-medium">{t("admin.contentManagement.cultureManager.actorEditor.overridesTitle")}</summary>
        <p className="my-2 text-xs text-slate-500">{t("admin.contentManagement.cultureManager.actorEditor.overridesDescription")}</p>
        <div className="grid gap-3 sm:grid-cols-2">{CULTURE_DIMENSIONS.map((dimension) => {
          const valueForDimension = overrides[dimension.key] ?? selectedContent.dimensions[dimension.key];
          return <div key={dimension.key}>
            <div className="mb-1 flex items-center justify-between gap-2"><Label htmlFor={`override-${actorKey}-${dimension.key}`}>{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`)}</Label><output className="font-mono text-xs">{overrides[dimension.key] === undefined ? t("admin.contentManagement.cultureManager.actorEditor.profileValue") : overrides[dimension.key]}</output></div>
            <Slider id={`override-slider-${actorKey}-${dimension.key}`} min={0} max={100} step={1} value={[valueForDimension]} onValueChange={(values) => setOverride(dimension.key, String(values[0] ?? valueForDimension))} aria-label={t("admin.contentManagement.cultureManager.actorEditor.overrideSlider", { dimension: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`) })} />
            <div className="flex justify-between text-[11px] text-slate-500"><span>{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.low`)}</span><span>{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.high`)}</span></div>
            <div className="mt-2 flex items-center gap-2">
              <input id={`override-${actorKey}-${dimension.key}`} type="number" min={0} max={100} step={1} value={valueForDimension} aria-label={t("admin.contentManagement.cultureManager.actorEditor.overrideValue", { dimension: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`) })} onChange={(event) => setOverride(dimension.key, event.target.value)} className="h-8 w-20 rounded border border-slate-300 px-2 text-sm" />
              <span className="text-xs text-slate-500">0–100</span>
              {overrides[dimension.key] !== undefined && <Button type="button" variant="link" className="h-auto p-0 text-xs" onClick={() => clearOverride(dimension.key)}>{t("admin.contentManagement.cultureManager.actorEditor.useProfileValue")}</Button>}
            </div>
          </div>;
        })}</div>
      </details>}
      <p className="text-xs leading-relaxed text-slate-600">{t("admin.contentManagement.cultureManager.actorEditor.disclaimer")}</p>
    </div>}
  </div>;
}
