import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { isSystemCultureProfile } from "@shared/cultureMap";
import type { CultureProfile, CultureProfileInput } from "@shared/cultureMap";
import { AlertTriangle, Plus } from "lucide-react";
import { CultureProfileForm, emptyCultureProfile as emptyInput, validateCultureProfile } from "./CultureProfileForm";
import { CultureProfileComparison } from "./CultureProfileComparison";
import { CultureProfileFilters } from "./CultureProfileFilters";
import { matchesCultureProfile } from "@shared/cultureComparison";
import { CultureProfileCard } from "./CultureProfileCard";
import { CultureProfileComparisonTray } from "./CultureProfileComparisonTray";
import { useSaveCultureProfile } from "./useSaveCultureProfile";

type VersionEntry = { version: number; content: CultureProfileInput; createdAt: string };
const listKey = ["/api/admin/culture-profiles"];
async function readError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function getCultureProfileType(profile: CultureProfile): "country" | "company" | "custom" {
  if (profile.assessment?.kind === "organization_editorial_estimate") return "company";
  if (profile.origin) return "country";
  return "custom";
}

export function CultureProfilesManager({ showCreateAction = true }: { showCreateAction?: boolean } = {}) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [search, setSearch] = useState("");
  const [profileTypeFilter, setProfileTypeFilter] = useState<"all" | "country" | "company" | "custom">("all");
  const [regionFilter, setRegionFilter] = useState("all");
  const [confidenceFilter, setConfidenceFilter] = useState("all");
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<"list" | "comparison">("list");
  const [trayHeight, setTrayHeight] = useState(240);
  const [editing, setEditing] = useState<CultureProfile | null>(null);
  const [draft, setDraft] = useState<CultureProfileInput>(emptyInput);
  const [errorText, setErrorText] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CultureProfile | null>(null);
  const [historyTarget, setHistoryTarget] = useState<CultureProfile | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const comparisonHeadingRef = useRef<HTMLHeadingElement>(null);
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const listScrollYRef = useRef(0);
  const focusModeRef = useRef<"list" | "comparison" | null>(null);

  const requestDialogClose = (open: boolean) => {
    if (!open && saveMutation.isPending) return;
    setDialogOpen(open);
  };

  const profilesQuery = useQuery<CultureProfile[]>({
    queryKey: listKey,
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/admin/culture-profiles");
      return response.json();
    },
  });
  const historyQuery = useQuery<VersionEntry[]>({
    queryKey: [...listKey, historyTarget?.id, "versions"],
    enabled: !!historyTarget,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/admin/culture-profiles/${historyTarget!.id}/versions`);
      return response.json();
    },
  });

  const saveMutation = useSaveCultureProfile({
    draft,
    editing,
    onSuccess: () => {
      setEditing(null);
      setDraft(emptyInput());
      setErrorText("");
      setDialogOpen(false);
    },
    onError: async (error) => setErrorText(await readError(error, t("cultureMap.profiles.requestFailed"))),
  });
  const duplicateMutation = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/admin/culture-profiles/${id}/duplicate`)).json(),
    onSuccess: (clone: CultureProfile) => {
      queryClient.invalidateQueries({ queryKey: listKey });
      beginEdit(clone);
    },
    onError: async (error) => setErrorText(await readError(error, t("cultureMap.profiles.requestFailed"))),
  });
  const deleteMutation = useMutation({
    mutationFn: async (profile: CultureProfile) => apiRequest("DELETE", `/api/admin/culture-profiles/${profile.id}`, { expectedVersion: profile.version }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: listKey });
      setDeleteTarget(null);
      if (deleteTarget) setComparisonIds((current) => current.filter((id) => id !== deleteTarget.id));
      if (editing?.id === deleteTarget?.id) setEditing(null);
    },
    onError: async (error) => setErrorText(await readError(error, t("cultureMap.profiles.requestFailed"))),
  });

  const profiles = profilesQuery.data ?? [];
  useEffect(() => {
    if (!profilesQuery.isSuccess) return;
    const availableIds = new Set(profilesQuery.data.map((profile) => profile.id));
    setComparisonIds((current) => {
      const next = current.filter((id) => availableIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [profilesQuery.data, profilesQuery.isSuccess]);
  const readOnly = !!editing && (isSystemCultureProfile(editing) || (!isAdmin && editing.ownerId !== user?.id));
  const profileTypeCounts = useMemo(() => {
    const counts = { all: profiles.length, country: 0, company: 0, custom: 0 };
    profiles.forEach((profile) => { counts[getCultureProfileType(profile)] += 1; });
    return counts;
  }, [profiles]);
  const filtered = useMemo(
    () => profiles.filter((profile) => {
      const matchesType = profileTypeFilter === "all"
        || getCultureProfileType(profile) === profileTypeFilter;
      return matchesType && matchesCultureProfile(profile, {
        search,
        region: regionFilter,
        confidence: confidenceFilter,
      });
    }),
    [profiles, profileTypeFilter, search, regionFilter, confidenceFilter],
  );
  const regions = useMemo(() => {
    const values = profiles.map((profile) => profile.region.trim() || "__unspecified__");
    return Array.from(new Set(values)).sort((a, b) => {
      if (a === "__unspecified__") return 1;
      if (b === "__unspecified__") return -1;
      return a.localeCompare(b, i18n.language);
    });
  }, [profiles, i18n.language]);
  const comparedProfiles = useMemo(
    () => comparisonIds.map((id) => profiles.find((profile) => profile.id === id)).filter((profile): profile is CultureProfile => !!profile),
    [comparisonIds, profiles],
  );
  useEffect(() => {
    if (viewMode === "comparison" && comparedProfiles.length < 2) {
      focusModeRef.current = "list";
      setViewMode("list");
    }
  }, [viewMode, comparedProfiles.length]);
  useEffect(() => {
    if (!focusModeRef.current) return;
    const targetMode = focusModeRef.current;
    focusModeRef.current = null;
    const frame = requestAnimationFrame(() => {
      if (targetMode === "comparison") {
        comparisonHeadingRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
        comparisonHeadingRef.current?.focus({ preventScroll: true });
      } else {
        window.scrollTo({ top: listScrollYRef.current, behavior: "instant" as ScrollBehavior });
        listHeadingRef.current?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [viewMode]);
  const toggleComparison = (profile: CultureProfile) => {
    setComparisonIds((current) => current.includes(profile.id)
      ? current.filter((id) => id !== profile.id)
      : current.length < 5 ? [...current, profile.id] : current);
  };
  const removeComparison = (id: string) => setComparisonIds((current) => current.filter((item) => item !== id));
  const enterComparison = () => {
    if (comparedProfiles.length < 2) return;
    listScrollYRef.current = window.scrollY;
    focusModeRef.current = "comparison";
    setViewMode("comparison");
  };
  const returnToList = () => {
    focusModeRef.current = "list";
    setViewMode("list");
  };
  const resetFilters = () => {
    setProfileTypeFilter("all");
    setSearch("");
    setRegionFilter("all");
    setConfidenceFilter("all");
  };
  const beginCreate = () => {
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setEditing(null);
    setDraft(emptyInput());
    setErrorText("");
    setDialogOpen(true);
  };
  const beginEdit = (profile: CultureProfile) => {
    if (!dialogOpen) returnFocusRef.current = document.activeElement as HTMLElement | null;
    setEditing(profile);
    setDraft({
      name: profile.name,
      country: profile.country,
      region: profile.region,
      description: profile.description,
      dimensions: { ...profile.dimensions },
      sources: profile.sources.map(({ title, url, locator, note }) => ({ title, url, locator, note })),
      visibility: profile.visibility,
      ...(profile.origin ? { origin: profile.origin } : {}),
    });
    setErrorText("");
    setDialogOpen(true);
  };
  const save = () => {
    const error = validateCultureProfile(draft, t);
    if (error) { setErrorText(error); return; }
    saveMutation.mutate();
  };
  const createAction = (
    <Button
      ref={createButtonRef}
      type="button"
      aria-haspopup="dialog"
      onClick={beginCreate}
      className="min-h-11 gap-2 px-5 font-semibold"
    >
      <Plus className="h-4 w-4" aria-hidden="true" />{t("cultureMap.workspace.createProfile")}
    </Button>
  );

  return (
    <section
      className="space-y-5"
      aria-label={t("cultureMap.profiles.aria")}
      style={{ paddingBottom: viewMode === "list" && comparisonIds.length > 0 ? trayHeight + 20 : undefined }}
    >
      {viewMode === "list" && showCreateAction && <header className="flex justify-end">{createAction}</header>}
      {errorText && !dialogOpen && !deleteTarget && <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{errorText}</div>}
      {viewMode === "comparison" ? (
        <div className="space-y-4" aria-label={t("cultureMap.profiles.compareSelection")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 ref={comparisonHeadingRef} tabIndex={-1} className="text-xl font-semibold text-teal-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
              {t("cultureMap.profiles.compareTitle")}
            </h2>
            <Button type="button" variant="outline" className="min-h-11 border-teal-300 text-teal-900" onClick={returnToList}>
              {t("cultureMap.profiles.backToList")}
            </Button>
          </div>
          {comparedProfiles.length >= 2 && <CultureProfileComparison
            profiles={comparedProfiles}
            onRemove={removeComparison}
            onClear={() => setComparisonIds([])}
            onInspect={beginEdit}
            onDuplicate={(profile) => duplicateMutation.mutate(profile.id)}
            duplicatePending={duplicateMutation.isPending}
          />}
        </div>
      ) : (
      <div className="min-w-0 space-y-3">
          <h2 ref={listHeadingRef} tabIndex={-1} className="sr-only focus-visible:not-sr-only focus-visible:rounded focus-visible:bg-white focus-visible:px-2 focus-visible:py-1 focus-visible:text-teal-950">{t("cultureMap.profiles.listTitle")}</h2>
          <CultureProfileFilters
            profileType={profileTypeFilter}
            onProfileTypeChange={setProfileTypeFilter}
            profileTypeCounts={profileTypeCounts}
            search={search}
            onSearchChange={setSearch}
            region={regionFilter}
            onRegionChange={setRegionFilter}
            regions={regions}
            confidence={confidenceFilter}
            onConfidenceChange={setConfidenceFilter}
          />
          {profilesQuery.isLoading ? <div className="space-y-2" aria-label={t("admin.cultureMap.loadingProfiles")}>{[0, 1, 2].map((item) => <div key={item} className="h-20 animate-pulse rounded-md bg-slate-100" />)}</div>
            : profilesQuery.isError ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">{t("cultureMap.profiles.loadError")}<Button variant="link" onClick={() => profilesQuery.refetch()}>{t("cultureMap.profiles.retry")}</Button></div>
            : filtered.length === 0 ? <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center"><p className="font-medium text-slate-700">{profiles.length ? t("cultureMap.profiles.noMatches") : t("cultureMap.profiles.noProfiles")}</p><p className="mt-1 text-sm text-slate-500">{profiles.length ? t("cultureMap.profiles.changeFilters") : t("cultureMap.profiles.createHint")}</p>{profiles.length > 0 && <Button type="button" variant="link" className="mt-2" onClick={resetFilters}>{t("cultureMap.profiles.resetFilters")}</Button>}</div>
                : <><p className="text-xs text-slate-500">{t("cultureMap.profiles.counts", { shown: filtered.length, selected: comparisonIds.length })}</p><ul aria-label={t("cultureMap.profiles.listAria")} className="grid grid-cols-1 gap-2 pr-1 min-[560px]:grid-cols-2">{filtered.map((profile) => (
              <CultureProfileCard
                key={profile.id}
                profile={profile}
                selected={comparisonIds.includes(profile.id)}
                comparisonIndex={comparisonIds.indexOf(profile.id) + 1}
                comparisonLimitReached={comparisonIds.length >= 5}
                isOwner={profile.ownerId === user?.id}
                isAdmin={isAdmin}
                isEditing={dialogOpen && editing?.id === profile.id}
                duplicatePending={duplicateMutation.isPending}
                onToggleComparison={() => toggleComparison(profile)}
                onInspect={() => beginEdit(profile)}
                onDuplicate={() => duplicateMutation.mutate(profile.id)}
                onHistory={() => setHistoryTarget(profile)}
                onDelete={() => setDeleteTarget(profile)}
              />
            ))}</ul></>}
      </div>
      )}
      {viewMode === "list" && comparisonIds.length > 0 && (
        <CultureProfileComparisonTray
          profiles={comparedProfiles}
          onRemove={removeComparison}
          onClear={() => setComparisonIds([])}
          onCompare={enterComparison}
          onHeightChange={setTrayHeight}
        />
      )}
      <Dialog open={dialogOpen} onOpenChange={requestDialogClose}>
        {dialogOpen && <CultureProfileForm
          key={editing?.id ?? "new"}
          draft={draft}
          onChange={setDraft}
          editing={editing}
          readOnly={readOnly}
          isAdmin={isAdmin}
          saving={saveMutation.isPending}
          errorText={errorText}
          nameInputRef={nameInputRef}
          duplicatePending={duplicateMutation.isPending}
          onDuplicate={() => { if (editing) duplicateMutation.mutate(editing.id); }}
          onSave={save}
          onCancel={() => requestDialogClose(false)}
          onOpenAutoFocus={(event) => {
            if (readOnly) return;
            event.preventDefault();
            requestAnimationFrame(() => nameInputRef.current?.focus({ preventScroll: true }));
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = returnFocusRef.current;
            if (target?.isConnected && target !== document.body) target.focus({ preventScroll: true });
            else createButtonRef.current?.focus({ preventScroll: true });
          }}
        />}
      </Dialog>
      {historyTarget && <div role="dialog" aria-modal="true" aria-labelledby="culture-history-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setHistoryTarget(null); }}>
        <div className="max-h-[80dvh] w-full max-w-xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
          <div className="flex items-center justify-between"><h3 id="culture-history-title" className="text-lg font-semibold">{t("cultureMap.profiles.historyTitle", { name: historyTarget.name })}</h3><Button variant="ghost" onClick={() => setHistoryTarget(null)}>{t("cultureMap.profiles.close")}</Button></div>
          {historyQuery.isLoading ? <p className="py-6 text-sm text-slate-500">{t("admin.cultureMap.loadingHistory")}</p>
            : historyQuery.isError ? <div role="alert" className="py-5 text-sm text-red-700">{t("cultureMap.profiles.historyLoadError")}<Button variant="link" onClick={() => historyQuery.refetch()}>{t("cultureMap.profiles.retry")}</Button></div>
            : <ol className="mt-4 space-y-3">{(historyQuery.data ?? []).map((entry) => <li key={entry.version} className="rounded border border-slate-200 p-3"><div className="flex justify-between font-medium"><span>{t("cultureMap.profiles.version", { version: entry.version })} · {entry.content.name}</span><time className="text-xs font-normal text-slate-500">{new Date(entry.createdAt).toLocaleString(i18n.language)}</time></div><p className="mt-1 text-sm text-slate-600">{entry.content.country}{entry.content.region ? ` · ${entry.content.region}` : ""} — {entry.content.description}</p></li>)}</ol>}
        </div>
      </div>}
      {deleteTarget && <div role="alertdialog" aria-modal="true" aria-labelledby="culture-delete-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
        <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl"><h3 id="culture-delete-title" className="text-lg font-semibold">{t("cultureMap.profiles.deleteTitle")}</h3><p className="mt-2 text-sm text-slate-600">{t("cultureMap.profiles.deleteDescription", { name: deleteTarget.name })}</p>{errorText && <p role="alert" className="mt-2 text-sm text-red-700">{errorText}</p>}<div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => { setDeleteTarget(null); setErrorText(""); }}>{t("cultureMap.profiles.cancel")}</Button><Button variant="destructive" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(deleteTarget)}>{deleteMutation.isPending ? t("cultureMap.profiles.deleting") : t("cultureMap.profiles.delete")}</Button></div></div>
      </div>}
    </section>
  );
}
