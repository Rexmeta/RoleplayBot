import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearch } from "wouter";
import { Building2, ClipboardCheck, FileText, Gauge, Globe2, Image as ImageIcon, SlidersHorizontal, UserRound } from "lucide-react";
import { AdminWorkspace, WorkspacePanel, type WorkspaceSectionDef } from "@/components/admin/contentEditor";
import { OrganizationCategoryTree } from "@/components/admin/OrganizationCategoryTree";
import { ScenarioManager } from "@/components/admin/ScenarioManager";
import { PersonaManager } from "@/components/admin/PersonaManager";
import { DifficultySettingsTab } from "@/components/admin/DifficultySettingsTab";
import { EvaluationCriteriaManager } from "@/components/admin/EvaluationCriteriaManager";
import { ScenarioOverrideManager } from "@/components/admin/ScenarioOverrideManager";
import { OrganizationPersonaImageManager } from "@/components/admin/OrganizationPersonaImageManager";
import { AppHeader } from "@/components/AppHeader";
import { CreateMenu } from "@/components/CreateMenu";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { CultureMapWorkspace } from "@/components/admin/cultureMap/CultureMapWorkspace";

export default function AdminManagement() {
  const { t, i18n } = useTranslation();
  const currentLang = i18n.language;
  const search = useSearch();
  const urlTab = new URLSearchParams(search).get("tab");
  const [activeTab, setActiveTab] = useState(urlTab || "manage-scenarios");
  const [personaCreateTrigger, setPersonaCreateTrigger] = useState(0);
  const [overrideDirty, setOverrideDirty] = useState(false);

  const { user: currentUser } = useAuth();
  const isAdmin = currentUser?.role === "admin";
  const isAdminOrOperator = isAdmin || currentUser?.role === "operator";

  const { data: scenariosData } = useQuery<unknown[]>({
    queryKey: ['/api/admin/scenarios', currentLang],
    queryFn: async () => {
      const response = await apiRequest('GET', `/api/admin/scenarios?lang=${currentLang}`);
      return response.json();
    },
    staleTime: 30_000,
  });

  const { data: cultureProfilesData } = useQuery<unknown[]>({
    queryKey: ['/api/admin/culture-profiles'],
    queryFn: async () => {
      const response = await apiRequest('GET', '/api/admin/culture-profiles');
      return response.json();
    },
    staleTime: 30_000,
  });

  const { data: personasData } = useQuery<unknown[]>({
    queryKey: ['/api/admin/personas'],
    staleTime: 30_000,
  });

  const { data: criteriaSetsData } = useQuery<unknown[]>({
    queryKey: ['/api/admin/evaluation-criteria', currentLang],
    queryFn: async () => {
      const response = await apiRequest('GET', `/api/admin/evaluation-criteria?lang=${currentLang}`);
      return response.json();
    },
    staleTime: 30_000,
  });

  const { data: difficultySettingsData } = useQuery<Record<string, unknown>>({
    queryKey: ['/api/admin/difficulty-settings'],
    staleTime: 1000 * 60 * 5,
  });

  const { data: organizationsData } = useQuery<unknown[]>({
    queryKey: ['/api/admin/organizations'],
    staleTime: 30_000,
  });

  const { data: overridesData } = useQuery<unknown[]>({
    queryKey: ['/api/admin/scenario-overrides', 'report', '', ''],
    queryFn: async () => {
      const response = await apiRequest('GET', '/api/admin/scenario-overrides');
      return response.json();
    },
    enabled: isAdminOrOperator,
    staleTime: 30_000,
  });

  const difficultyCount = difficultySettingsData && Object.keys(difficultySettingsData).length > 0
    ? Object.keys(difficultySettingsData).length
    : 4;

  useEffect(() => {
    if (urlTab) setActiveTab(urlTab);
    // `search` too: the sidebar "new" menu can target the same tab again after the user moved away.
  }, [urlTab, search]);

  useEffect(() => {
    const onDirty = (event: Event) => setOverrideDirty(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener("scenario-override-dirty", onDirty);
    return () => window.removeEventListener("scenario-override-dirty", onDirty);
  }, []);

  const sections: WorkspaceSectionDef[] = [
    { id: "manage-scenarios", label: t("admin.contentManagement.workspace.sections.scenarios.label"), description: t("admin.contentManagement.workspace.sections.scenarios.description"), group: t("admin.contentManagement.workspace.groups.training"), icon: FileText, count: Array.isArray(scenariosData) ? scenariosData.length : undefined },
    { id: "culture-map", label: t("admin.contentManagement.workspace.sections.culture.label"), description: t("admin.contentManagement.workspace.sections.culture.description"), group: t("admin.contentManagement.workspace.groups.training"), icon: Globe2, count: Array.isArray(cultureProfilesData) ? cultureProfilesData.length : undefined },
    { id: "manage-personas", label: t("admin.contentManagement.workspace.sections.personas.label"), description: t("admin.contentManagement.workspace.sections.personas.description"), group: t("admin.contentManagement.workspace.groups.training"), icon: UserRound, count: Array.isArray(personasData) ? personasData.length : undefined },
    { id: "evaluation-criteria", label: t("admin.contentManagement.workspace.sections.evaluation.label"), description: t("admin.contentManagement.workspace.sections.evaluation.description"), group: t("admin.contentManagement.workspace.groups.assessment"), icon: ClipboardCheck, count: Array.isArray(criteriaSetsData) ? criteriaSetsData.length : undefined },
    { id: "difficulty-settings", label: t("admin.contentManagement.workspace.sections.difficulty.label"), description: t("admin.contentManagement.workspace.sections.difficulty.description"), group: t("admin.contentManagement.workspace.groups.assessment"), icon: Gauge, count: difficultyCount },
    { id: "manage-structure", label: t("admin.contentManagement.workspace.sections.organization.label"), description: t("admin.contentManagement.workspace.sections.organization.description"), group: t("admin.contentManagement.workspace.groups.organization"), icon: Building2, count: Array.isArray(organizationsData) ? organizationsData.length : undefined },
    { id: "scenario-overrides", label: t("admin.contentManagement.workspace.sections.overrides.label"), description: t("admin.contentManagement.workspace.sections.overrides.description"), group: t("admin.contentManagement.workspace.groups.organization"), icon: SlidersHorizontal, kind: "form", count: Array.isArray(overridesData) ? overridesData.length : undefined },
    { id: "persona-image-settings", label: t("admin.contentManagement.workspace.sections.personaTemplates.label"), description: t("admin.contentManagement.workspace.sections.personaTemplates.description"), group: t("admin.contentManagement.workspace.groups.organization"), icon: ImageIcon },
  ];
  const overrideGuardActive = activeTab === "scenario-overrides" && overrideDirty;

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader
        title={t('admin.contentManagement.title')}
        subtitle={t('admin.contentManagement.subtitle')}
      />
      <AdminWorkspace
        testId="admin-management"
        idPrefix="admin-management"
        navHeader={<CreateMenu />}
        title={t('admin.contentManagement.title')}
        breadcrumb={t("admin.contentManagement.workspace.breadcrumb")}
        sections={sections}
        active={activeTab}
        onActiveChange={setActiveTab}
        hideSectionHeading={
          activeTab === "manage-scenarios" ||
          activeTab === "manage-personas" ||
          activeTab === "evaluation-criteria"
        }
        keepVisited
        dirty={overrideGuardActive}
        dirtyLabel={t("admin.contentManagement.workspace.dirtyLabel")}
        onDiscard={(id) => { if (id === "scenario-overrides") setOverrideDirty(false); }}
      >
        <WorkspacePanel id="manage-scenarios">
          <ScenarioManager onGoToPersonas={() => {
            setActiveTab('manage-personas');
            setPersonaCreateTrigger(prev => prev + 1);
          }} />
        </WorkspacePanel>

        <WorkspacePanel id="culture-map">
          <CultureMapWorkspace />
        </WorkspacePanel>

        <WorkspacePanel id="manage-personas">
          <PersonaManager openCreateTrigger={personaCreateTrigger} />
        </WorkspacePanel>

        <WorkspacePanel id="evaluation-criteria">
          <EvaluationCriteriaManager />
        </WorkspacePanel>

        <WorkspacePanel id="manage-structure">
          <OrganizationCategoryTree />
        </WorkspacePanel>

        <WorkspacePanel id="difficulty-settings">
          <DifficultySettingsTab />
        </WorkspacePanel>

        <WorkspacePanel id="scenario-overrides">
          {(isAdmin || currentUser?.role === "operator") && <ScenarioOverrideManager />}
          {!isAdmin && currentUser?.role !== "operator" && <p className="text-muted-foreground text-sm">{t("admin.contentManagement.workspace.permission")}</p>}
        </WorkspacePanel>

        <WorkspacePanel id="persona-image-settings">
          {(isAdmin || currentUser?.role === "operator") && <OrganizationPersonaImageManager />}
          {!isAdmin && currentUser?.role !== "operator" && <p className="text-muted-foreground text-sm">{t("admin.contentManagement.workspace.permission")}</p>}
        </WorkspacePanel>
      </AdminWorkspace>
    </div>
  );
}
