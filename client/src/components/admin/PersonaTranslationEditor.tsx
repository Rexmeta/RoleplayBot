import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AutoResizeTextarea } from '@/components/ui/auto-resize-textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { Loader2, Languages, CheckCircle, AlertCircle, Bot, Save, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import { SupportedLanguage } from '@shared/schema';

// 마스터 페르소나 번역 (MBTI 성격 유형 정보만)
// position, department, role은 시나리오에서 정의되므로 scenarioTranslations.personaContexts에서 관리
interface PersonaTranslation {
  id: number;
  personaId: string;
  sourceLocale: string;
  locale: string;
  name: string;
  personalityTraits: string[] | null;
  communicationStyle: string | null;
  motivation: string | null;
  fears: string[] | null;
  personalityDescription: string | null;
  education: string | null;
  previousExperience: string | null;
  majorProjects: string[] | null;
  expertise: string[] | null;
  background: string | null;
  isMachineTranslated: boolean;
  isReviewed: boolean;
}

interface PersonaSourceData {
  name: string;
  mbti?: string;
  personality?: {
    traits?: string[];
    communicationStyle?: string;
    motivation?: string;
    fears?: string[];
  };
  background?: {
    education?: string;
    previousExperience?: string;
    majorProjects?: string[];
    expertise?: string[];
  } | string;
}

interface PersonaTranslationEditorProps {
  personaId: string;
  personaMbti: string;
  personaTraits: string[];
  sourceData?: PersonaSourceData;
}

export function PersonaTranslationEditor({
  personaId,
  personaMbti,
  personaTraits,
  sourceData
}: PersonaTranslationEditorProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<string>('');
  const [translationData, setTranslationData] = useState<Record<string, Partial<PersonaTranslation>>>({});
  const [isGenerating, setIsGenerating] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    basic: true,
    personality: true,
    background: true
  });

  const { data: languages = [], isLoading: languagesLoading } = useQuery<SupportedLanguage[]>({
    queryKey: ['/api/languages'],
  });

  const { data: translations = [], isLoading: translationsLoading } = useQuery<PersonaTranslation[]>({
    queryKey: ['/api/personas', personaId, 'translations'],
    enabled: !!personaId,
  });

  useEffect(() => {
    if (languages.length > 0 && !activeTab) {
      const nonDefault = languages.filter(l => !l.isDefault);
      if (nonDefault.length > 0) {
        setActiveTab(nonDefault[0].code);
      }
    }
  }, [languages, activeTab]);

  useEffect(() => {
    if (translations.length > 0) {
      const data: Record<string, Partial<PersonaTranslation>> = {};
      translations.forEach(t => {
        data[t.locale] = t;
      });
      setTranslationData(data);
    }
  }, [translations]);

  const saveMutation = useMutation({
    mutationFn: async ({ locale, data }: { locale: string; data: Partial<PersonaTranslation> }) => {
      const res = await apiRequest('PUT', `/api/admin/personas/${personaId}/translations/${locale}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/personas', personaId, 'translations'] });
      toast({ title: t('admin.personaTranslationEditor.toast.saveSuccess'), description: t('admin.personaTranslationEditor.toast.saveSuccessDesc') });
    },
    onError: (error: Error) => {
      toast({ title: t('admin.personaTranslationEditor.toast.saveError'), description: error.message, variant: 'destructive' });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: async (locale: string) => {
      const res = await apiRequest('POST', `/api/admin/personas/${personaId}/translations/${locale}/review`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/personas', personaId, 'translations'] });
      toast({ title: t('admin.personaTranslationEditor.toast.reviewSuccess'), description: t('admin.personaTranslationEditor.toast.reviewSuccessDesc') });
    },
    onError: (error: Error) => {
      toast({ title: t('admin.personaTranslationEditor.toast.reviewError'), description: error.message, variant: 'destructive' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (locale: string) => {
      const res = await apiRequest('DELETE', `/api/admin/personas/${personaId}/translations/${locale}`);
      return res.json();
    },
    onSuccess: (_, locale) => {
      queryClient.invalidateQueries({ queryKey: ['/api/personas', personaId, 'translations'] });
      setTranslationData(prev => {
        const newData = { ...prev };
        delete newData[locale];
        return newData;
      });
      toast({ title: t('admin.personaTranslationEditor.toast.deleteSuccess'), description: t('admin.personaTranslationEditor.toast.deleteSuccessDesc') });
    },
    onError: (error: Error) => {
      toast({ title: t('admin.personaTranslationEditor.toast.deleteError'), description: error.message, variant: 'destructive' });
    },
  });

  const handleGenerateTranslation = async (locale: string) => {
    setIsGenerating(locale);
    try {
      const res = await apiRequest('POST', `/api/admin/personas/${personaId}/generate-translation`, {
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
        toast({ title: t('admin.personaTranslationEditor.toast.generateSuccess'), description: t('admin.personaTranslationEditor.toast.generateSuccessDesc') });
      } else {
        throw new Error(data.error || t('admin.personaTranslationEditor.toast.generateError'));
      }
    } catch (error: any) {
      toast({ title: t('admin.personaTranslationEditor.toast.generateError'), description: error.message, variant: 'destructive' });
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

  const handleFieldChange = (locale: string, field: string, value: string | string[]) => {
    setTranslationData(prev => ({
      ...prev,
      [locale]: {
        ...prev[locale],
        [field]: value,
      },
    }));
  };

  const handleArrayFieldChange = (locale: string, field: string, value: string) => {
    const items = value.split('\n').filter(item => item.trim());
    handleFieldChange(locale, field, items);
  };

  const toggleSection = (section: string) => {
    setOpenSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  if (languagesLoading || translationsLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const nonDefaultLanguages = languages.filter(l => !l.isDefault);

  if (nonDefaultLanguages.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          <Languages className="h-8 w-8 mx-auto mb-2" />
          <p>{t('admin.personaTranslationEditor.noLanguages')}</p>
          <p className="text-sm">{t('admin.personaTranslationEditor.addLanguagesHint')}</p>
        </CardContent>
      </Card>
    );
  }

  const getSourceBackground = (): string => {
    if (!sourceData?.background) return '';
    if (typeof sourceData.background === 'string') return sourceData.background;
    const bg = sourceData.background as any;
    const parts: string[] = [];
    if (bg.education) parts.push(`${t('admin.personaTranslationEditor.helper.educationPrefix')}${bg.education}`);
    if (bg.previousExperience) parts.push(`${t('admin.personaTranslationEditor.helper.experiencePrefix')}${bg.previousExperience}`);
    if (bg.majorProjects?.length) parts.push(`${t('admin.personaTranslationEditor.helper.projectsPrefix')}${bg.majorProjects.join(', ')}`);
    if (bg.expertise?.length) parts.push(`${t('admin.personaTranslationEditor.helper.expertisePrefix')}${bg.expertise.join(', ')}`);
    return parts.join('\n');
  };

  const getStatusBadge = (lang: SupportedLanguage) => {
    const translation = translationData[lang.code];
    const hasTranslation = !!translation?.name;
    const isReviewed = translation?.isReviewed;
    const isMachine = translation?.isMachineTranslated && !isReviewed;
    if (!hasTranslation) {
      return <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 text-slate-400 border-slate-300">{t('admin.contentManagement.evaluation.managementUi.missingTranslation')}</Badge>;
    } else if (isReviewed) {
      return <Badge className="text-[10px] px-1 py-0 h-4 bg-green-100 text-green-700 border-green-200 border">{t('admin.contentManagement.evaluation.managementUi.translated')}</Badge>;
    } else if (isMachine) {
      return <Badge className="text-[10px] px-1 py-0 h-4 bg-amber-100 text-amber-700 border-amber-200 border">{t('admin.contentManagement.evaluation.managementUi.machineTranslated')}</Badge>;
    } else {
      return <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 text-blue-600 border-blue-300">{t('admin.contentManagement.evaluation.managementUi.manualTranslation')}</Badge>;
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Languages className="h-5 w-5" />
          {t('admin.personaTranslationEditor.title', { mbti: personaMbti })} ({sourceData?.name || ''})
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Status overview panel */}
        <div className="mb-4 p-3 bg-muted/50 rounded-lg border">
          <p className="text-xs font-medium text-muted-foreground mb-2">{t('admin.personaTranslationEditor.statusOverview', '번역 현황')}</p>
          <div className="flex flex-wrap gap-2">
            {nonDefaultLanguages.map((lang) => {
              const translation = translationData[lang.code];
              const hasTranslation = !!translation?.name;
              const isReviewed = translation?.isReviewed;
              const isMachine = translation?.isMachineTranslated && !isReviewed;
              return (
                <button
                  key={lang.code}
                  onClick={() => setActiveTab(lang.code)}
                  className="flex items-center gap-1.5 text-xs px-2 py-1 rounded-md border bg-background hover:bg-muted transition-colors"
                >
                  <span className="font-medium">{lang.nativeName}</span>
                  {!hasTranslation ? (
                    <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 text-slate-400 border-slate-300">{t('admin.contentManagement.evaluation.managementUi.missingTranslation')}</Badge>
                  ) : isReviewed ? (
                    <Badge className="text-[10px] px-1 py-0 h-4 bg-green-100 text-green-700 border-green-200 border">{t('admin.contentManagement.evaluation.managementUi.translated')}</Badge>
                  ) : isMachine ? (
                    <Badge className="text-[10px] px-1 py-0 h-4 bg-amber-100 text-amber-700 border-amber-200 border">{t('admin.contentManagement.evaluation.managementUi.machineTranslated')}</Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 text-blue-600 border-blue-300">{t('admin.contentManagement.evaluation.managementUi.manualTranslation')}</Badge>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-4 flex-wrap">
            {nonDefaultLanguages.map((lang) => (
              <TabsTrigger
                key={lang.code}
                value={lang.code}
                className="flex items-center gap-1.5"
              >
                {lang.nativeName}
                {getStatusBadge(lang)}
              </TabsTrigger>
            ))}
          </TabsList>

          {nonDefaultLanguages.map((lang) => {
            const translation = translationData[lang.code] || {};
            const isReviewed = translation.isReviewed;
            const isMachine = translation.isMachineTranslated;

            return (
              <TabsContent key={lang.code} value={lang.code}>
                <ScrollArea className="h-[600px] pr-4">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between mb-4 sticky top-0 bg-background z-10 py-2">
                      <div className="flex items-center gap-2">
                        {translation.name && (
                          <>
                            {isReviewed && (
                              <Badge variant="outline" className="text-green-600 border-green-200">
                                <CheckCircle className="h-3 w-3 mr-1" />
                                {t('admin.personaTranslationEditor.badge.reviewed')}
                              </Badge>
                            )}
                            {isMachine && !isReviewed && (
                              <Badge variant="outline" className="text-amber-600 border-amber-200">
                                <Bot className="h-3 w-3 mr-1" />
                                {t('admin.personaTranslationEditor.badge.aiTranslated')}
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
                          {t('admin.personaTranslationEditor.button.generateAI')}
                        </Button>
                        {translation.name && !isReviewed && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => reviewMutation.mutate(lang.code)}
                            disabled={reviewMutation.isPending}
                          >
                            <CheckCircle className="h-4 w-4 mr-2" />
                            {t('admin.personaTranslationEditor.button.markReviewed')}
                          </Button>
                        )}
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() => handleSave(lang.code)}
                          disabled={saveMutation.isPending}
                        >
                          <Save className="h-4 w-4 mr-2" />
                          {t('admin.personaTranslationEditor.button.save')}
                        </Button>
                        {translation.name && (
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

                    <Collapsible open={openSections.basic} onOpenChange={() => toggleSection('basic')}>
                      <CollapsibleTrigger className="flex items-center gap-2 w-full p-2 bg-muted rounded-t hover:bg-muted/80">
                        {openSections.basic ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        <span className="font-medium">{t('admin.personaTranslationEditor.section.basicInfo')}</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="border border-t-0 rounded-b p-4 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalMbtiName')}</Label>
                            <div className="p-2 bg-muted rounded text-sm">{sourceData?.name || personaMbti}</div>
                          </div>
                          <div className="space-y-2">
                            <Label>{t('admin.personaTranslationEditor.label.mbtiName')} ({lang.nativeName}) *</Label>
                            <Input
                              value={translation.name || ''}
                              onChange={(e) => handleFieldChange(lang.code, 'name', e.target.value)}
                              placeholder={t('admin.personaTranslationEditor.placeholder.mbtiName')}
                            />
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {t('admin.personaTranslationEditor.note.scenarioManaged')}
                        </p>
                      </CollapsibleContent>
                    </Collapsible>

                    <Collapsible open={openSections.personality} onOpenChange={() => toggleSection('personality')}>
                      <CollapsibleTrigger className="flex items-center gap-2 w-full p-2 bg-muted rounded-t hover:bg-muted/80">
                        {openSections.personality ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        <span className="font-medium">{t('admin.personaTranslationEditor.section.personalityInfo')}</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="border border-t-0 rounded-b p-4 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalPersonality')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] flex-1">
                              {(sourceData?.personality?.traits || personaTraits || []).join('\n') || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.personality')} ({lang.nativeName}) - {t('admin.personaTranslationEditor.label.separateByLine')}</Label>
                            <AutoResizeTextarea
                              value={(translation.personalityTraits || []).join('\n')}
                              onChange={(e) => handleArrayFieldChange(lang.code, 'personalityTraits', e.target.value)}
                              placeholder={`${t('admin.personaTranslationEditor.placeholder.trait')}1\n${t('admin.personaTranslationEditor.placeholder.trait')}2\n${t('admin.personaTranslationEditor.placeholder.trait')}3`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalCommunication')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] whitespace-pre-wrap flex-1">
                              {sourceData?.personality?.communicationStyle || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.communication')} ({lang.nativeName})</Label>
                            <AutoResizeTextarea
                              value={translation.communicationStyle || ''}
                              onChange={(e) => handleFieldChange(lang.code, 'communicationStyle', e.target.value)}
                              placeholder={`${lang.nativeName} ${t('admin.personaTranslationEditor.label.communication')}...`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalMotivation')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] whitespace-pre-wrap flex-1">
                              {sourceData?.personality?.motivation || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.motivationLabel')} ({lang.nativeName})</Label>
                            <AutoResizeTextarea
                              value={translation.motivation || ''}
                              onChange={(e) => handleFieldChange(lang.code, 'motivation', e.target.value)}
                              placeholder={`${lang.nativeName} ${t('admin.personaTranslationEditor.label.motivationLabel')}...`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalFears')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] flex-1">
                              {(sourceData?.personality?.fears || []).join('\n') || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.fearsLabel')} ({lang.nativeName}) - {t('admin.personaTranslationEditor.label.separateByLine')}</Label>
                            <AutoResizeTextarea
                              value={(translation.fears || []).join('\n')}
                              onChange={(e) => handleArrayFieldChange(lang.code, 'fears', e.target.value)}
                              placeholder={`${t('admin.personaTranslationEditor.placeholder.fear')}1\n${t('admin.personaTranslationEditor.placeholder.fear')}2`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalPersonalityDesc')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] whitespace-pre-wrap flex-1">
                              {(sourceData?.personality?.traits || personaTraits || []).join(', ') || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.personalityDesc')} ({lang.nativeName})</Label>
                            <AutoResizeTextarea
                              value={translation.personalityDescription || ''}
                              onChange={(e) => handleFieldChange(lang.code, 'personalityDescription', e.target.value)}
                              placeholder={`${lang.nativeName} ${t('admin.personaTranslationEditor.label.personalityDesc')}...`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>

                    <Collapsible open={openSections.background} onOpenChange={() => toggleSection('background')}>
                      <CollapsibleTrigger className="flex items-center gap-2 w-full p-2 bg-muted rounded-t hover:bg-muted/80">
                        {openSections.background ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        <span className="font-medium">{t('admin.personaTranslationEditor.section.backgroundInfo')}</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="border border-t-0 rounded-b p-4 space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalEducation')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[38px]">
                              {(typeof sourceData?.background === 'object' ? sourceData?.background?.education : '') || '-'}
                            </div>
                          </div>
                          <div className="space-y-2">
                            <Label>{t('admin.personaTranslationEditor.label.education')} ({lang.nativeName})</Label>
                            <Input
                              value={translation.education || ''}
                              onChange={(e) => handleFieldChange(lang.code, 'education', e.target.value)}
                              placeholder={`${lang.nativeName} ${t('admin.personaTranslationEditor.label.education')}...`}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalExperience')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] whitespace-pre-wrap flex-1">
                              {(typeof sourceData?.background === 'object' ? sourceData?.background?.previousExperience : '') || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.experience')} ({lang.nativeName})</Label>
                            <AutoResizeTextarea
                              value={translation.previousExperience || ''}
                              onChange={(e) => handleFieldChange(lang.code, 'previousExperience', e.target.value)}
                              placeholder={`${lang.nativeName} ${t('admin.personaTranslationEditor.label.experience')}...`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalProjects')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] flex-1">
                              {(typeof sourceData?.background === 'object' ? (sourceData?.background?.majorProjects || []).join('\n') : '') || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.projects')} ({lang.nativeName}) - {t('admin.personaTranslationEditor.label.separateByLine')}</Label>
                            <AutoResizeTextarea
                              value={(translation.majorProjects || []).join('\n')}
                              onChange={(e) => handleArrayFieldChange(lang.code, 'majorProjects', e.target.value)}
                              placeholder={`${t('admin.personaTranslationEditor.placeholder.project')}1\n${t('admin.personaTranslationEditor.placeholder.project')}2`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalExpertise')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[60px] flex-1">
                              {(typeof sourceData?.background === 'object' ? (sourceData?.background?.expertise || []).join('\n') : '') || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.expertise')} ({lang.nativeName}) - {t('admin.personaTranslationEditor.label.separateByLine')}</Label>
                            <AutoResizeTextarea
                              value={(translation.expertise || []).join('\n')}
                              onChange={(e) => handleArrayFieldChange(lang.code, 'expertise', e.target.value)}
                              placeholder={`${t('admin.personaTranslationEditor.placeholder.expertiseItem')}1\n${t('admin.personaTranslationEditor.placeholder.expertiseItem')}2`}
                              className="flex-1 min-h-[60px]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2 flex flex-col">
                            <Label className="text-muted-foreground text-xs">{t('admin.personaTranslationEditor.label.originalBackground')}</Label>
                            <div className="p-2 bg-muted rounded text-sm min-h-[80px] whitespace-pre-wrap flex-1">
                              {getSourceBackground() || '-'}
                            </div>
                          </div>
                          <div className="space-y-2 flex flex-col">
                            <Label>{t('admin.personaTranslationEditor.label.backgroundLabel')} ({lang.nativeName})</Label>
                            <AutoResizeTextarea
                              value={translation.background || ''}
                              onChange={(e) => handleFieldChange(lang.code, 'background', e.target.value)}
                              placeholder={`${lang.nativeName} ${t('admin.personaTranslationEditor.label.backgroundLabel')}...`}
                              className="flex-1 min-h-[80px]"
                            />
                          </div>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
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
