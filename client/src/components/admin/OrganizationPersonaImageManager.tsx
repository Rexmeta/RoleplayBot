import { useLocalizedQuery } from "@/hooks/useLocalizedQuery";
import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { toMediaUrl } from "@/lib/mediaUrl";
import { Building2, Globe2, Image as ImageIcon, RotateCcw, Save, Search, Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BUILTIN_PERSONA_IMAGE_TEMPLATES,
  PERSONA_EMOTION_KO_TO_EN,
  PERSONA_EMOTION_KO_KEYS,
  resolvePersonaImages,
  mergeCompanyAndOrganizationPersonaImageSettings,
  type OrgPersonaImageOverride,
  type PersonaImagesConfig,
} from "@shared/personaImageTemplates";

interface OrganizationOption {
  id: string;
  name: string;
  code?: string | null;
  company?: { id: string; name: string; code?: string | null } | null;
}

interface CompanyOption {
  id: string;
  name: string;
  code?: string | null;
}

interface PersonaOption {
  id: string;
  mbti: string;
  gender?: string | null;
  images?: PersonaImagesConfig | null;
}

interface OrgSettingsResponse {
  id: string | null;
  organizationId?: string;
  companyId?: string;
  defaultTemplateKey: string | null;
  languageTemplateMap: Record<string, string>;
  personaOverrides: Record<string, OrgPersonaImageOverride>;
  updatedAt: string | null;
}

const LANGUAGE_LABELS: Array<{ code: "ko" | "en" | "ja" | "zh" }> = [
  { code: "ko" },
  { code: "en" },
  { code: "ja" },
  { code: "zh" },
];

export function OrganizationPersonaImageManager() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const languageNames = {
    ko: t("admin.contentManagement.personaImages.korean"),
    en: t("admin.contentManagement.personaImages.english"),
    ja: t("admin.contentManagement.personaImages.japanese"),
    zh: t("admin.contentManagement.personaImages.chinese"),
  };
  const templateLabel = (key: string) => t(`admin.contentManagement.personaImages.templateLabels.${key}`);
  const languageName = (code: string | null) =>
    code && code in languageNames ? languageNames[code as keyof typeof languageNames] : t("admin.contentManagement.personaImages.language");
  const genderName = (gender: "male" | "female") =>
    t(gender === "male" ? "admin.contentManagement.personaImages.male" : "admin.contentManagement.personaImages.female");
  const emotionName = (emotion: string) =>
    t(`admin.personaManager.emotions.${PERSONA_EMOTION_KO_TO_EN[emotion] ?? emotion}`);
  const [scope, setScope] = useState<"company" | "organization">("organization");
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [selectedOrgId, setSelectedOrgId] = useState<string>("");
  const [defaultTemplateKey, setDefaultTemplateKey] = useState<string>("__auto__");
  const [languageTemplateMap, setLanguageTemplateMap] = useState<Record<string, string>>({});
  const [personaOverrides, setPersonaOverrides] = useState<Record<string, OrgPersonaImageOverride>>({});
  const [personaSearch, setPersonaSearch] = useState("");
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>("");
  const [uploadGender, setUploadGender] = useState<"male" | "female">("male");
  const [uploadEmotion, setUploadEmotion] = useState<string>("중립");
  const [isUploading, setIsUploading] = useState(false);
  const [detailLanguage, setDetailLanguage] = useState<string | null>(null);

  const { data: organizations = [], isLoading: isLoadingOrgs } = useLocalizedQuery<OrganizationOption[]>("/api/admin/organizations");

  const { data: companies = [], isLoading: isLoadingCompanies } = useQuery<CompanyOption[]>({
    queryKey: ["/api/admin/persona-image-companies"],
  });

  const { data: personas = [] } = useQuery<PersonaOption[]>({
    queryKey: ["/api/admin/personas"],
  });

  useEffect(() => {
    if (!selectedOrgId && organizations.length > 0) {
      setSelectedOrgId(organizations[0].id);
    }
  }, [organizations, selectedOrgId]);

  useEffect(() => {
    if (!selectedCompanyId && companies.length > 0) {
      setSelectedCompanyId(companies[0].id);
    }
  }, [companies, selectedCompanyId]);

  const selectedOrg = organizations.find((organization) => organization.id === selectedOrgId);
  const selectedCompanyForOrgId = selectedOrg?.company?.id ?? "";
  const selectedScopeId = scope === "company" ? selectedCompanyId : selectedOrgId;
  const settingsQueryKey = scope === "company"
    ? ["/api/admin/companies", selectedCompanyId, "persona-image-settings"]
    : ["/api/admin/organizations", selectedOrgId, "persona-image-settings"];
  const { data: activeSettings, isLoading: isLoadingSettings } = useQuery<OrgSettingsResponse>({
    queryKey: settingsQueryKey,
    queryFn: async () => {
      const base = scope === "company" ? "/api/admin/companies" : "/api/admin/organizations";
      const response = await apiRequest("GET", `${base}/${encodeURIComponent(selectedScopeId)}/persona-image-settings`);
      return response.json();
    },
    enabled: Boolean(selectedScopeId),
  });

  const { data: inheritedCompanySettings } = useQuery<OrgSettingsResponse>({
    queryKey: ["/api/admin/companies", selectedCompanyForOrgId, "persona-image-settings"],
    queryFn: async () => {
      const response = await apiRequest(
        "GET",
        `/api/admin/companies/${encodeURIComponent(selectedCompanyForOrgId)}/persona-image-settings`,
      );
      return response.json();
    },
    enabled: scope === "organization" && Boolean(selectedCompanyForOrgId),
  });

  useEffect(() => {
    if (!activeSettings) return;
    setDefaultTemplateKey(
      activeSettings.defaultTemplateKey ||
      (scope === "organization" ? "__inherit_company__" : "__auto__"),
    );
    setLanguageTemplateMap(activeSettings.languageTemplateMap || {});
    setPersonaOverrides(activeSettings.personaOverrides || {});
  }, [activeSettings, scope]);

  const draftSettings = useMemo(() => {
    const cleanedLanguageMap: Record<string, string> = {};
    for (const [language, templateKey] of Object.entries(languageTemplateMap)) {
      if (templateKey && templateKey !== "__default__") cleanedLanguageMap[language] = templateKey;
    }
    return {
      defaultTemplateKey: defaultTemplateKey === "__auto__" || defaultTemplateKey === "__inherit_company__"
        ? null
        : defaultTemplateKey,
      languageTemplateMap: cleanedLanguageMap,
      personaOverrides,
    };
  }, [defaultTemplateKey, languageTemplateMap, personaOverrides]);
  const previewCompanySettings = scope === "company" ? draftSettings : inheritedCompanySettings;
  const previewOrganizationSettings = scope === "organization" ? draftSettings : null;
  const effectivePreviewSettings = mergeCompanyAndOrganizationPersonaImageSettings(
    previewCompanySettings ?? null,
    previewOrganizationSettings ?? null,
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedScopeId) throw new Error(t(scope === "company"
        ? "admin.contentManagement.personaImages.selectCompanyFirst"
        : "admin.contentManagement.personaImages.selectOrganizationFirst"));
      const cleanedLanguageMap: Record<string, string> = {};
      for (const [lang, tpl] of Object.entries(languageTemplateMap)) {
        if (tpl && tpl !== "__default__") {
          cleanedLanguageMap[lang] = tpl;
        }
      }
      const cleanedOverrides: Record<string, OrgPersonaImageOverride> = {};
      for (const [pid, ov] of Object.entries(personaOverrides)) {
        const hasTemplate = Boolean(ov.templateKey);
        const hasCustom = Boolean(
          ov.customImages?.base ||
          Object.keys(ov.customImages?.male?.expressions || {}).length > 0 ||
          Object.keys(ov.customImages?.female?.expressions || {}).length > 0,
        );
        if (hasTemplate || hasCustom) {
          cleanedOverrides[pid] = {
            ...(hasTemplate ? { templateKey: ov.templateKey } : {}),
            ...(hasCustom ? { customImages: ov.customImages } : {}),
          };
        }
      }

      const base = scope === "company" ? "/api/admin/companies" : "/api/admin/organizations";
      const response = await apiRequest("PUT", `${base}/${encodeURIComponent(selectedScopeId)}/persona-image-settings`, {
          defaultTemplateKey: defaultTemplateKey === "__auto__" || defaultTemplateKey === "__inherit_company__"
            ? null
            : defaultTemplateKey,
          languageTemplateMap: cleanedLanguageMap,
          personaOverrides: cleanedOverrides,
        });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: settingsQueryKey,
      });
      if (scope === "company") {
        queryClient.invalidateQueries({ queryKey: ["/api/admin/companies", selectedCompanyId, "persona-image-settings"] });
      }
      toast({
        title: t("admin.contentManagement.personaImages.saveSuccess"),
        description: t("admin.contentManagement.personaImages.saveDescription", {
          scope: t(scope === "company" ? "admin.contentManagement.personaImages.company" : "admin.contentManagement.personaImages.organization"),
        }),
      });
    },
    onError: (error: any) => {
      toast({
        title: t("admin.contentManagement.personaImages.saveFailed"),
        description: error?.message || t("admin.contentManagement.personaImages.saveError"),
        variant: "destructive",
      });
    },
  });

  const resetOrgMutation = useMutation({
    mutationFn: async () => {
      if (!selectedScopeId) return;
      const base = scope === "company" ? "/api/admin/companies" : "/api/admin/organizations";
      await apiRequest("DELETE", `${base}/${encodeURIComponent(selectedScopeId)}/persona-image-settings`);
    },
    onSuccess: () => {
      setDefaultTemplateKey(scope === "organization" ? "__inherit_company__" : "__auto__");
      setLanguageTemplateMap({});
      setPersonaOverrides({});
      queryClient.invalidateQueries({
        queryKey: settingsQueryKey,
      });
      toast({
        title: t("admin.contentManagement.personaImages.resetSuccess"),
        description: scope === "company"
          ? t("admin.contentManagement.personaImages.resetCompany")
          : t("admin.contentManagement.personaImages.resetOrganization"),
      });
    },
  });

  const filteredPersonas = useMemo(() => {
    const q = personaSearch.trim().toLowerCase();
    if (!q) return personas;
    return personas.filter(
      (p) => p.id.toLowerCase().includes(q) || p.mbti.toLowerCase().includes(q),
    );
  }, [personas, personaSearch]);

  const selectedPersona = useMemo(
    () => personas.find((p) => p.id === selectedPersonaId) ?? filteredPersonas[0] ?? null,
    [personas, filteredPersonas, selectedPersonaId],
  );
  const languagePersonaDetails = useMemo(() => {
    if (!detailLanguage) return [];
    return personas.map((persona) => ({
      persona,
      genders: (["male", "female"] as const).map((gender) => {
        const resolved = resolvePersonaImages({
          personaId: persona.id,
          images: persona.images ?? null,
          gender,
          language: detailLanguage,
          orgSettings: effectivePreviewSettings,
        });
        const emotionImages = Object.entries(PERSONA_EMOTION_KO_TO_EN)
          .map(([label, key]) => ({ label, src: resolved.expressions[key] }))
          .filter((item): item is { label: string; src: string } => Boolean(item.src));
        return {
          gender,
          label: t(gender === "male" ? "admin.contentManagement.personaImages.male" : "admin.contentManagement.personaImages.female"),
          baseImage: resolved.baseImage,
          templateKey: resolved.resolvedTemplateKey,
          emotionImages,
        };
      }),
    }));
  }, [detailLanguage, effectivePreviewSettings, personas]);

  useEffect(() => {
    if (!selectedPersonaId && personas.length > 0) {
      setSelectedPersonaId(personas[0].id);
    }
  }, [personas, selectedPersonaId]);

  const handlePersonaTemplateChange = (personaId: string, value: string) => {
    setPersonaOverrides((prev) => {
      const current = prev[personaId] ?? {};
      const nextTemplateKey = value === "__inherit__" ? null : value;
      return {
        ...prev,
        [personaId]: {
          ...current,
          templateKey: nextTemplateKey,
        },
      };
    });
  };

  const handleClearPersonaOverride = (personaId: string) => {
    setPersonaOverrides((prev) => {
      const next = { ...prev };
      delete next[personaId];
      return next;
    });
  };

  const handleCustomImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selectedScopeId || !selectedPersona) return;
    if (!file.type.startsWith("image/")) {
      toast({
        title: t("admin.contentManagement.personaImages.invalidFile"),
        description: t("admin.contentManagement.personaImages.imagesOnly"),
        variant: "destructive",
      });
      return;
    }

    setIsUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error(t("admin.contentManagement.personaImages.readImageError")));
        reader.readAsDataURL(file);
      });

      const base = scope === "company" ? "/api/admin/companies" : "/api/admin/organizations";
      const response = await apiRequest("POST", `${base}/${encodeURIComponent(selectedScopeId)}/persona-image-settings/upload`, {
          personaId: selectedPersona.id,
          gender: uploadGender,
          emotion: uploadEmotion,
          imageData: base64,
        });
      const data = await response.json();
      const storagePath = data.storagePath;

      setPersonaOverrides((prev) => {
        const current = prev[selectedPersona.id] ?? {};
        const customImages = current.customImages ?? {};
        const genderBucket = customImages[uploadGender] ?? {};
        const expressions = { ...(genderBucket.expressions ?? {}), [uploadEmotion]: storagePath };
        return {
          ...prev,
          [selectedPersona.id]: {
            ...current,
            customImages: {
              ...customImages,
              ...(uploadEmotion === "중립" ? { base: storagePath } : {}),
              [uploadGender]: { expressions },
            },
          },
        };
      });

      toast({
        title: t("admin.contentManagement.personaImages.uploadSuccess"),
        description: t("admin.contentManagement.personaImages.uploadDescription", {
          persona: selectedPersona.mbti,
          gender: t(uploadGender === "male" ? "admin.contentManagement.personaImages.male" : "admin.contentManagement.personaImages.female"),
          emotion: t(`admin.personaManager.emotions.${PERSONA_EMOTION_KO_TO_EN[uploadEmotion] ?? uploadEmotion}`),
        }),
      });
    } catch (error: any) {
      toast({
        title: t("admin.contentManagement.personaImages.uploadFailed"),
        description: error?.message || t("admin.contentManagement.personaImages.uploadImageFailed"),
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const overrideCount = Object.keys(personaOverrides).length;

  return (
    <div className="space-y-6" data-testid="organization-persona-image-manager">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Globe2 className="h-5 w-5 text-blue-600" />
              {t(scope === "company" ? "admin.contentManagement.personaImages.companyTitle" : "admin.contentManagement.personaImages.organizationTitle")}
            </CardTitle>
            <CardDescription>
              {t("admin.contentManagement.personaImages.description")}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!selectedScopeId || resetOrgMutation.isPending}
              onClick={() => resetOrgMutation.mutate()}
              data-testid="button-reset-org-image-settings"
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              {t("admin.contentManagement.personaImages.restoreDefaults")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!selectedScopeId || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              data-testid="button-save-org-image-settings"
            >
              <Save className="mr-1.5 h-4 w-4" />
              {saveMutation.isPending ? t("admin.contentManagement.personaImages.saving") : t("admin.contentManagement.personaImages.saveSettings")}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">{t("admin.contentManagement.personaImages.scope")}</label>
              <Select
                value={scope}
                onValueChange={(value: "company" | "organization") => setScope(value)}
              >
                <SelectTrigger data-testid="select-persona-image-scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="company" disabled={companies.length === 0}>{t("admin.contentManagement.personaImages.company")}</SelectItem>
                  <SelectItem value="organization">{t("admin.contentManagement.personaImages.organization")}</SelectItem>
                </SelectContent>
              </Select>
              {scope === "company" && companies.length === 0 && (
                <p className="text-xs text-amber-700">{t("admin.contentManagement.personaImages.permission")}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-slate-500" />
                {t(scope === "company" ? "admin.contentManagement.personaImages.targetCompany" : "admin.contentManagement.personaImages.targetOrganization")}
              </label>
              {scope === "company" ? (
                <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId} disabled={isLoadingCompanies}>
                  <SelectTrigger data-testid="select-persona-image-company">
                    <SelectValue placeholder={t("admin.contentManagement.personaImages.selectCompany")} />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map((company) => (
                      <SelectItem key={company.id} value={company.id}>
                        {company.name} {company.code ? `(${company.code})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Select value={selectedOrgId} onValueChange={setSelectedOrgId} disabled={isLoadingOrgs}>
                  <SelectTrigger data-testid="select-org-image-organization">
                    <SelectValue placeholder={t("admin.contentManagement.personaImages.selectOrganization")} />
                  </SelectTrigger>
                  <SelectContent>
                    {organizations.map((org) => (
                      <SelectItem key={org.id} value={org.id}>
                        {org.name} {org.company?.name ? `· ${org.company.name}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">
                {t(scope === "company" ? "admin.contentManagement.personaImages.companyTemplate" : "admin.contentManagement.personaImages.organizationTemplate")}
              </label>
              <Select
                value={defaultTemplateKey}
                onValueChange={setDefaultTemplateKey}
                disabled={!selectedScopeId || isLoadingSettings}
              >
                <SelectTrigger data-testid="select-org-default-template">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {scope === "company" ? (
                    <SelectItem value="__auto__">{t("admin.contentManagement.personaImages.autoByLanguage")}</SelectItem>
                  ) : (
                    <SelectItem value="__inherit_company__">{t("admin.contentManagement.personaImages.inheritCompanyAuto")}</SelectItem>
                  )}
                  {BUILTIN_PERSONA_IMAGE_TEMPLATES.map((tpl) => (
                    <SelectItem key={tpl.key} value={tpl.key}>
                      {templateLabel(tpl.key)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-slate-500">
                {scope === "company"
                  ? t("admin.contentManagement.personaImages.companyRule")
                  : t("admin.contentManagement.personaImages.organizationRule")}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-800">{t("admin.contentManagement.personaImages.languageMapping")}</h4>
              <p className="text-xs text-slate-500">
                {t("admin.contentManagement.personaImages.languageMappingDescription")}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {LANGUAGE_LABELS.map((lang) => (
                <div key={lang.code} className="space-y-1">
                  <span className="text-xs font-medium text-slate-600">{languageNames[lang.code]}</span>
                  <Select
                    value={languageTemplateMap[lang.code] || "__default__"}
                    onValueChange={(value) =>
                      setLanguageTemplateMap((prev) => ({
                        ...prev,
                        [lang.code]: value,
                      }))
                    }
                      disabled={!selectedScopeId || isLoadingSettings}
                  >
                    <SelectTrigger data-testid={`select-lang-template-${lang.code}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">
                        {t(scope === "company" ? "admin.contentManagement.personaImages.inheritDefault" : "admin.contentManagement.personaImages.inheritCompany")}
                      </SelectItem>
                      {BUILTIN_PERSONA_IMAGE_TEMPLATES.map((tpl) => (
                        <SelectItem key={tpl.key} value={tpl.key}>
                          {templateLabel(tpl.key)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <h5 className="text-xs font-semibold text-slate-700">{t("admin.contentManagement.personaImages.languagePreview")}</h5>
                <span className="text-[11px] text-slate-500">
                  {t("admin.contentManagement.personaImages.previewCount", { count: Math.min(personas.length, 4) })}
                </span>
              </div>
              {personas.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {LANGUAGE_LABELS.map((lang) => {
                    const personaPreviews = personas.slice(0, 4).map((persona) => ({
                      persona,
                      genders: (["male", "female"] as const).map((gender) => ({
                        gender,
                        resolved: resolvePersonaImages({
                          personaId: persona.id,
                          images: persona.images ?? null,
                          gender,
                          language: lang.code,
                          orgSettings: effectivePreviewSettings,
                        }),
                      })),
                    }));
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => setDetailLanguage(lang.code)}
                        aria-label={t("admin.contentManagement.personaImages.languageDetails", { language: languageNames[lang.code] })}
                        data-testid={`button-preview-language-${lang.code}`}
                        className="group min-w-0 rounded-md border border-slate-200 bg-white p-2.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                      >
                        <span className="mb-2 flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-semibold text-slate-800">{languageNames[lang.code]}</span>
                          <span className="shrink-0 text-[10px] font-medium text-blue-700 group-hover:underline">{t("admin.contentManagement.personaImages.viewAll")}</span>
                        </span>
                        <span className="grid grid-cols-2 gap-1.5">
                          {personaPreviews.map(({ persona, genders }) => (
                            <span key={persona.id} className="flex min-w-0 items-center gap-1.5 rounded bg-slate-50 p-1">
                              <span className="flex shrink-0 -space-x-1.5">
                                {genders.map(({ gender, resolved }) => (
                                  <span
                                    key={gender}
                                    className="flex h-7 w-7 items-center justify-center overflow-hidden rounded border border-white bg-slate-200 text-[8px] text-slate-500 shadow-sm"
                                  >
                                    {resolved.baseImage ? (
                                      <img
                                        src={toMediaUrl(resolved.baseImage)}
                                        alt={t("admin.contentManagement.personaImages.openOriginal", { persona: persona.mbti, gender: t(gender === "male" ? "admin.contentManagement.personaImages.male" : "admin.contentManagement.personaImages.female") })}
                                        className="h-full w-full object-cover"
                                      />
                                    ) : t("admin.contentManagement.personaImages.none")}
                                  </span>
                                ))}
                              </span>
                              <span className="truncate text-[9px] font-medium text-slate-600">{persona.mbti}</span>
                            </span>
                          ))}
                        </span>
                        <span className="mt-1.5 block truncate text-[10px] text-slate-500">
                          {t("admin.contentManagement.personaImages.personasPreviewCount", { count: personaPreviews.length })}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-md border border-dashed border-slate-300 bg-white px-3 py-5 text-center text-xs text-slate-500">
                  {t("admin.contentManagement.personaImages.noPreviewPersona")}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ImageIcon className="h-5 w-5 text-blue-600" />
                {t("admin.contentManagement.personaImages.customizePersonas")}
              </CardTitle>
              <CardDescription>
                {t("admin.contentManagement.personaImages.customDescription", { scope: t(scope === "company" ? "admin.contentManagement.personaImages.company" : "admin.contentManagement.personaImages.organization") })}
              </CardDescription>
            </div>
            <Badge variant="secondary">{t("admin.contentManagement.personaImages.overrideCount", { count: overrideCount })}</Badge>
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={personaSearch}
                  onChange={(e) => setPersonaSearch(e.target.value)}
                  placeholder={t("admin.contentManagement.personaImages.searchPersona")}
                  className="pl-8"
                  data-testid="input-org-persona-search"
                />
              </div>
              <div className="max-h-96 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-1.5">
                {filteredPersonas.map((persona) => {
                  const hasOverride = Boolean(personaOverrides[persona.id]);
                  const active = selectedPersona?.id === persona.id;
                  return (
                    <button
                      key={persona.id}
                      type="button"
                      onClick={() => setSelectedPersonaId(persona.id)}
                      data-testid={`button-select-org-persona-${persona.id}`}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                        active ? "bg-blue-50 text-blue-900 font-medium" : "hover:bg-slate-50 text-slate-700"
                      }`}
                    >
                      <span className="truncate">
                        <span className="font-semibold">{persona.mbti}</span> · {persona.id}
                      </span>
                      {hasOverride && (
                        <Badge variant="outline" className="ml-2 shrink-0 border-blue-300 bg-blue-100 text-[10px] text-blue-800">
                          {t("admin.contentManagement.personaImages.custom")}
                        </Badge>
                      )}
                    </button>
                  );
                })}
                {filteredPersonas.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-400">{t("admin.contentManagement.personaImages.noMatchingPersona")}</p>
                )}
              </div>
            </div>

            {selectedPersona ? (
              <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-base font-semibold text-slate-900">
                      {selectedPersona.mbti} · {selectedPersona.id}
                    </h4>
                    <p className="text-xs text-slate-500">
                      {t("admin.contentManagement.personaImages.priority", {
                        path: scope === "organization"
                          ? `${t("admin.contentManagement.personaImages.priorityOrganization")} ${t("admin.contentManagement.personaImages.personaTemplateDefault")}`
                          : `${t("admin.contentManagement.personaImages.priorityCompany")} ${t("admin.contentManagement.personaImages.personaTemplateDefault")}`,
                      })}
                    </p>
                  </div>
                  {personaOverrides[selectedPersona.id] && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleClearPersonaOverride(selectedPersona.id)}
                      data-testid="button-clear-persona-override"
                    >
                      <RotateCcw className="mr-1 h-3.5 w-3.5" />
                      {t("admin.contentManagement.personaImages.clearPersona")}
                    </Button>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">{t("admin.contentManagement.personaImages.individualTemplate")}</label>
                    <Select
                      value={personaOverrides[selectedPersona.id]?.templateKey || "__inherit__"}
                      onValueChange={(value) => handlePersonaTemplateChange(selectedPersona.id, value)}
                    >
                      <SelectTrigger data-testid="select-persona-override-template">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__inherit__">{t(scope === "company" ? "admin.contentManagement.personaImages.companyPolicy" : "admin.contentManagement.personaImages.parentSettings")}</SelectItem>
                        {BUILTIN_PERSONA_IMAGE_TEMPLATES.map((tpl) => (
                          <SelectItem key={tpl.key} value={tpl.key}>
                            {templateLabel(tpl.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">{t("admin.contentManagement.personaImages.previewGender")}</label>
                    <div className="flex items-center gap-3">
                      {(["male", "female"] as const).map((g) => {
                        const resolved = resolvePersonaImages({
                          personaId: selectedPersona.id,
                          images: selectedPersona.images ?? null,
                          gender: g,
                          language: "ko",
                          orgSettings: effectivePreviewSettings,
                        });
                        return (
                          <div key={g} className="flex items-center gap-2 rounded-md border border-slate-200 p-1.5">
                            <div className="h-12 w-12 overflow-hidden rounded bg-slate-100 flex items-center justify-center">
                              {resolved.baseImage ? (
                                <img
                                  src={toMediaUrl(resolved.baseImage)}
                                  alt={t("admin.contentManagement.personaImages.openOriginal", { persona: selectedPersona.id, gender: genderName(g) })}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className="text-[10px] text-slate-400">{t("admin.contentManagement.personaImages.none")}</span>
                              )}
                            </div>
                            <div className="text-[11px] leading-tight">
                              <div className="font-medium text-slate-700">{genderName(g)}</div>
                              <div className="text-slate-500">{templateLabel(resolved.resolvedTemplateKey)}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 space-y-3">
                  <div className="text-xs font-semibold text-slate-700">
                    {t(scope === "company" ? "admin.contentManagement.personaImages.companyCustomUpload" : "admin.contentManagement.personaImages.organizationCustomUpload")}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={uploadGender} onValueChange={(v: "male" | "female") => setUploadGender(v)}>
                      <SelectTrigger className="w-28" data-testid="select-org-upload-gender">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="male">{genderName("male")}</SelectItem>
                        <SelectItem value="female">{genderName("female")}</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select value={uploadEmotion} onValueChange={setUploadEmotion}>
                      <SelectTrigger className="w-32" data-testid="select-org-upload-emotion">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PERSONA_EMOTION_KO_KEYS.map((emo) => (
                          <SelectItem key={emo} value={emo}>
                            {emotionName(emo)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{isUploading ? t("admin.contentManagement.personaImages.uploadingImage") : t("admin.contentManagement.personaImages.chooseImage")}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={isUploading || !selectedScopeId}
                        onChange={handleCustomImageUpload}
                        data-testid="input-org-custom-image-file"
                      />
                    </label>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-300 p-8 text-sm text-slate-400">
                {t("admin.contentManagement.personaImages.noPersonaSelected")}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(detailLanguage)}
        onOpenChange={(open) => {
          if (!open) setDetailLanguage(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("admin.contentManagement.personaImages.languageDetails", { language: languageName(detailLanguage), code: detailLanguage ?? "" })}
            </DialogTitle>
            <DialogDescription>
              {t("admin.contentManagement.personaImages.languageDetailDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-800">{t("admin.contentManagement.personaImages.allPortraits")}</h3>
                <span className="text-[11px] text-slate-500">{languagePersonaDetails.length}</span>
              </div>
              {languagePersonaDetails.length > 0 ? (
                <div className="max-h-[46dvh] space-y-2 overflow-y-auto pr-1">
                  {languagePersonaDetails.map(({ persona, genders }) => (
                    <article key={persona.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-slate-800">{persona.mbti} · {persona.id}</h4>
                        {selectedPersona?.id === persona.id && <Badge variant="secondary" className="text-[10px]">{t("admin.contentManagement.personaImages.portraitDetailsTarget")}</Badge>}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {genders.map((genderDetail) => (
                          <div key={genderDetail.gender} className="flex min-w-0 items-center gap-2 rounded-md border border-slate-200 bg-white p-2">
                            {genderDetail.baseImage ? (
                              <a
                                href={toMediaUrl(genderDetail.baseImage)}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={t("admin.contentManagement.personaImages.openOriginal", { persona: persona.mbti, gender: genderDetail.label })}
                                className="h-16 w-16 shrink-0 overflow-hidden rounded border border-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                              >
                                <img
                                  src={toMediaUrl(genderDetail.baseImage)}
                                  alt={t("admin.contentManagement.personaImages.openOriginal", { persona: persona.mbti, gender: genderDetail.label })}
                                  className="h-full w-full object-cover"
                                />
                              </a>
                            ) : (
                              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-[10px] text-slate-400">
                                {t("admin.contentManagement.personaImages.imageUnavailable")}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-700">{genderDetail.label}</p>
                              <p className="truncate font-mono text-[10px] text-slate-500">{genderDetail.templateKey}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="rounded-md border border-dashed border-slate-300 px-3 py-8 text-center text-xs text-slate-500">
                  {t("admin.contentManagement.personaImages.noPersonasToShow")}
                </p>
              )}
            </section>

            {selectedPersona && (
              <section className="space-y-2 border-t border-slate-200 pt-3">
                <h3 className="text-sm font-semibold text-slate-800">
                  {t("admin.contentManagement.personaImages.emotionDetails", { persona: selectedPersona.mbti })}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(languagePersonaDetails.find(({ persona }) => persona.id === selectedPersona.id)?.genders ?? []).map((genderDetail) => {
                    const emotionImages = genderDetail.emotionImages.filter((image) => image.label !== "중립");
                    return (
                      <section key={`expressions-${genderDetail.gender}`} className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-semibold text-slate-700">{genderDetail.label}</h4>
                          <Badge variant="outline" className="font-mono text-[10px]">{genderDetail.templateKey}</Badge>
                        </div>
                        {emotionImages.length > 0 ? (
                          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {emotionImages.map((image) => (
                              <a
                                key={`${genderDetail.gender}-${image.label}-${image.src}`}
                                href={toMediaUrl(image.src)}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={t("admin.contentManagement.personaImages.openOriginal", { persona: emotionName(image.label), gender: genderDetail.label })}
                                className="group overflow-hidden rounded-md border border-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                              >
                                <div className="aspect-square overflow-hidden bg-slate-100">
                                  <img
                                    src={toMediaUrl(image.src)}
                                    alt={t("admin.contentManagement.personaImages.openOriginal", { persona: emotionName(image.label), gender: genderDetail.label })}
                                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                                  />
                                </div>
                                <span className="block truncate px-1.5 py-1 text-[10px] text-slate-600">{emotionName(image.label)}</span>
                              </a>
                            ))}
                          </div>
                        ) : (
                          <p className="rounded-md border border-dashed border-slate-300 px-3 py-5 text-center text-xs text-slate-500">
                            {t("admin.contentManagement.personaImages.noExpressionImages")}
                          </p>
                        )}
                      </section>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
