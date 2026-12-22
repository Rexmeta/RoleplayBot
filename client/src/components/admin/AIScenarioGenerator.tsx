import { useCreateRequest } from "@/hooks/useCreateRequest";
import { useState, useEffect, Fragment } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AutoResizeTextarea } from '@/components/ui/auto-resize-textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { apiRequest } from '@/lib/queryClient';
import { Loader2, ChevronDown, ChevronUp, RefreshCw, X } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

interface AIGeneratorProps {
  onGenerated: (data: any) => void;
}

function AIBadge() {
  return (
    <span className="absolute top-1.5 right-2 z-10 text-[10px] font-bold bg-purple-100 text-purple-700 border border-purple-300 rounded px-1 py-0.5 leading-none pointer-events-none select-none">
      AI
    </span>
  );
}

export function AIScenarioGenerator({ onGenerated }: AIGeneratorProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  useCreateRequest("ai-scenario", () => setIsOpen(true));
  const [aiFilledFields, setAiFilledFields] = useState<Set<string>>(new Set());
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showResetAutoFilledConfirm, setShowResetAutoFilledConfirm] = useState(false);
  const [formData, setFormData] = useState({
    idea: '',
    industry: '',
    situation: '',
    timeline: '',
    stakes: '',
    playerRole: {
      position: '',
      department: '',
      experience: '',
      responsibility: ''
    },
    conflictType: '',
    objectiveType: '',
    skills: '',
    personaCount: 3
  });

  const markAiFilled = (fields: string[]) => {
    setAiFilledFields(prev => {
      const next = new Set(prev);
      fields.forEach(f => next.add(f));
      return next;
    });
  };

  const clearAiFilled = (...fields: string[]) => {
    setAiFilledFields(prev => {
      const next = new Set(prev);
      fields.forEach(f => next.delete(f));
      return next;
    });
  };

  const isAiFilled = (field: string) => aiFilledFields.has(field);

  useEffect(() => {
    if (aiFilledFields.size === 0) {
      setShowResetConfirm(false);
      setShowResetAutoFilledConfirm(false);
    }
  }, [aiFilledFields]);

  const handleResetAutoFilled = () => {
    setFormData(prev => ({
      ...prev,
      industry: '',
      situation: '',
      timeline: '',
      stakes: '',
      playerRole: {
        position: '',
        department: '',
        experience: '',
        responsibility: '',
      },
      conflictType: '',
      objectiveType: '',
      skills: '',
    }));
    setAiFilledFields(new Set());
  };

  const handleResetAll = () => {
    setFormData(prev => ({
      ...prev,
      idea: '',
      industry: '',
      situation: '',
      timeline: '',
      stakes: '',
      playerRole: {
        position: '',
        department: '',
        experience: '',
        responsibility: '',
      },
      conflictType: '',
      objectiveType: '',
      skills: '',
    }));
    setAiFilledFields(new Set());
    setShowResetConfirm(false);
    setShowResetAutoFilledConfirm(false);
  };

  const aiBorderClass = (field: string) =>
    isAiFilled(field)
      ? 'border-purple-400 focus:border-purple-500 focus:ring-purple-500 bg-purple-50/40'
      : 'border-slate-300 focus:border-purple-500 focus:ring-purple-500 bg-white';

  const generateMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const response = await apiRequest('POST', '/api/admin/generate-scenario', data);
      return response.json();
    },
    onSuccess: (result) => {
      setIsOpen(false);
      setAiFilledFields(new Set());
      onGenerated(result);
      toast({
        title: t('admin.aiGenerator.success'),
        description: t('admin.aiGenerator.generated'),
        variant: "default"
      });
    },
    onError: () => {
      toast({
        title: t('common.error'),
        description: t('admin.aiGenerator.generateFailed'),
        variant: "destructive"
      });
    }
  });

  const fillFieldsMutation = useMutation({
    mutationFn: async (idea: string) => {
      const response = await apiRequest('POST', '/api/admin/fill-scenario-fields', { idea });
      return response.json();
    },
    onSuccess: (result) => {
      const isRefresh = aiFilledFields.size > 0;
      const filled: string[] = [
        ...(result.industry ? ['industry'] : []),
        ...(result.situation ? ['situation'] : []),
        ...(result.timeline ? ['timeline'] : []),
        ...(result.stakes ? ['stakes'] : []),
        ...(result.conflictType ? ['conflictType'] : []),
        ...(result.objectiveType ? ['objectiveType'] : []),
        ...(result.skills ? ['skills'] : []),
        ...(result.playerRole?.position ? ['playerRole.position'] : []),
        ...(result.playerRole?.department ? ['playerRole.department'] : []),
        ...(result.playerRole?.experience ? ['playerRole.experience'] : []),
        ...(result.playerRole?.responsibility ? ['playerRole.responsibility'] : []),
      ];
      setFormData(prev => ({
        ...prev,
        industry: result.industry ?? '',
        situation: result.situation ?? '',
        timeline: result.timeline ?? '',
        stakes: result.stakes ?? '',
        playerRole: {
          position: result.playerRole?.position ?? '',
          department: result.playerRole?.department ?? '',
          experience: result.playerRole?.experience ?? '',
          responsibility: result.playerRole?.responsibility ?? '',
        },
        conflictType: result.conflictType ?? '',
        objectiveType: result.objectiveType ?? '',
        skills: result.skills ?? '',
      }));
      setAiFilledFields(new Set());
      markAiFilled(filled);
      if (!showAdvanced) setShowAdvanced(true);
      toast({
        title: isRefresh ? t('admin.contentManagement.scenario.aiGeneratorUi.replacedTitle') : t('admin.contentManagement.scenario.aiGeneratorUi.autofillDoneTitle'),
        description: isRefresh
          ? t('admin.contentManagement.scenario.aiGeneratorUi.replacedDesc')
          : t('admin.contentManagement.scenario.aiGeneratorUi.autofillDoneDesc'),
        variant: 'default'
      });
    },
    onError: () => {
      toast({
        title: t('common.error'),
        description: t('admin.contentManagement.scenario.aiGeneratorUi.autofillFailed'),
        variant: 'destructive'
      });
    }
  });

  const handleGenerate = () => {
    if (!formData.idea.trim()) {
      toast({
        title: t('admin.aiGenerator.requiredFieldMissing'),
        description: t('admin.aiGenerator.pleaseEnter', { field: t('admin.contentManagement.scenario.aiGeneratorUi.ideaField') }),
        variant: "destructive"
      });
      return;
    }
    
    generateMutation.mutate(formData);
  };

  return (
    <Fragment>
    <Dialog open={isOpen} onOpenChange={(open) => { setIsOpen(open); if (!open) { setAiFilledFields(new Set()); setShowResetConfirm(false); } }}>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <DialogTrigger asChild>
              <Button 
                variant="outline" 
                className="border-purple-600 text-purple-600 hover:bg-purple-50"
                data-testid="button-ai-generate"
              >
                <i className="fas fa-magic mr-2"></i>
                {t('admin.aiGenerator.generateWithAI')}
              </Button>
            </DialogTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t('admin.contentManagement.scenario.aiGeneratorUi.tooltip')}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-50">
        <DialogHeader className="bg-purple-600 -m-6 mb-4 p-6 rounded-t-lg">
          <DialogTitle className="text-white text-xl flex items-center gap-2">
            <i className="fas fa-magic"></i>
            {t('admin.aiGenerator.title')}
          </DialogTitle>
          <p className="text-purple-100 text-sm mt-1">{t('admin.contentManagement.scenario.aiGeneratorUi.subtitle')}</p>
        </DialogHeader>
        
        <div className="space-y-5">
          {/* 시나리오 아이디어 */}
          <div className="bg-white rounded-lg p-5 shadow-sm border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-4 flex items-center gap-2 pb-2 border-b border-slate-200">
              <i className="fas fa-lightbulb text-yellow-500"></i>
              {t('admin.contentManagement.scenario.aiGeneratorUi.ideaField')} <span className="text-red-500">*</span>
            </h3>
            <div>
              <Label htmlFor="idea" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                {t('admin.contentManagement.scenario.aiGeneratorUi.ideaPrompt')}
              </Label>
              <AutoResizeTextarea
                id="idea"
                value={formData.idea}
                onChange={(e) => setFormData(prev => ({ ...prev, idea: e.target.value }))}
                placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.ideaPlaceholder')}
                className="min-h-[100px] border-slate-300 focus:border-purple-500 focus:ring-purple-500 bg-white"
                data-testid="textarea-idea"
              />
              <div className="flex items-center justify-between mt-2">
                <p className="text-xs text-slate-500">{t('admin.contentManagement.scenario.aiGeneratorUi.ideaHint')}</p>
                <div className="flex items-center gap-2 shrink-0 ml-3">
                  {formData.idea.trim() && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowResetConfirm(true)}
                      className="text-slate-400 hover:text-red-500 hover:bg-red-50 px-2"
                    >
                      <X className="h-3.5 w-3.5 mr-1" />
                      {t('admin.contentManagement.scenario.aiGeneratorUi.resetAll')}
                    </Button>
                  )}
                  {aiFilledFields.size > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowResetAutoFilledConfirm(true)}
                      className="border-slate-300 text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5 mr-1.5" />
                      {t('admin.contentManagement.common.reset')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      if (!formData.idea.trim()) {
                        toast({ title: t('admin.contentManagement.scenario.aiGeneratorUi.enterIdeaFirst'), variant: 'destructive' });
                        return;
                      }
                      fillFieldsMutation.mutate(formData.idea);
                    }}
                    disabled={fillFieldsMutation.isPending}
                    className="border-purple-400 text-purple-600 hover:bg-purple-50"
                  >
                    {fillFieldsMutation.isPending ? (
                      <><Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />{t('admin.contentManagement.scenario.aiGeneratorUi.generating')}</>
                    ) : aiFilledFields.size > 0 ? (
                      <><RefreshCw className="h-3.5 w-3.5 mr-1.5" />{t('admin.contentManagement.scenario.aiGeneratorUi.regenerate')}</>
                    ) : (
                      <><i className="fas fa-magic mr-1.5"></i>{t('admin.contentManagement.scenario.aiGeneratorUi.generate')}</>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </div>
          
          {/* 플레이어 역할 */}
          <div className="bg-white rounded-lg p-5 shadow-sm border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-4 flex items-center gap-2 pb-2 border-b border-slate-200">
              <i className="fas fa-user-tie text-blue-600"></i>
              {t('admin.contentManagement.scenario.aiGeneratorUi.playerRole')} <span className="text-xs font-normal text-slate-400 ml-1">{t('admin.contentManagement.scenario.aiGeneratorUi.playerRoleOptional')}</span>
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="position" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                  {t('admin.aiGenerator.position')}
                </Label>
                <div className="relative">
                  <Input
                    id="position"
                    value={formData.playerRole.position}
                    onChange={(e) => {
                      clearAiFilled('playerRole.position');
                      setFormData(prev => ({ 
                        ...prev, 
                        playerRole: { ...prev.playerRole, position: e.target.value }
                      }));
                    }}
                    placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.positionPlaceholder')}
                    className={aiBorderClass('playerRole.position')}
                    data-testid="input-position"
                  />
                  {isAiFilled('playerRole.position') && <AIBadge />}
                </div>
              </div>
              
              <div>
                <Label htmlFor="department" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                  {t('admin.aiGenerator.department')}
                </Label>
                <div className="relative">
                  <Input
                    id="department"
                    value={formData.playerRole.department}
                    onChange={(e) => {
                      clearAiFilled('playerRole.department');
                      setFormData(prev => ({ 
                        ...prev, 
                        playerRole: { ...prev.playerRole, department: e.target.value }
                      }));
                    }}
                    placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.departmentPlaceholder')}
                    className={aiBorderClass('playerRole.department')}
                    data-testid="input-department"
                  />
                  {isAiFilled('playerRole.department') && <AIBadge />}
                </div>
              </div>
              
              <div>
                <Label htmlFor="experience" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                  {t('admin.aiGenerator.experienceLevel')}
                </Label>
                <div className="relative">
                  <Select 
                    value={formData.playerRole.experience} 
                    onValueChange={(value) => {
                      clearAiFilled('playerRole.experience');
                      setFormData(prev => ({ 
                        ...prev, 
                        playerRole: { ...prev.playerRole, experience: value }
                      }));
                    }}
                  >
                    <SelectTrigger className={aiBorderClass('playerRole.experience')}>
                      <SelectValue placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.experiencePlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {(['신입', '1년차', '3년차', '5년차', '10년차', '팀장급'] as const).map((exp) => (
                        <SelectItem key={exp} value={exp}>{t(`admin.contentManagement.scenario.aiGeneratorUi.experiences.${exp}`)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {isAiFilled('playerRole.experience') && <AIBadge />}
                </div>
              </div>
              
              <div>
                <Label htmlFor="responsibility" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                  {t('admin.aiGenerator.coreResponsibility')}
                </Label>
                <div className="relative">
                  <Input
                    id="responsibility"
                    value={formData.playerRole.responsibility}
                    onChange={(e) => {
                      clearAiFilled('playerRole.responsibility');
                      setFormData(prev => ({ 
                        ...prev, 
                        playerRole: { ...prev.playerRole, responsibility: e.target.value }
                      }));
                    }}
                    placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.responsibilityPlaceholder')}
                    className={aiBorderClass('playerRole.responsibility')}
                    data-testid="input-responsibility"
                  />
                  {isAiFilled('playerRole.responsibility') && <AIBadge />}
                </div>
              </div>
            </div>
          </div>

          {/* 페르소나 수 */}
          <div className="bg-white rounded-lg p-5 shadow-sm border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 mb-4 flex items-center gap-2 pb-2 border-b border-slate-200">
              <i className="fas fa-users text-green-600"></i>
              {t('admin.contentManagement.scenario.aiGeneratorUi.personaCount')}
            </h3>
            <div>
              <Select 
                value={formData.personaCount.toString()} 
                onValueChange={(value) => setFormData(prev => ({ ...prev, personaCount: Number(value) }))}
              >
                <SelectTrigger className="border-slate-300 focus:border-purple-500 focus:ring-purple-500 bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((count) => (
                    <SelectItem key={count} value={String(count)}>{t('admin.contentManagement.scenario.aiGeneratorUi.personCountUnit', { count })}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-slate-500 mt-1">
                {t('admin.aiGenerator.difficultyNote')}
              </p>
            </div>
          </div>

          {/* 고급 설정 토글 */}
          <div className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced(prev => !prev)}
              className="w-full p-5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
            >
              <span className="text-base font-bold text-slate-700 flex items-center gap-2">
                <i className="fas fa-sliders-h text-slate-500"></i>
                {t('admin.contentManagement.scenario.aiGeneratorUi.advancedSettings')} <span className="text-sm font-normal text-slate-400">{t('admin.contentManagement.scenario.aiGeneratorUi.advancedOptional')}</span>
              </span>
              {showAdvanced ? (
                <ChevronUp className="h-5 w-5 text-slate-400" />
              ) : (
                <ChevronDown className="h-5 w-5 text-slate-400" />
              )}
            </button>

            {showAdvanced && (
              <div className="px-5 pb-5 space-y-4 border-t border-slate-200">
                <div className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="industry" className="text-sm font-semibold text-slate-700 mb-1.5 block">{t('admin.aiGenerator.industry')}</Label>
                    <div className="relative">
                      <Input
                        id="industry"
                        value={formData.industry}
                        onChange={(e) => {
                          clearAiFilled('industry');
                          setFormData(prev => ({ ...prev, industry: e.target.value }));
                        }}
                        placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.industryPlaceholder')}
                        className={aiBorderClass('industry')}
                        data-testid="input-ai-industry"
                      />
                      {isAiFilled('industry') && <AIBadge />}
                    </div>
                  </div>
                </div>

                <div>
                  <Label htmlFor="situation" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                    {t('admin.aiGenerator.situationDescription')}
                  </Label>
                  <div className="relative">
                    <AutoResizeTextarea
                      id="situation"
                      value={formData.situation}
                      onChange={(e) => {
                        clearAiFilled('situation');
                        setFormData(prev => ({ ...prev, situation: e.target.value }));
                      }}
                      placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.situationPlaceholder')}
                      className={`min-h-[80px] ${aiBorderClass('situation')}`}
                      data-testid="textarea-situation"
                    />
                    {isAiFilled('situation') && <AIBadge />}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="timeline" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                      {t('admin.aiGenerator.timeConstraint')}
                    </Label>
                    <div className="relative">
                      <Input
                        id="timeline"
                        value={formData.timeline}
                        onChange={(e) => {
                          clearAiFilled('timeline');
                          setFormData(prev => ({ ...prev, timeline: e.target.value }));
                        }}
                        placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.timelinePlaceholder')}
                        className={aiBorderClass('timeline')}
                        data-testid="input-timeline"
                      />
                      {isAiFilled('timeline') && <AIBadge />}
                    </div>
                  </div>
                  
                  <div>
                    <Label htmlFor="stakes" className="text-sm font-semibold text-slate-700 mb-1.5 block">
                      {t('admin.aiGenerator.stakeholdersAndConflicts')}
                    </Label>
                    <div className="relative">
                      <Input
                        id="stakes"
                        value={formData.stakes}
                        onChange={(e) => {
                          clearAiFilled('stakes');
                          setFormData(prev => ({ ...prev, stakes: e.target.value }));
                        }}
                        placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.stakesPlaceholder')}
                        className={aiBorderClass('stakes')}
                        data-testid="input-stakes"
                      />
                      {isAiFilled('stakes') && <AIBadge />}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="conflictType" className="text-sm font-semibold text-slate-700 mb-1.5 block">{t('admin.aiGenerator.conflictType')}</Label>
                    <div className="relative">
                      <Select 
                        value={formData.conflictType} 
                        onValueChange={(value) => {
                          clearAiFilled('conflictType');
                          setFormData(prev => ({ ...prev, conflictType: value }));
                        }}
                      >
                        <SelectTrigger className={aiBorderClass('conflictType')}>
                          <SelectValue placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.conflictPlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {(['역할불명확', '업무우선순위충돌', '성과불균형인식', '세대차이', '소통오류', '의사결정방식차이', '리더십스타일차이', '성과독점', '정보독점', '책임떠넘기기', '업무방식차이', '개인목표조직목표불일치', '지식경험차이', '업무범위침범', '정치적갈등', '감정누적', '인정욕구미충족', '신뢰부족', '리소스경쟁', '다양성가치관차이'] as const).map((code) => (
                            <SelectItem key={code} value={code}>{t(`admin.contentManagement.scenario.aiGeneratorUi.conflicts.${code}`)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {isAiFilled('conflictType') && <AIBadge />}
                    </div>
                  </div>
                  
                  <div>
                    <Label htmlFor="objectiveType" className="text-sm font-semibold text-slate-700 mb-1.5 block">{t('admin.aiGenerator.goalType')}</Label>
                    <div className="relative">
                      <Select 
                        value={formData.objectiveType} 
                        onValueChange={(value) => {
                          clearAiFilled('objectiveType');
                          setFormData(prev => ({ ...prev, objectiveType: value }));
                        }}
                      >
                        <SelectTrigger className={aiBorderClass('objectiveType')}>
                          <SelectValue placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.objectivePlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                          {(['역할책임명확화', '우선순위협의', '공정평가기준수립', '세대간이해증진', '효과적소통정보공유', '의사결정표준화', '리더십스타일조정', '공로분배팀워크', '정보투명성공유', '책임소재명확화', '업무프로세스조정', '목표정렬', '전문성존중학습', '업무경계협력', '공정한조직문화', '신뢰회복감정해소', '기여도인정동기부여', '신뢰관계재구축', '리소스배분협의', '다양성포용성증진'] as const).map((code) => (
                            <SelectItem key={code} value={code}>{t(`admin.contentManagement.scenario.aiGeneratorUi.objectives.${code}`)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {isAiFilled('objectiveType') && <AIBadge />}
                    </div>
                  </div>
                </div>

                <div>
                  <Label htmlFor="skills" className="text-sm font-semibold text-slate-700 mb-1.5 block">{t('admin.contentManagement.scenario.aiGeneratorUi.skillsLabel')}</Label>
                  <div className="relative">
                    <Input
                      id="skills"
                      value={formData.skills}
                      onChange={(e) => {
                        clearAiFilled('skills');
                        setFormData(prev => ({ ...prev, skills: e.target.value }));
                      }}
                      placeholder={t('admin.contentManagement.scenario.aiGeneratorUi.skillsPlaceholder')}
                      className={aiBorderClass('skills')}
                      data-testid="input-skills"
                    />
                    {isAiFilled('skills') && <AIBadge />}
                  </div>
                </div>
              </div>
            )}
          </div>
          
          <div className="flex gap-2 pt-2">
            <Button 
              onClick={handleGenerate}
              disabled={generateMutation.isPending}
              className="flex-1 bg-purple-600 hover:bg-purple-700"
            >
              {generateMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  {t('admin.common.loading')}
                </>
              ) : (
                <>
                  <i className="fas fa-magic mr-2"></i>
                  {t('admin.contentManagement.scenario.aiGeneratorUi.complete')}
                </>
              )}
            </Button>
            <Button 
              type="button" 
              variant="outline"
              onClick={() => setIsOpen(false)}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <AlertDialog open={showResetConfirm} onOpenChange={setShowResetConfirm}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('admin.contentManagement.scenario.aiGeneratorUi.resetAll')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('admin.contentManagement.scenario.aiGeneratorUi.resetAllConfirm')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleResetAll}
            className="bg-red-600 hover:bg-red-700"
          >
            {t('common.confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={showResetAutoFilledConfirm} onOpenChange={setShowResetAutoFilledConfirm}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('admin.contentManagement.scenario.aiGeneratorUi.resetAiTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('admin.contentManagement.scenario.aiGeneratorUi.resetAiConfirm')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => { handleResetAutoFilled(); setShowResetAutoFilledConfirm(false); }}
            className="bg-red-600 hover:bg-red-700"
          >
            {t('common.confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </Fragment>
  );
}
