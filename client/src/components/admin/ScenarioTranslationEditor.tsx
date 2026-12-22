import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useDefaultSourceLocale } from '@/lib/localeUtils';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AutoResizeTextarea } from '@/components/ui/auto-resize-textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { Loader2, Languages, CheckCircle, AlertCircle, Bot, Save, Trash2, Plus, X, Star } from 'lucide-react';
import { SupportedLanguage } from '@shared/schema';

// 시나리오별 페르소나 컨텍스트 번역 타입
interface PersonaContextTranslation {
  personaId: string;
  position?: string;
  department?: string;
  role?: string;
  stance?: string;
  goal?: string;
  tradeoff?: string;
}

interface ScenarioTranslation {
  id: number;
  scenarioId: string;
  locale: string;
  title: string;
  description: string | null;
  situation: string | null;
  timeline: string | null;
  stakes: string | null;
  playerRole: string | null;
  objectives: string[] | null;
  skills: string[] | null;
  successCriteriaOptimal: string | null;
  successCriteriaGood: string | null;
  successCriteriaAcceptable: string | null;
  successCriteriaFailure: string | null;
  personaContexts: PersonaContextTranslation[] | null;
  isMachineTranslated: boolean;
  isReviewed: boolean;
}

interface ScenarioContext {
  situation?: string;
  timeline?: string;
  stakes?: string;
  playerRole?: string;
}

interface ScenarioSuccessCriteria {
  optimal?: string;
  good?: string;
  acceptable?: string;
  failure?: string;
}

// 시나리오에 포함된 페르소나 정보
interface ScenarioPersonaInfo {
  id: string;
  name: string;
  position?: string;
  department?: string;
  role?: string;
  stance?: string;
  goal?: string;
  tradeoff?: string;
}

interface ScenarioTranslationEditorProps {
  scenarioId: string;
  scenarioTitle: string;
  scenarioDescription: string;
  scenarioContext?: ScenarioContext;
  scenarioObjectives?: string[];
  scenarioSkills?: string[];
  scenarioSuccessCriteria?: ScenarioSuccessCriteria;
  scenarioPersonas?: ScenarioPersonaInfo[];
  sourceLocale?: string;
}

export function ScenarioTranslationEditor({ 
  scenarioId, 
  scenarioTitle, 
  scenarioDescription,
  scenarioContext = {},
  scenarioObjectives = [],
  scenarioSkills = [],
  scenarioSuccessCriteria = {},
  scenarioPersonas = [],
  sourceLocale: sourceLocaleProp
}: ScenarioTranslationEditorProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const defaultSourceLocale = useDefaultSourceLocale();
  const sourceLocale = sourceLocaleProp ?? defaultSourceLocale;
  const [activeTab, setActiveTab] = useState<string>('');
  const [translationData, setTranslationData] = useState<Record<string, Partial<ScenarioTranslation>>>({});
  const [isGenerating, setIsGenerating] = useState<string | null>(null);

  const { data: languages = [], isLoading: languagesLoading } = useQuery<SupportedLanguage[]>({
    queryKey: ['/api/languages'],
  });

  const { data: translations = [], isLoading: translationsLoading } = useQuery<ScenarioTranslation[]>({
    queryKey: ['/api/scenarios', scenarioId, 'translations'],
    enabled: !!scenarioId,
  });

  useEffect(() => {
    if (languages.length > 0 && !activeTab) {
      const targetLanguages = languages.filter(l => l.code !== sourceLocale);
      if (targetLanguages.length > 0) {
        setActiveTab(targetLanguages[0].code);
      } else if (languages.length > 0) {
        setActiveTab(sourceLocale);
      }
    }
  }, [languages, activeTab, sourceLocale]);

  useEffect(() => {
    if (translations.length > 0) {
      const data: Record<string, Partial<ScenarioTranslation>> = {};
      translations.forEach(t => {
        data[t.locale] = t;
      });
      setTranslationData(data);
    }
  }, [translations]);

  const saveMutation = useMutation({
    mutationFn: async ({ locale, data }: { locale: string; data: Partial<ScenarioTranslation> }) => {
      const res = await apiRequest('PUT', `/api/admin/scenarios/${scenarioId}/translations/${locale}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/scenarios', scenarioId, 'translations'] });
      toast({ title: t("admin.contentManagement.scenario.translationEditor.saved"), description: t("admin.contentManagement.scenario.translationEditor.savedDescription") });
    },
    onError: (error: Error) => {
      toast({ title: t("admin.contentManagement.scenario.translationEditor.saveFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async (locale: string) => {
      const res = await apiRequest('POST', `/api/admin/scenarios/${scenarioId}/translations/${locale}/review`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/scenarios', scenarioId, 'translations'] });
      toast({ title: t("admin.contentManagement.scenario.translationEditor.reviewed"), description: t("admin.contentManagement.scenario.translationEditor.reviewedDescription") });
    },
    onError: (error: Error) => {
      toast({ title: t("admin.contentManagement.scenario.translationEditor.reviewFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (locale: string) => {
      const res = await apiRequest('DELETE', `/api/admin/scenarios/${scenarioId}/translations/${locale}`);
      return res.json();
    },
    onSuccess: (_, locale) => {
      queryClient.invalidateQueries({ queryKey: ['/api/scenarios', scenarioId, 'translations'] });
      setTranslationData(prev => {
        const newData = { ...prev };
        delete newData[locale];
        return newData;
      });
      toast({ title: t("admin.contentManagement.scenario.translationEditor.deleted"), description: t("admin.contentManagement.scenario.translationEditor.deletedDescription") });
    },
    onError: (error: Error) => {
      toast({ title: t("admin.contentManagement.scenario.translationEditor.deleteFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    },
  });

  const handleGenerateTranslation = async (locale: string) => {
    setIsGenerating(locale);
    try {
      const res = await apiRequest('POST', `/api/admin/scenarios/${scenarioId}/generate-translation`, {
        targetLocale: locale,
      });
      const data = await res.json();
      
      if (data.success && data.translation) {
        setTranslationData(prev => ({
          ...prev,
          [locale]: {
            ...prev[locale],
            ...data.translation,
            isMachineTranslated: true,
            isReviewed: false,
          },
        }));
        toast({ title: t("admin.contentManagement.scenario.translationEditor.aiGenerated"), description: t("admin.contentManagement.scenario.translationEditor.aiGeneratedDescription", { locale }) });
      } else {
        throw new Error(t("admin.contentManagement.scenario.translationEditor.aiGenerationFailed"));
      }
    } catch (error: any) {
      toast({ title: t("admin.contentManagement.scenario.translationEditor.aiGenerationFailed"), description: t("admin.contentManagement.common.requestFailed"), variant: 'destructive' });
    } finally {
      setIsGenerating(null);
    }
  };

  const handleSave = (locale: string) => {
    const data = translationData[locale];
    if (data) {
      saveMutation.mutate({ locale, data });
    }
  };

  const handleFieldChange = (locale: string, field: string, value: string) => {
    setTranslationData(prev => ({
      ...prev,
      [locale]: {
        ...prev[locale],
        [field]: value,
      },
    }));
  };

  const handleObjectiveChange = (locale: string, index: number, value: string) => {
    setTranslationData(prev => {
      const current = prev[locale]?.objectives || [];
      const newObjectives = [...current];
      newObjectives[index] = value;
      return {
        ...prev,
        [locale]: {
          ...prev[locale],
          objectives: newObjectives,
        },
      };
    });
  };

  const handleAddObjective = (locale: string) => {
    setTranslationData(prev => {
      const current = prev[locale]?.objectives || [];
      return {
        ...prev,
        [locale]: {
          ...prev[locale],
          objectives: [...current, ''],
        },
      };
    });
  };

  const handleRemoveObjective = (locale: string, index: number) => {
    setTranslationData(prev => {
      const current = prev[locale]?.objectives || [];
      return {
        ...prev,
        [locale]: {
          ...prev[locale],
          objectives: current.filter((_, i) => i !== index),
        },
      };
    });
  };

  // Skills (핵심역량) 핸들러
  const handleSkillChange = (locale: string, index: number, value: string) => {
    setTranslationData(prev => {
      const current = prev[locale]?.skills || [];
      const newSkills = [...current];
      newSkills[index] = value;
      return {
        ...prev,
        [locale]: {
          ...prev[locale],
          skills: newSkills,
        },
      };
    });
  };

  const handleAddSkill = (locale: string) => {
    setTranslationData(prev => {
      const current = prev[locale]?.skills || [];
      return {
        ...prev,
        [locale]: {
          ...prev[locale],
          skills: [...current, ''],
        },
      };
    });
  };

  const handleRemoveSkill = (locale: string, index: number) => {
    setTranslationData(prev => {
      const current = prev[locale]?.skills || [];
      return {
        ...prev,
        [locale]: {
          ...prev[locale],
          skills: current.filter((_, i) => i !== index),
        },
      };
    });
  };

  // 페르소나 컨텍스트 번역 핸들러
  const handlePersonaContextChange = (locale: string, personaId: string, field: string, value: string) => {
    setTranslationData(prev => {
      const currentContexts = prev[locale]?.personaContexts || [];
      const existingIndex = currentContexts.findIndex(c => c.personaId === personaId);
      
      let newContexts: PersonaContextTranslation[];
      if (existingIndex >= 0) {
        newContexts = [...currentContexts];
        newContexts[existingIndex] = { ...newContexts[existingIndex], [field]: value };
      } else {
        newContexts = [...currentContexts, { personaId, [field]: value }];
      }
      
      return {
        ...prev,
        [locale]: {
          ...prev[locale],
          personaContexts: newContexts,
        },
      };
    });
  };

  const getPersonaContext = (locale: string, personaId: string): PersonaContextTranslation => {
    const contexts = translationData[locale]?.personaContexts || [];
    return contexts.find(c => c.personaId === personaId) || { personaId };
  };

  if (languagesLoading || translationsLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const sourceLanguage = languages.find(l => l.code === sourceLocale);
  const targetLanguages = languages.filter(l => l.code !== sourceLocale);
  const originalTranslation = translationData[sourceLocale] || {};

  if (languages.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          <Languages className="h-8 w-8 mx-auto mb-2" />
          <p>{t("admin.contentManagement.scenario.translationEditor.noLanguages")}</p>
          <p className="text-sm">{t("admin.contentManagement.scenario.translationEditor.configureLanguages")}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="max-h-[80vh]">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2">
          <Languages className="h-5 w-5" />
          {t("admin.contentManagement.scenario.translationEditor.title")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-4 flex-wrap">
            {sourceLanguage && (
              <TabsTrigger
                value={sourceLocale}
                className="flex items-center gap-2"
              >
                <Star className="h-3 w-3 text-yellow-500 fill-yellow-500" />
                {sourceLanguage.nativeName}
                <Badge variant="secondary" className="text-xs px-1.5 py-0">{t("admin.contentManagement.scenario.translationEditor.sourceBadge")}</Badge>
              </TabsTrigger>
            )}
            {targetLanguages.map((lang) => {
              const translation = translationData[lang.code];
              const hasTranslation = !!translation?.title;
              const isReviewed = translation?.isReviewed;
              const isMachine = translation?.isMachineTranslated && !isReviewed;

              return (
                <TabsTrigger
                  key={lang.code}
                  value={lang.code}
                  className="flex items-center gap-1.5"
                >
                  {lang.nativeName}
                  {!hasTranslation ? (
                    <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 text-slate-400 border-slate-300">{t("admin.contentManagement.scenario.translationEditor.missingBadge")}</Badge>
                  ) : isReviewed ? (
                    <Badge className="text-[10px] px-1 py-0 h-4 bg-green-100 text-green-700 border-green-200 border">{t("admin.contentManagement.scenario.translationEditor.translatedBadge")}</Badge>
                  ) : isMachine ? (
                    <Badge className="text-[10px] px-1 py-0 h-4 bg-amber-100 text-amber-700 border-amber-200 border">{t("admin.contentManagement.scenario.translationEditor.machineBadge")}</Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 text-blue-600 border-blue-300">{t("admin.contentManagement.scenario.translationEditor.manualBadge")}</Badge>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>

          {sourceLanguage && (
            <TabsContent key={sourceLocale} value={sourceLocale} className="space-y-4">
              <div className="flex items-center justify-between mb-4">
                <Badge variant="secondary" className="text-yellow-700 bg-yellow-100 border-yellow-200">
                  <Star className="h-3 w-3 mr-1 fill-yellow-500" />
                  {t("admin.contentManagement.scenario.translationEditor.sourceOriginal")}
                </Badge>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => handleSave(sourceLocale)}
                  disabled={saveMutation.isPending}
                >
                  <Save className="h-4 w-4 mr-2" />
                  {t("admin.contentManagement.scenario.translationEditor.save")}
                </Button>
              </div>

              <ScrollArea className="h-[60vh] pr-4">
                <div className="grid gap-6">
                  <div className="space-y-4">
                    <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.basicInfo")}</h4>
                    
                    <div className="space-y-2">
                      <Label>{t("admin.contentManagement.scenario.translationEditor.titleLabel")}</Label>
                      <Input
                        value={originalTranslation.title || scenarioTitle || ''}
                        onChange={(e) => handleFieldChange(sourceLocale, 'title', e.target.value)}
                        placeholder={t("admin.contentManagement.scenario.translationEditor.titlePlaceholder")}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>{t("admin.contentManagement.scenario.translationEditor.descriptionLabel")}</Label>
                      <AutoResizeTextarea
                        value={originalTranslation.description || scenarioDescription || ''}
                        onChange={(e) => handleFieldChange(sourceLocale, 'description', e.target.value)}
                        placeholder={t("admin.contentManagement.scenario.translationEditor.descriptionPlaceholder")}
                        rows={3}
                      />
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-4">
                    <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.context")}</h4>
                    
                    <div className="space-y-2">
                      <Label>{t("admin.contentManagement.scenario.translationEditor.situation")}</Label>
                      <AutoResizeTextarea
                        value={originalTranslation.situation || scenarioContext?.situation || ''}
                        onChange={(e) => handleFieldChange(sourceLocale, 'situation', e.target.value)}
                        placeholder={t("admin.contentManagement.scenario.translationEditor.situationPlaceholder")}
                        rows={2}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>{t("admin.contentManagement.scenario.translationEditor.timeline")}</Label>
                      <Input
                        value={originalTranslation.timeline || scenarioContext?.timeline || ''}
                        onChange={(e) => handleFieldChange(sourceLocale, 'timeline', e.target.value)}
                        placeholder={t("admin.contentManagement.scenario.translationEditor.timelinePlaceholder")}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>{t("admin.contentManagement.scenario.translationEditor.stakes")}</Label>
                      <Input
                        value={originalTranslation.stakes || scenarioContext?.stakes || ''}
                        onChange={(e) => handleFieldChange(sourceLocale, 'stakes', e.target.value)}
                        placeholder={t("admin.contentManagement.scenario.translationEditor.stakesPlaceholder")}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>{t("admin.contentManagement.scenario.translationEditor.playerRole")}</Label>
                      <Input
                        value={originalTranslation.playerRole || scenarioContext?.playerRole || ''}
                        onChange={(e) => handleFieldChange(sourceLocale, 'playerRole', e.target.value)}
                        placeholder={t("admin.contentManagement.scenario.translationEditor.playerRolePlaceholder")}
                      />
                    </div>
                  </div>

                  <Separator />

                  <div className="space-y-4">
                    <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.objectives")}</h4>
                    <div className="flex items-center justify-between">
                      <Label>{t("admin.contentManagement.scenario.translationEditor.objectiveList")}</Label>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleAddObjective(sourceLocale)}
                        className="h-6 px-2"
                      >
                        <Plus className="h-3 w-3 mr-1" />
                        {t("admin.contentManagement.scenario.translationEditor.add")}
                      </Button>
                    </div>
                    <div className="space-y-2">
                      {(originalTranslation.objectives || scenarioObjectives || []).map((obj, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground w-4">{idx + 1}.</span>
                          <Input
                            value={obj}
                            onChange={(e) => handleObjectiveChange(sourceLocale, idx, e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.objectivePlaceholder", { number: idx + 1 })}
                            className="flex-1"
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveObjective(sourceLocale, idx)}
                            className="h-8 w-8 p-0"
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </ScrollArea>
            </TabsContent>
          )}

          {targetLanguages.map((lang) => {
            const translation = translationData[lang.code] || {};
            const isReviewed = translation.isReviewed;
            const isMachine = translation.isMachineTranslated;
            const objectives = translation.objectives || [];
            const origTitle = originalTranslation.title || scenarioTitle;
            const origDescription = originalTranslation.description || scenarioDescription;
            const origSituation = originalTranslation.situation || scenarioContext?.situation;
            const origTimeline = originalTranslation.timeline || scenarioContext?.timeline;
            const origStakes = originalTranslation.stakes || scenarioContext?.stakes;
            const origPlayerRole = originalTranslation.playerRole || scenarioContext?.playerRole;
            const origObjectives = originalTranslation.objectives || scenarioObjectives || [];

            return (
              <TabsContent key={lang.code} value={lang.code} className="space-y-4">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    {translation.title && (
                      <>
                        {isReviewed && (
                          <Badge variant="outline" className="text-green-600 border-green-200">
                            <CheckCircle className="h-3 w-3 mr-1" />
                            {t("admin.contentManagement.scenario.translationEditor.reviewedBadge")}
                          </Badge>
                        )}
                        {isMachine && !isReviewed && (
                          <Badge variant="outline" className="text-amber-600 border-amber-200">
                            <Bot className="h-3 w-3 mr-1" />
                            {t("admin.contentManagement.scenario.translationEditor.aiBadge")}
                          </Badge>
                        )}
                      </>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleGenerateTranslation(lang.code)}
                      disabled={isGenerating === lang.code}
                    >
                      {isGenerating === lang.code ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Bot className="h-4 w-4 mr-2" />
                      )}
                      {t("admin.contentManagement.scenario.translationEditor.generateAi")}
                    </Button>
                    {translation.title && !isReviewed && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => reviewMutation.mutate(lang.code)}
                        disabled={reviewMutation.isPending}
                      >
                        <CheckCircle className="h-4 w-4 mr-2" />
                        {t("admin.contentManagement.scenario.translationEditor.markReviewed")}
                      </Button>
                    )}
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => handleSave(lang.code)}
                      disabled={saveMutation.isPending}
                    >
                      <Save className="h-4 w-4 mr-2" />
                      {t("admin.contentManagement.scenario.translationEditor.save")}
                    </Button>
                    {translation.title && (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => deleteMutation.mutate(lang.code)}
                        disabled={deleteMutation.isPending}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                <ScrollArea className="h-[60vh] pr-4">
                  <div className="grid gap-6">
                    <div className="space-y-4">
                      <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.basicInfo")}</h4>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.titleLabel"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-muted rounded text-sm">{origTitle}</div>
                        </div>
                        <div className="space-y-2">
                          <Label>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.titleLabel"), language: lang.name })}</Label>
                          <Input
                            value={translation.title || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'title', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.titleLabel") })}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.descriptionLabel"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-muted rounded text-sm min-h-[80px] whitespace-pre-wrap flex-1">{origDescription}</div>
                        </div>
                        <div className="space-y-2 flex flex-col">
                          <Label>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.descriptionLabel"), language: lang.name })}</Label>
                          <AutoResizeTextarea
                            value={translation.description || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'description', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.descriptionLabel") })}
                            className="flex-1 min-h-[80px]"
                          />
                        </div>
                      </div>
                    </div>

                    <Separator />

                    <div className="space-y-4">
                      <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.context")}</h4>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.situation"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-muted rounded text-sm min-h-[60px] whitespace-pre-wrap flex-1">
                            {origSituation || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2 flex flex-col">
                          <Label>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.situation"), language: lang.name })}</Label>
                          <AutoResizeTextarea
                            value={translation.situation || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'situation', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.situation") })}
                            className="flex-1 min-h-[60px]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.timeline"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-muted rounded text-sm min-h-[40px]">
                            {origTimeline || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.timeline"), language: lang.name })}</Label>
                          <Input
                            value={translation.timeline || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'timeline', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.timeline") })}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.stakes"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-muted rounded text-sm min-h-[40px]">
                            {scenarioContext?.stakes || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.stakes"), language: lang.name })}</Label>
                          <Input
                            value={translation.stakes || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'stakes', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.stakes") })}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.playerRole"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-muted rounded text-sm min-h-[40px]">
                            {scenarioContext?.playerRole || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.playerRole"), language: lang.name })}</Label>
                          <Input
                            value={translation.playerRole || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'playerRole', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.playerRole") })}
                          />
                        </div>
                      </div>
                    </div>

                    <Separator />

                    <div className="space-y-4">
                      <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.objectives")}</h4>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.objectiveList"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-muted rounded text-sm space-y-1">
                            {scenarioObjectives.length > 0 ? (
                              scenarioObjectives.map((obj, idx) => (
                                <div key={idx} className="flex items-start gap-2">
                                  <span className="text-xs text-muted-foreground">{idx + 1}.</span>
                                  <span>{obj}</span>
                                </div>
                              ))
                            ) : (
                              <span className="text-muted-foreground">{t("admin.contentManagement.scenario.translationEditor.objectivesNotSet")}</span>
                            )}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label className="flex items-center justify-between">
                            <span>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.objectiveList"), language: lang.name })}</span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleAddObjective(lang.code)}
                              className="h-6 px-2"
                            >
                              <Plus className="h-3 w-3 mr-1" />
                              {t("admin.contentManagement.scenario.translationEditor.add")}
                            </Button>
                          </Label>
                          <div className="space-y-2">
                            {objectives.length > 0 ? (
                              objectives.map((obj, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                  <span className="text-xs text-muted-foreground w-4">{idx + 1}.</span>
                                  <Input
                                    value={obj}
                                    onChange={(e) => handleObjectiveChange(lang.code, idx, e.target.value)}
                                    placeholder={t("admin.contentManagement.scenario.translationEditor.objectivePlaceholder", { number: idx + 1 })}
                                    className="flex-1"
                                  />
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleRemoveObjective(lang.code, idx)}
                                    className="h-8 w-8 p-0"
                                  >
                                    <X className="h-3 w-3" />
                                  </Button>
                                </div>
                              ))
                            ) : (
                              <p className="text-sm text-muted-foreground">{t("admin.contentManagement.scenario.translationEditor.addObjectivesHint")}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <Separator />

                    {/* 핵심역량 (Skills) 번역 섹션 */}
                    <div className="space-y-4">
                      <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.skills")}</h4>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.skills"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-slate-50 border rounded text-sm min-h-[60px]">
                            {scenarioSkills.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {scenarioSkills.map((skill, idx) => (
                                  <Badge key={idx} variant="secondary" className="text-xs">{skill}</Badge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">{t("admin.contentManagement.scenario.translationEditor.notSet")}</span>
                            )}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <Label>{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.skills"), language: lang.name })}</Label>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleAddSkill(lang.code)}
                              className="h-6 px-2"
                            >
                              <Plus className="h-3 w-3 mr-1" />
                              {t("admin.contentManagement.scenario.translationEditor.add")}
                            </Button>
                          </div>
                          <div className="space-y-2 max-h-[200px] overflow-y-auto">
                            {(translation.skills || []).length > 0 ? (
                              (translation.skills || []).map((skill, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                  <span className="text-xs text-muted-foreground w-4">{idx + 1}.</span>
                                  <Input
                                    value={skill}
                                    onChange={(e) => handleSkillChange(lang.code, idx, e.target.value)}
                                    placeholder={t("admin.contentManagement.scenario.translationEditor.skillPlaceholder", { number: idx + 1 })}
                                    className="flex-1 h-8"
                                  />
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleRemoveSkill(lang.code, idx)}
                                    className="h-8 w-8 p-0"
                                  >
                                    <X className="h-3 w-3" />
                                  </Button>
                                </div>
                              ))
                            ) : (
                              <p className="text-sm text-muted-foreground">{t("admin.contentManagement.scenario.translationEditor.addSkillsHint")}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <Separator />

                    <div className="space-y-4">
                      <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">{t("admin.contentManagement.scenario.translationEditor.successCriteria")}</h4>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.optimal"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-green-50 border border-green-200 rounded text-sm min-h-[40px] flex-1">
                            {scenarioSuccessCriteria?.optimal || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-green-700">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.optimal"), language: lang.name })}</Label>
                          <AutoResizeTextarea
                            value={translation.successCriteriaOptimal || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'successCriteriaOptimal', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.optimal") })}
                            className="flex-1 min-h-[40px] border-green-200 focus:border-green-400"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.good"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-blue-50 border border-blue-200 rounded text-sm min-h-[40px] flex-1">
                            {scenarioSuccessCriteria?.good || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-blue-700">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.good"), language: lang.name })}</Label>
                          <AutoResizeTextarea
                            value={translation.successCriteriaGood || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'successCriteriaGood', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.good") })}
                            className="flex-1 min-h-[40px] border-blue-200 focus:border-blue-400"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.acceptable"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-yellow-50 border border-yellow-200 rounded text-sm min-h-[40px] flex-1">
                            {scenarioSuccessCriteria?.acceptable || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-yellow-700">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.acceptable"), language: lang.name })}</Label>
                          <AutoResizeTextarea
                            value={translation.successCriteriaAcceptable || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'successCriteriaAcceptable', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.acceptable") })}
                            className="flex-1 min-h-[40px] border-yellow-200 focus:border-yellow-400"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.failure"), language: sourceLanguage?.nativeName })}</Label>
                          <div className="p-2 bg-red-50 border border-red-200 rounded text-sm min-h-[40px] flex-1">
                            {scenarioSuccessCriteria?.failure || t("admin.contentManagement.scenario.translationEditor.notSet")}
                          </div>
                        </div>
                        <div className="space-y-2 flex flex-col">
                          <Label className="text-red-700">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.failure"), language: lang.name })}</Label>
                          <AutoResizeTextarea
                            value={translation.successCriteriaFailure || ''}
                            onChange={(e) => handleFieldChange(lang.code, 'successCriteriaFailure', e.target.value)}
                            placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.failure") })}
                            className="flex-1 min-h-[40px] border-red-200 focus:border-red-400"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 시나리오별 페르소나 컨텍스트 번역 섹션 */}
                    {scenarioPersonas.length > 0 && (
                      <>
                        <Separator />
                        <div className="space-y-4">
                          <h4 className="font-semibold text-sm text-slate-700 border-b pb-2">
                            {t("admin.contentManagement.scenario.translationEditor.personaContexts")}
                          </h4>
                          <p className="text-xs text-muted-foreground">
                            {t("admin.contentManagement.scenario.translationEditor.personaContextsDescription")}
                          </p>
                          
                          {scenarioPersonas.map((persona) => {
                            const ctx = getPersonaContext(lang.code, persona.id);
                            return (
                              <div key={persona.id} className="border rounded-lg p-4 space-y-3 bg-slate-50">
                                <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
                                  <span className="bg-primary/10 text-primary px-2 py-1 rounded">{persona.name || persona.id}</span>
                                </div>
                                
                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1">
                                     <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.position"), language: sourceLanguage?.nativeName })}</Label>
                                     <div className="p-2 bg-white border rounded text-sm min-h-[32px]">{persona.position || t("admin.contentManagement.scenario.translationEditor.notSet")}</div>
                                  </div>
                                  <div className="space-y-1">
                                     <Label className="text-xs">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.position"), language: lang.nativeName })}</Label>
                                    <Input
                                      value={ctx.position || ''}
                                      onChange={(e) => handlePersonaContextChange(lang.code, persona.id, 'position', e.target.value)}
                                       placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.position") })}
                                      className="h-8"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1">
                                     <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.department"), language: sourceLanguage?.nativeName })}</Label>
                                     <div className="p-2 bg-white border rounded text-sm min-h-[32px]">{persona.department || t("admin.contentManagement.scenario.translationEditor.notSet")}</div>
                                  </div>
                                  <div className="space-y-1">
                                     <Label className="text-xs">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.department"), language: lang.nativeName })}</Label>
                                    <Input
                                      value={ctx.department || ''}
                                      onChange={(e) => handlePersonaContextChange(lang.code, persona.id, 'department', e.target.value)}
                                       placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.department") })}
                                      className="h-8"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1">
                                     <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.role"), language: sourceLanguage?.nativeName })}</Label>
                                     <div className="p-2 bg-white border rounded text-sm min-h-[32px]">{persona.role || t("admin.contentManagement.scenario.translationEditor.notSet")}</div>
                                  </div>
                                  <div className="space-y-1">
                                     <Label className="text-xs">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.role"), language: lang.nativeName })}</Label>
                                    <Input
                                      value={ctx.role || ''}
                                      onChange={(e) => handlePersonaContextChange(lang.code, persona.id, 'role', e.target.value)}
                                       placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.role") })}
                                      className="h-8"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1 flex flex-col">
                                     <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.stance"), language: sourceLanguage?.nativeName })}</Label>
                                     <div className="p-2 bg-white border rounded text-sm min-h-[40px] whitespace-pre-wrap flex-1">{persona.stance || t("admin.contentManagement.scenario.translationEditor.notSet")}</div>
                                  </div>
                                  <div className="space-y-1 flex flex-col">
                                     <Label className="text-xs">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.stance"), language: lang.nativeName })}</Label>
                                    <AutoResizeTextarea
                                      value={ctx.stance || ''}
                                      onChange={(e) => handlePersonaContextChange(lang.code, persona.id, 'stance', e.target.value)}
                                       placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.stance") })}
                                      className="flex-1 min-h-[40px]"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1 flex flex-col">
                                     <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.personaGoal"), language: sourceLanguage?.nativeName })}</Label>
                                     <div className="p-2 bg-white border rounded text-sm min-h-[40px] whitespace-pre-wrap flex-1">{persona.goal || t("admin.contentManagement.scenario.translationEditor.notSet")}</div>
                                  </div>
                                  <div className="space-y-1 flex flex-col">
                                     <Label className="text-xs">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.personaGoal"), language: lang.nativeName })}</Label>
                                    <AutoResizeTextarea
                                      value={ctx.goal || ''}
                                      onChange={(e) => handlePersonaContextChange(lang.code, persona.id, 'goal', e.target.value)}
                                       placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.personaGoal") })}
                                      className="flex-1 min-h-[40px]"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                  <div className="space-y-1 flex flex-col">
                                     <Label className="text-muted-foreground text-xs">{t("admin.contentManagement.scenario.translationEditor.sourceField", { field: t("admin.contentManagement.scenario.translationEditor.tradeoff"), language: sourceLanguage?.nativeName })}</Label>
                                     <div className="p-2 bg-white border rounded text-sm min-h-[40px] whitespace-pre-wrap flex-1">{persona.tradeoff || t("admin.contentManagement.scenario.translationEditor.notSet")}</div>
                                  </div>
                                  <div className="space-y-1 flex flex-col">
                                     <Label className="text-xs">{t("admin.contentManagement.scenario.translationEditor.targetField", { field: t("admin.contentManagement.scenario.translationEditor.tradeoff"), language: lang.nativeName })}</Label>
                                    <AutoResizeTextarea
                                      value={ctx.tradeoff || ''}
                                      onChange={(e) => handlePersonaContextChange(lang.code, persona.id, 'tradeoff', e.target.value)}
                                       placeholder={t("admin.contentManagement.scenario.translationEditor.targetPlaceholder", { language: lang.nativeName, field: t("admin.contentManagement.scenario.translationEditor.tradeoff") })}
                                      className="flex-1 min-h-[40px]"
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                </ScrollArea>
              </TabsContent>
            );
          })}
        </Tabs>
      </CardContent>
    </Card>
  );
}
