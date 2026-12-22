import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AutoResizeTextarea } from '@/components/ui/auto-resize-textarea';
import { Label } from '@/components/ui/label';
import { Gauge, ListChecks, MessageSquare, Plus, X } from 'lucide-react';
import { ContentEditorRegion, EditorDialog, EditorGroup, Field, submitWith, type EditorSectionDef } from '@/components/admin/contentEditor';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { CONTENT_LOCALES, toContentLocale, type ContentLocale } from '@shared/contentLocale';

const SUPPORTED_LANGUAGE_NAMES: Record<ContentLocale, string> = { ko: '한국어', en: 'English', ja: '日本語', zh: '中文' };

interface DifficultyGuidelines {
  level: number;
  name: string;
  description: string;
  responseLength: string;
  tone: string;
  pressure: string;
  feedback: string;
  constraints: string[];
}

export function DifficultySettingsTab() {
  const { t, i18n } = useTranslation();
  const [language, setLanguage] = useState<ContentLocale>(() => toContentLocale(i18n.language) ?? 'ko');
  const difficultySections: readonly EditorSectionDef[] = [
    { id: 'overview', label: t('admin.contentManagement.difficulty.sections.overview.label'), description: t('admin.contentManagement.difficulty.sections.overview.description'), group: t('admin.contentManagement.difficulty.group'), icon: Gauge },
    { id: 'behavior', label: t('admin.contentManagement.difficulty.sections.behavior.label'), description: t('admin.contentManagement.difficulty.sections.behavior.description'), group: t('admin.contentManagement.difficulty.group'), icon: MessageSquare },
    { id: 'constraints', label: t('admin.contentManagement.difficulty.sections.constraints.label'), description: t('admin.contentManagement.difficulty.sections.constraints.description'), group: t('admin.contentManagement.difficulty.group'), icon: ListChecks },
  ];
  const { toast } = useToast();
  const [editingLevel, setEditingLevel] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<DifficultyGuidelines | null>(null);

  const { data: currentSettings, isLoading, isError, refetch } = useQuery<Record<number, DifficultyGuidelines>>({
    queryKey: ['/api/admin/difficulty-settings', language],
    queryFn: async () => {
      const res = await apiRequest('GET', `/api/admin/difficulty-settings?lang=${language}`);
      return res.json();
    },
    staleTime: 1000 * 60 * 5,
  });

  const saveMutation = useMutation({
    mutationFn: async ({ level, settings }: { level: number; settings: DifficultyGuidelines }) => {
      const res = await apiRequest('PUT', `/api/admin/difficulty-settings/${level}?lang=${language}`, settings);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: t('admin.difficultySettings.saveComplete'), description: t('admin.difficultySettings.saveCompleteDesc') });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/difficulty-settings'] });
      setEditingLevel(null);
      setEditForm(null);
    },
    onError: (error: any) => {
      toast({ title: t('admin.difficultySettings.saveFailed'), description: error.message || t('admin.difficultySettings.saveFailedDesc'), variant: 'destructive' });
    }
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', `/api/admin/difficulty-settings/reset?lang=${language}`, {});
      return res.json();
    },
    onSuccess: () => {
      toast({ title: t('admin.difficultySettings.resetComplete'), description: t('admin.difficultySettings.resetCompleteDesc') });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/difficulty-settings'] });
    },
    onError: (error: any) => {
      toast({ title: t('admin.difficultySettings.resetFailed'), description: error.message || t('admin.difficultySettings.resetFailedDesc'), variant: 'destructive' });
    }
  });

  const handleEdit = (level: number) => {
    setEditingLevel(level);
    if (!currentSettings) return;
    setEditForm({ ...currentSettings[level] });
  };

  const handleCancel = () => {
    setEditingLevel(null);
    setEditForm(null);
  };

  const handleSave = () => {
    if (!editForm || editingLevel === null) return;
    saveMutation.mutate({ level: editingLevel, settings: editForm });
  };

  const handleConstraintChange = (index: number, value: string) => {
    if (!editForm) return;
    const newConstraints = [...editForm.constraints];
    newConstraints[index] = value;
    setEditForm({ ...editForm, constraints: newConstraints });
  };

  const handleAddConstraint = () => {
    if (!editForm) return;
    setEditForm({ ...editForm, constraints: [...editForm.constraints, ''] });
  };

  const handleRemoveConstraint = (index: number) => {
    if (!editForm) return;
    const newConstraints = editForm.constraints.filter((_, i) => i !== index);
    setEditForm({ ...editForm, constraints: newConstraints });
  };

  const levelColors: Record<number, string> = {
    1: 'bg-green-100 text-green-800 border-green-300',
    2: 'bg-blue-100 text-blue-800 border-blue-300',
    3: 'bg-orange-100 text-orange-800 border-orange-300',
    4: 'bg-red-100 text-red-800 border-red-300'
  };

  const levelIcons: Record<number, string> = {
    1: 'fa-seedling',
    2: 'fa-leaf',
    3: 'fa-fire',
    4: 'fa-bolt'
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <i className="fas fa-spinner fa-spin text-2xl text-slate-400"></i>
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {t('admin.difficultySettings.loadFailed')}
        <Button type="button" variant="outline" size="sm" className="ml-2" onClick={() => refetch()}>{t('admin.contentManagement.overrideUi.retry')}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-800">{t('admin.difficultySettings.title')}</h2>
          <p className="text-sm text-slate-600 mt-1">
            {t('admin.difficultySettings.tabDescription')}
          </p>
        </div>
        <div className="flex items-center gap-2">
        <Label htmlFor="difficulty-language" className="text-xs text-slate-600">{t('admin.difficultySettings.contentLanguage')}</Label>
        <select id="difficulty-language" value={language} data-testid="select-difficulty-language"
          onChange={(e) => setLanguage(e.target.value as ContentLocale)}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm">
          {CONTENT_LOCALES.map((code) => (
            <option key={code} value={code}>{SUPPORTED_LANGUAGE_NAMES[code]}</option>
          ))}
        </select>
        <Button 
          variant="outline" 
          onClick={() => resetMutation.mutate()}
          disabled={resetMutation.isPending}
          data-testid="button-reset-difficulty"
        >
          <i className="fas fa-undo mr-2"></i>
          {t('admin.difficultySettings.resetToDefault')}
        </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[1, 2, 3, 4].map((level) => {
          const settings = currentSettings?.[level];
          return (
            <Card key={level} className={`border-2 ${levelColors[level]}`} data-testid={`card-difficulty-level-${level}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-2">
                    <i className={`fas ${levelIcons[level]}`}></i>
                    Level {level}: <span>{settings?.name}</span>
                  </CardTitle>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => handleEdit(level)} data-testid={`button-edit-${level}`} aria-label={t('admin.contentManagement.difficulty.editLevel', { level })}>
                      <i className="fas fa-edit"></i>
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label className="text-xs font-semibold text-slate-600">{t('admin.difficultySettings.form.description')}</Label>
                  <p className="text-sm mt-1">{settings?.description}</p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-600">{t('admin.difficultySettings.form.responseLength')}</Label>
                  <p className="text-sm mt-1">{settings?.responseLength}</p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-600">{t('admin.difficultySettings.form.tone')}</Label>
                  <p className="text-sm mt-1">{settings?.tone}</p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-600">{t('admin.difficultySettings.form.pressure')}</Label>
                  <p className="text-sm mt-1">{settings?.pressure}</p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-600">{t('admin.difficultySettings.form.feedback')}</Label>
                  <p className="text-sm mt-1">{settings?.feedback}</p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-600">{t('admin.difficultySettings.form.constraintsCount', { count: settings?.constraints?.length || 0 })}</Label>
                    <ul className="text-sm mt-1 space-y-1">
                      {settings?.constraints?.slice(0, 3).map((constraint, index) => (
                        <li key={index} className="flex items-start gap-2">
                          <span className="text-slate-400">•</span>
                          <span>{constraint}</span>
                        </li>
                      ))}
                      {(settings?.constraints?.length || 0) > 3 && (
                        <li className="text-slate-500 text-xs">{t('admin.difficultySettings.form.moreConstraints', { count: (settings?.constraints?.length || 0) - 3 })}</li>
                      )}
                    </ul>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <EditorDialog
        open={editingLevel !== null && !!editForm}
        editorKey={`difficulty-${language}-${editingLevel}`}
        title={editForm ? `Level ${editForm.level}: ${editForm.name}` : ''}
        newTitle={t('admin.difficultySettings.title')}
        breadcrumb={t('admin.difficultySettings.title')}
        isNew={false}
        revision={JSON.stringify(editForm)}
        pending={saveMutation.isPending}
        onClose={handleCancel}
        onSubmit={submitWith(handleSave)}
        sections={difficultySections}
        formId="difficulty-editor-form"
        saveTestId={`button-save-${editingLevel}`}
        closeTestId={`button-cancel-${editingLevel}`}
        saveLabel={t('common.save')}
      >
        {editForm && editingLevel !== null && <>
          <ContentEditorRegion sections="overview">
            <EditorGroup title={t('admin.contentManagement.difficulty.levelTitle', { level: editingLevel })} description={t('admin.contentManagement.difficulty.levelDescription')}>
              <Field label={t('admin.contentManagement.difficulty.name')} htmlFor="difficulty-name" required>
                <Input id="difficulty-name" required value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  data-testid={`input-difficulty-name-${editingLevel}`} />
              </Field>
              <Field label={t('admin.difficultySettings.form.description')} htmlFor="difficulty-description">
                <AutoResizeTextarea id="difficulty-description" value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  data-testid={`input-difficulty-description-${editingLevel}`} />
              </Field>
              <Field label={t('admin.difficultySettings.form.responseLength')} htmlFor="difficulty-response-length">
                <AutoResizeTextarea id="difficulty-response-length" value={editForm.responseLength}
                  onChange={(e) => setEditForm({ ...editForm, responseLength: e.target.value })}
                  data-testid={`input-difficulty-responseLength-${editingLevel}`} />
              </Field>
            </EditorGroup>
          </ContentEditorRegion>
          <ContentEditorRegion sections="behavior">
            <EditorGroup title={t('admin.contentManagement.difficulty.behaviorTitle')} description={t('admin.contentManagement.difficulty.behaviorDescription')}>
              <Field label={t('admin.difficultySettings.form.tone')} htmlFor="difficulty-tone">
                <AutoResizeTextarea id="difficulty-tone" value={editForm.tone}
                  onChange={(e) => setEditForm({ ...editForm, tone: e.target.value })}
                  data-testid={`input-difficulty-tone-${editingLevel}`} />
              </Field>
              <Field label={t('admin.difficultySettings.form.pressure')} htmlFor="difficulty-pressure">
                <AutoResizeTextarea id="difficulty-pressure" value={editForm.pressure}
                  onChange={(e) => setEditForm({ ...editForm, pressure: e.target.value })}
                  data-testid={`input-difficulty-pressure-${editingLevel}`} />
              </Field>
              <Field label={t('admin.difficultySettings.form.feedback')} htmlFor="difficulty-feedback">
                <AutoResizeTextarea id="difficulty-feedback" value={editForm.feedback}
                  onChange={(e) => setEditForm({ ...editForm, feedback: e.target.value })}
                  data-testid={`input-difficulty-feedback-${editingLevel}`} />
              </Field>
            </EditorGroup>
          </ContentEditorRegion>
          <ContentEditorRegion sections="constraints">
            <EditorGroup title={t('admin.difficultySettings.form.constraintsCount', { count: editForm.constraints.length })}
              actions={<Button type="button" size="sm" variant="outline" onClick={handleAddConstraint} data-testid={`button-add-constraint-${editingLevel}`}>
                <Plus className="mr-1 h-4 w-4" />{t('admin.difficultySettings.form.addConstraint')}
              </Button>}>
              {editForm.constraints.length === 0 && <p className="text-sm text-slate-500">{t('admin.contentManagement.difficulty.noConstraints')}</p>}
              {editForm.constraints.map((constraint, index) => (
                <div key={index} className="flex items-start gap-2">
                  <AutoResizeTextarea value={constraint} aria-label={t('admin.contentManagement.difficulty.constraintLabel', { index: index + 1 })}
                    onChange={(e) => handleConstraintChange(index, e.target.value)} className="flex-1"
                    data-testid={`input-difficulty-constraint-${editingLevel}-${index}`} />
                  <Button type="button" size="sm" variant="ghost" onClick={() => handleRemoveConstraint(index)}
                    className="text-red-600 hover:text-red-700" aria-label={t('admin.contentManagement.difficulty.deleteConstraint', { index: index + 1 })}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </EditorGroup>
          </ContentEditorRegion>
        </>}
      </EditorDialog>

      <Card className="bg-blue-50 border-blue-200">
        <CardContent className="py-4">
          <div className="flex items-start gap-3">
            <i className="fas fa-info-circle text-blue-500 mt-1"></i>
            <div>
              <h4 className="font-semibold text-blue-800">{t('admin.difficultySettings.guide.title')}</h4>
              <ul className="text-sm text-blue-700 mt-2 space-y-1">
                <li>• <strong>Level 1</strong>: {t('admin.difficultySettings.guide.level1')}</li>
                <li>• <strong>Level 2</strong>: {t('admin.difficultySettings.guide.level2')}</li>
                <li>• <strong>Level 3</strong>: {t('admin.difficultySettings.guide.level3')}</li>
                <li>• <strong>Level 4</strong>: {t('admin.difficultySettings.guide.level4')}</li>
              </ul>
              <p className="text-sm text-blue-600 mt-2">
                {t('admin.difficultySettings.guide.applyNote')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
