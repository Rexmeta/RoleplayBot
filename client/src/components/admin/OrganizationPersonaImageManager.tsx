import React, { useEffect, useMemo, useState } from "react";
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
  BUILTIN_PERSONA_IMAGE_TEMPLATES,
  PERSONA_EMOTION_KO_KEYS,
  resolvePersonaImages,
  type OrgPersonaImageOverride,
  type PersonaImagesConfig,
} from "@shared/personaImageTemplates";

interface OrganizationOption {
  id: string;
  name: string;
  code?: string | null;
  companyName?: string;
}

interface PersonaOption {
  id: string;
  mbti: string;
  gender?: string | null;
  images?: PersonaImagesConfig | null;
}

interface OrgSettingsResponse {
  id: string | null;
  organizationId: string;
  defaultTemplateKey: string | null;
  languageTemplateMap: Record<string, string>;
  personaOverrides: Record<string, OrgPersonaImageOverride>;
  updatedAt: string | null;
}

const LANGUAGE_LABELS: Array<{ code: "ko" | "en" | "ja" | "zh"; label: string }> = [
  { code: "ko", label: "한국어 (ko)" },
  { code: "en", label: "영어 (en)" },
  { code: "ja", label: "일본어 (ja)" },
  { code: "zh", label: "중국어 (zh)" },
];

export function OrganizationPersonaImageManager() {
  const { toast } = useToast();
  const [selectedOrgId, setSelectedOrgId] = useState<string>("");
  const [defaultTemplateKey, setDefaultTemplateKey] = useState<string>("__auto__");
  const [languageTemplateMap, setLanguageTemplateMap] = useState<Record<string, string>>({});
  const [personaOverrides, setPersonaOverrides] = useState<Record<string, OrgPersonaImageOverride>>({});
  const [personaSearch, setPersonaSearch] = useState("");
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>("");
  const [uploadGender, setUploadGender] = useState<"male" | "female">("male");
  const [uploadEmotion, setUploadEmotion] = useState<string>("중립");
  const [isUploading, setIsUploading] = useState(false);

  const { data: organizations = [], isLoading: isLoadingOrgs } = useQuery<OrganizationOption[]>({
    queryKey: ["/api/admin/organizations"],
  });

  const { data: personas = [] } = useQuery<PersonaOption[]>({
    queryKey: ["/api/admin/personas"],
  });

  useEffect(() => {
    if (!selectedOrgId && organizations.length > 0) {
      setSelectedOrgId(organizations[0].id);
    }
  }, [organizations, selectedOrgId]);

  const { data: orgSettings, isLoading: isLoadingSettings } = useQuery<OrgSettingsResponse>({
    queryKey: ["/api/admin/organizations", selectedOrgId, "persona-image-settings"],
    queryFn: async () => {
      const response = await apiRequest(
        "GET",
        `/api/admin/organizations/${encodeURIComponent(selectedOrgId)}/persona-image-settings`,
      );
      return response.json();
    },
    enabled: Boolean(selectedOrgId),
  });

  useEffect(() => {
    if (!orgSettings) return;
    setDefaultTemplateKey(orgSettings.defaultTemplateKey || "__auto__");
    setLanguageTemplateMap(orgSettings.languageTemplateMap || {});
    setPersonaOverrides(orgSettings.personaOverrides || {});
  }, [orgSettings]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selectedOrgId) throw new Error("조직을 선택해 주세요.");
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

      const response = await apiRequest(
        "PUT",
        `/api/admin/organizations/${encodeURIComponent(selectedOrgId)}/persona-image-settings`,
        {
          defaultTemplateKey: defaultTemplateKey === "__auto__" ? null : defaultTemplateKey,
          languageTemplateMap: cleanedLanguageMap,
          personaOverrides: cleanedOverrides,
        },
      );
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/admin/organizations", selectedOrgId, "persona-image-settings"],
      });
      toast({
        title: "저장 완료",
        description: "조직별 페르소나 템플릿 설정을 저장했습니다.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "저장 실패",
        description: error?.message || "설정을 저장하는 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const resetOrgMutation = useMutation({
    mutationFn: async () => {
      if (!selectedOrgId) return;
      await apiRequest(
        "DELETE",
        `/api/admin/organizations/${encodeURIComponent(selectedOrgId)}/persona-image-settings`,
      );
    },
    onSuccess: () => {
      setDefaultTemplateKey("__auto__");
      setLanguageTemplateMap({});
      setPersonaOverrides({});
      queryClient.invalidateQueries({
        queryKey: ["/api/admin/organizations", selectedOrgId, "persona-image-settings"],
      });
      toast({
        title: "초기화 완료",
        description: "페르소나 템플릿 설정을 기본값(사용자 언어별 자동 적용)으로 되돌렸습니다.",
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
    if (!file || !selectedOrgId || !selectedPersona) return;
    if (!file.type.startsWith("image/")) {
      toast({
        title: "잘못된 파일 형식",
        description: "이미지 파일만 업로드할 수 있습니다.",
        variant: "destructive",
      });
      return;
    }

    setIsUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
        reader.readAsDataURL(file);
      });

      const response = await apiRequest(
        "POST",
        `/api/admin/organizations/${encodeURIComponent(selectedOrgId)}/persona-image-settings/upload`,
        {
          personaId: selectedPersona.id,
          gender: uploadGender,
          emotion: uploadEmotion,
          imageData: base64,
        },
      );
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
        title: "커스텀 이미지 업로드 완료",
        description: `${selectedPersona.mbti} (${uploadGender === "male" ? "남성" : "여성"} · ${uploadEmotion}) 이미지를 반영했습니다. 저장 버튼을 눌러 확정하세요.`,
      });
    } catch (error: any) {
      toast({
        title: "업로드 실패",
        description: error?.message || "이미지를 업로드하지 못했습니다.",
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
              조직별 페르소나 템플릿 설정
            </CardTitle>
            <CardDescription>
              언어·지역별 페르소나 템플릿(한국어, 영어 다인종, 일본어, 중국어)을 조직 단위로 지정하고, 특정 페르소나는 원하는 이미지로 개별 교체할 수 있습니다.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!selectedOrgId || resetOrgMutation.isPending}
              onClick={() => resetOrgMutation.mutate()}
              data-testid="button-reset-org-image-settings"
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              기본값 복원
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!selectedOrgId || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              data-testid="button-save-org-image-settings"
            >
              <Save className="mr-1.5 h-4 w-4" />
              {saveMutation.isPending ? "저장 중..." : "설정 저장"}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-slate-500" />
                대상 조직
              </label>
              <Select value={selectedOrgId} onValueChange={setSelectedOrgId} disabled={isLoadingOrgs}>
                <SelectTrigger data-testid="select-org-image-organization">
                  <SelectValue placeholder="조직을 선택하세요" />
                </SelectTrigger>
                <SelectContent>
                  {organizations.map((org) => (
                    <SelectItem key={org.id} value={org.id}>
                      {org.name} {org.code ? `(${org.code})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-slate-700">조직 기본 페르소나 템플릿</label>
              <Select
                value={defaultTemplateKey}
                onValueChange={setDefaultTemplateKey}
                disabled={!selectedOrgId || isLoadingSettings}
              >
                <SelectTrigger data-testid="select-org-default-template">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__auto__">사용자 언어에 맞춰 자동 적용 (권장)</SelectItem>
                  {BUILTIN_PERSONA_IMAGE_TEMPLATES.map((tpl) => (
                    <SelectItem key={tpl.key} value={tpl.key}>
                      {tpl.labelKo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-slate-500">
                자동 적용을 선택하면 한국어는 한국인, 영어는 다양한 인종, 일본어·중국어는 각 지역 템플릿 이미지가 표시됩니다.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-800">언어별 템플릿 매핑 (선택)</h4>
              <p className="text-xs text-slate-500">
                특정 언어를 선택한 학습자에게 다른 언어·지역 템플릿을 연결하고 싶을 때 지정합니다.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {LANGUAGE_LABELS.map((lang) => (
                <div key={lang.code} className="space-y-1">
                  <span className="text-xs font-medium text-slate-600">{lang.label}</span>
                  <Select
                    value={languageTemplateMap[lang.code] || "__default__"}
                    onValueChange={(value) =>
                      setLanguageTemplateMap((prev) => ({
                        ...prev,
                        [lang.code]: value,
                      }))
                    }
                    disabled={!selectedOrgId || isLoadingSettings}
                  >
                    <SelectTrigger data-testid={`select-lang-template-${lang.code}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">기본 규칙 따름</SelectItem>
                      {BUILTIN_PERSONA_IMAGE_TEMPLATES.map((tpl) => (
                        <SelectItem key={tpl.key} value={tpl.key}>
                          {tpl.labelKo}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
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
                페르소나별 세부 이미지 커스터마이징
              </CardTitle>
              <CardDescription>
                특정 페르소나만 다른 템플릿을 적용하거나 조직 전용 커스텀 이미지를 업로드해 교체합니다.
              </CardDescription>
            </div>
            <Badge variant="secondary">개별 설정 {overrideCount}개</Badge>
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
                  placeholder="페르소나 검색..."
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
                          커스텀
                        </Badge>
                      )}
                    </button>
                  );
                })}
                {filteredPersonas.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-400">일치하는 페르소나가 없습니다.</p>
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
                      우선순위: 커스텀 업로드 이미지 → 페르소나 지정 템플릿 → 조직 기본/언어 템플릿 → 기본(한국어)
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
                      이 페르소나 초기화
                    </Button>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">개별 템플릿 지정</label>
                    <Select
                      value={personaOverrides[selectedPersona.id]?.templateKey || "__inherit__"}
                      onValueChange={(value) => handlePersonaTemplateChange(selectedPersona.id, value)}
                    >
                      <SelectTrigger data-testid="select-persona-override-template">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__inherit__">조직 기본 정책 따름</SelectItem>
                        {BUILTIN_PERSONA_IMAGE_TEMPLATES.map((tpl) => (
                          <SelectItem key={tpl.key} value={tpl.key}>
                            {tpl.labelKo}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700">미리보기 (남성 / 여성)</label>
                    <div className="flex items-center gap-3">
                      {(["male", "female"] as const).map((g) => {
                        const resolved = resolvePersonaImages({
                          personaId: selectedPersona.id,
                          images: selectedPersona.images ?? null,
                          gender: g,
                          language: "ko",
                          orgSettings: {
                            defaultTemplateKey: defaultTemplateKey === "__auto__" ? null : defaultTemplateKey,
                            languageTemplateMap,
                            personaOverrides,
                          },
                        });
                        return (
                          <div key={g} className="flex items-center gap-2 rounded-md border border-slate-200 p-1.5">
                            <div className="h-12 w-12 overflow-hidden rounded bg-slate-100 flex items-center justify-center">
                              {resolved.baseImage ? (
                                <img
                                  src={toMediaUrl(resolved.baseImage)}
                                  alt={`${selectedPersona.id}-${g}`}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className="text-[10px] text-slate-400">없음</span>
                              )}
                            </div>
                            <div className="text-[11px] leading-tight">
                              <div className="font-medium text-slate-700">{g === "male" ? "남성" : "여성"}</div>
                              <div className="text-slate-500">{resolved.resolvedTemplateKey}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 space-y-3">
                  <div className="text-xs font-semibold text-slate-700">조직 전용 커스텀 이미지 업로드</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={uploadGender} onValueChange={(v: "male" | "female") => setUploadGender(v)}>
                      <SelectTrigger className="w-28" data-testid="select-org-upload-gender">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="male">남성</SelectItem>
                        <SelectItem value="female">여성</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select value={uploadEmotion} onValueChange={setUploadEmotion}>
                      <SelectTrigger className="w-32" data-testid="select-org-upload-emotion">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PERSONA_EMOTION_KO_KEYS.map((emo) => (
                          <SelectItem key={emo} value={emo}>
                            {emo}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{isUploading ? "업로드 중..." : "이미지 선택"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={isUploading || !selectedOrgId}
                        onChange={handleCustomImageUpload}
                        data-testid="input-org-custom-image-file"
                      />
                    </label>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-300 p-8 text-sm text-slate-400">
                페르소나를 선택해 세부 이미지를 설정하세요.
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
