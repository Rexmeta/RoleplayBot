import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AlertCircle, Bot, ClipboardList, FileText, Gauge, ListChecks, MessagesSquare, Palette, Settings, Settings2, Sparkles } from "lucide-react";
import { FewShotLearningTab } from "../FewShotLearningTab";
import { ContentEditor, ContentEditorRegion, type EditorSectionDef } from "../contentEditor/ContentEditor";
import { EditorGroup, Field, FieldGrid, ToggleRow, AiGenerateButton } from "../contentEditor/EditorPrimitives";
import { AVAILABLE_ICONS, DIMENSION_TYPE_OPTIONS, RubricItemsEditor, getIconComponent, type ScoringRubric } from "./shared";

type Category = { id: string; name: string };

export type CriteriaSetFormData = {
  name: string; description: string; isDefault: boolean; isActive: boolean; categoryId: string;
  useDefaultDimensions: boolean; autoTranslate: boolean;
};

const getCriteriaSetSections = (t: (key: string) => string): readonly EditorSectionDef[] => [
  { id: 'basic', label: t('admin.contentManagement.evaluation.editor.setBasic'), description: t('admin.contentManagement.evaluation.editor.setBasicDescription'), group: t('admin.contentManagement.evaluation.editor.evaluationSet'), icon: FileText },
  { id: 'evaluation', label: t('admin.contentManagement.evaluation.editor.setEvaluation'), description: t('admin.contentManagement.evaluation.editor.setEvaluationDescription'), group: t('admin.contentManagement.evaluation.editor.evaluationSet'), icon: ListChecks },
  { id: 'publish', label: t('admin.contentManagement.evaluation.editor.publish'), description: t('admin.contentManagement.evaluation.editor.publishDescription'), group: t('admin.contentManagement.evaluation.editor.publishing'), icon: Settings2 },
];

/** Single create/edit implementation for an evaluation criteria set. */
export function CriteriaSetEditor({ isNew, formData, onChange, categories, pending, onClose, onSave, onTranslate, translatePending, canTranslate }: {
  isNew: boolean; formData: CriteriaSetFormData; onChange: (next: CriteriaSetFormData) => void; categories: Category[];
  pending: boolean; onClose: () => void; onSave: () => void; onTranslate: () => void; translatePending: boolean; canTranslate: boolean;
}) {
  const { t } = useTranslation();
  const sections = useMemo(() => getCriteriaSetSections(t), [t]);
  const patch = (next: Partial<CriteriaSetFormData>) => onChange({ ...formData, ...next });
  const idp = isNew ? '' : 'edit-';
  return (
    <ContentEditor
      title={formData.name}
      revision={JSON.stringify(formData)}
      pending={pending}
      isNew={isNew}
      sections={sections}
      breadcrumb={t('admin.contentManagement.evaluation.editor.breadcrumb')}
      newTitle={t('admin.contentManagement.evaluation.editor.newSet')}
      formId="evaluation-editor-form"
      saveTestId="button-save-evaluation"
      testId="evaluation-editor"
      saveLabel={isNew ? t('common.create') : t('common.save')}
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); onSave(); }}
    >
      <ContentEditorRegion sections="basic" className="se-stack">
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.setInfo')} description={t('admin.contentManagement.evaluation.editor.setInfoDescription')}>
          <Field label={t('admin.contentManagement.evaluation.editor.name')} htmlFor={`${idp}name`} required>
            <Input id={`${idp}name`} required value={formData.name} onChange={(e) => patch({ name: e.target.value })} placeholder={t('admin.contentManagement.evaluation.editor.setNamePlaceholder')} />
          </Field>
          <Field label={t('admin.contentManagement.evaluation.editor.description')} htmlFor={`${idp}description`} optional>
            <AutoResizeTextarea id={`${idp}description`} value={formData.description} onChange={(e) => patch({ description: e.target.value })} placeholder={t('admin.contentManagement.evaluation.editor.setDescriptionPlaceholder')} />
          </Field>
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="evaluation" className="se-stack">
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.scope')}>
          <Field label={t('admin.contentManagement.evaluation.editor.category')} htmlFor={`${idp}category`} hint={t('admin.contentManagement.evaluation.editor.categoryHint')}>
            <Select value={formData.categoryId || 'none'} onValueChange={(value) => patch({ categoryId: value === 'none' ? '' : value })}>
              <SelectTrigger id={`${idp}category`}><SelectValue placeholder={t('admin.contentManagement.evaluation.editor.noCategory')} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('admin.contentManagement.evaluation.editor.noCategory')}</SelectItem>
                {categories.map((cat) => <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </EditorGroup>
        {isNew ? (
          <EditorGroup title={t('admin.contentManagement.evaluation.editor.initialDimensions')} description={t('admin.contentManagement.evaluation.editor.initialDimensionsDescription')}>
            <ToggleRow id="useDefault" label={t('admin.contentManagement.evaluation.editor.includeDefaultDimensions')} checked={formData.useDefaultDimensions}
              description={formData.useDefaultDimensions ? t('admin.contentManagement.evaluation.editor.defaultDimensionsIncluded') : t('admin.contentManagement.evaluation.editor.startEmpty')}
              onCheckedChange={(checked) => patch({ useDefaultDimensions: checked })} />
          </EditorGroup>
        ) : (
          <EditorGroup title={t('admin.contentManagement.evaluation.editor.dimensions')} description={t('admin.contentManagement.evaluation.editor.dimensionsDescription')} flat>
            <p className="text-sm text-slate-500">{t('admin.contentManagement.evaluation.editor.expandSetHint')}</p>
          </EditorGroup>
        )}
      </ContentEditorRegion>

      <ContentEditorRegion sections="publish" className="se-stack">
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.status')}>
          {!isNew && <ToggleRow id="edit-isActive" label={t('admin.contentManagement.evaluation.editor.active')} checked={formData.isActive}
            description={formData.isActive ? t('admin.contentManagement.evaluation.editor.activeDescription') : t('admin.contentManagement.evaluation.editor.inactiveDescription')}
            onCheckedChange={(checked) => patch({ isActive: checked })} />}
          <ToggleRow id={isNew ? 'isDefault' : 'edit-isDefault'} label={t('admin.contentManagement.evaluation.editor.setDefault')} checked={formData.isDefault}
            description={t('admin.contentManagement.evaluation.editor.defaultDescription')}
            onCheckedChange={(checked) => patch({ isDefault: checked })} />
        </EditorGroup>
        <EditorGroup title={<span className="inline-flex items-center gap-2"><Sparkles className="h-4 w-4 text-amber-500" />{t('admin.evaluationCriteria.autoTranslate')}</span>}
          description={t('admin.evaluationCriteria.autoTranslateDescription')}>
          {isNew ? (
            <ToggleRow id="autoTranslate" label={t('admin.evaluationCriteria.autoTranslate')} checked={formData.autoTranslate} onCheckedChange={(checked) => patch({ autoTranslate: checked })} />
          ) : (
            <div>
              <Button type="button" variant="outline" size="sm" onClick={onTranslate} disabled={translatePending || !canTranslate}>
                {translatePending ? t('admin.common.loading') : t('admin.evaluationCriteria.triggerAutoTranslate')}
              </Button>
            </div>
          )}
        </EditorGroup>
      </ContentEditorRegion>
    </ContentEditor>
  );
}

export type DimensionFormData = {
  key: string; name: string; description: string; weight: number; dimensionType: 'core' | 'standard' | 'bonus';
  minScore: number; maxScore: number; icon: string; color: string; isActive: boolean;
  scoringRubric: ScoringRubric[]; evaluationPrompt: string;
};

const getDimensionSections = (t: (key: string) => string): readonly EditorSectionDef[] => [
  { id: 'basic', label: t('admin.contentManagement.evaluation.editor.basic'), description: t('admin.contentManagement.evaluation.editor.dimensionBasicDescription'), group: t('admin.contentManagement.evaluation.editor.dimension'), icon: FileText },
  { id: 'scoring', label: t('admin.contentManagement.evaluation.editor.scoring'), description: t('admin.contentManagement.evaluation.editor.scoringDescription'), group: t('admin.contentManagement.evaluation.editor.dimension'), icon: Gauge },
  { id: 'rubric', label: t('admin.contentManagement.evaluation.editor.rubric'), description: t('admin.contentManagement.evaluation.editor.rubricDescription'), group: t('admin.contentManagement.evaluation.editor.evaluationMethod'), icon: ClipboardList },
  { id: 'appearance', label: t('admin.contentManagement.evaluation.editor.appearance'), description: t('admin.contentManagement.evaluation.editor.appearanceDescription'), group: t('admin.contentManagement.evaluation.editor.publishing'), icon: Palette },
];

/** Add/edit implementation for an evaluation dimension, inside the shared editor shell. */
export function DimensionEditor({ isNew, dimensionId, formData, onChange, rubricOverview, onRubricOverviewChange, presetColors, pending, generating, onGenerate, onClose, onSave }: {
  isNew: boolean;
  /** Existing dimension id; enables the few-shot examples section (edit only). */
  dimensionId?: string;
  formData: DimensionFormData; onChange: (next: DimensionFormData) => void;
  rubricOverview: { positiveOverview: string; negativeOverview: string };
  onRubricOverviewChange: (next: { positiveOverview: string; negativeOverview: string }) => void;
  presetColors: string[]; pending: boolean; generating: boolean; onGenerate: () => void; onClose: () => void; onSave: () => void;
}) {
  const { t } = useTranslation();
  const patch = (next: Partial<DimensionFormData>) => onChange({ ...formData, ...next });
  const rangeInvalid = formData.minScore < 1 || formData.maxScore > 10 || formData.minScore >= formData.maxScore;
  const missingAnchors = formData.scoringRubric.filter(r => !r.behaviorAnchor?.trim()).length;
  const anchorsBlocking = formData.scoringRubric.length >= 5 && missingAnchors > 0;
  const noOverview = !rubricOverview.positiveOverview.trim() && !rubricOverview.negativeOverview.trim();
  const IconComp = getIconComponent(formData.icon || 'Star');
  const sections = useMemo(() => {
    const dimensionSections = getDimensionSections(t);
    return dimensionId
      ? [...dimensionSections.slice(0, 3), { id: 'fewshot', label: t('admin.contentManagement.evaluation.editor.fewShot'), description: t('admin.contentManagement.evaluation.editor.fewShotDescription'), group: t('admin.contentManagement.evaluation.editor.evaluationMethod'), icon: MessagesSquare }, dimensionSections[3]]
      : dimensionSections;
  }, [dimensionId, t]);
  return (
    <ContentEditor
      title={formData.name}
      revision={JSON.stringify({ formData, rubricOverview })}
      pending={pending}
      isNew={isNew}
      sections={sections}
      breadcrumb={t('admin.contentManagement.evaluation.editor.breadcrumb')}
      newTitle={t('admin.contentManagement.evaluation.editor.newDimension')}
      formId="evaluation-dimension-editor-form"
      saveTestId="button-save-evaluation-dimension"
      testId="evaluation-dimension-editor"
      saveDisabled={anchorsBlocking}
       footerActions={anchorsBlocking ? <span className="text-xs text-amber-700">{t('admin.contentManagement.evaluation.editor.missingAnchorCount', { count: missingAnchors })}</span> : undefined}
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); onSave(); }}
    >
      <ContentEditorRegion sections="basic" className="se-stack">
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.dimensionInfo')}>
          <FieldGrid>
            <Field label={t('admin.contentManagement.evaluation.editor.key')} htmlFor="dim-key" required hint={isNew ? undefined : t('admin.contentManagement.evaluation.editor.keyImmutable')}>
              <Input id="dim-key" required value={formData.key} onChange={(e) => patch({ key: e.target.value })} placeholder="clarityLogic" disabled={!isNew} />
            </Field>
            <Field label={t('admin.contentManagement.evaluation.editor.name')} htmlFor="dim-name" required>
              <Input id="dim-name" required value={formData.name} onChange={(e) => patch({ name: e.target.value })} placeholder={t('admin.contentManagement.evaluation.editor.dimensionNamePlaceholder')} />
            </Field>
          </FieldGrid>
          <Field label={t('admin.contentManagement.evaluation.editor.description')} htmlFor="dim-description" optional>
            <AutoResizeTextarea id="dim-description" value={formData.description} onChange={(e) => patch({ description: e.target.value })} placeholder={t('admin.contentManagement.evaluation.editor.dimensionDescriptionPlaceholder')} />
          </Field>
          <Field label={t('admin.contentManagement.evaluation.editor.dimensionType')} htmlFor="dim-type">
            <Select value={formData.dimensionType} onValueChange={(value: 'core' | 'standard' | 'bonus') => patch({ dimensionType: value })}>
              <SelectTrigger id="dim-type"><SelectValue /></SelectTrigger>
              <SelectContent>
                {DIMENSION_TYPE_OPTIONS.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>
                    <div className="flex items-center gap-2"><span className={opt.color}>{t(opt.labelKey)}</span><span className="text-xs text-slate-400">- {t(opt.descriptionKey)}</span></div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="scoring" className="se-stack">
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.weight')} description={t('admin.contentManagement.evaluation.editor.weightDescription')}
          actions={<span className="text-lg font-bold text-blue-600">{formData.weight}%</span>}>
          <Slider id="dim-weight" aria-label={t('admin.contentManagement.evaluation.editor.weightPercent')} min={0} max={100} step={5} value={[formData.weight]} onValueChange={(values) => patch({ weight: values[0] })} className="my-2" />
        </EditorGroup>
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.scoreRange')} description={t('admin.contentManagement.evaluation.editor.scoreRangeDescription')}>
          <FieldGrid>
            <Field label={t('admin.contentManagement.evaluation.editor.minimumScore')} htmlFor="dim-minScore">
              <Input id="dim-minScore" type="number" min={1} max={10} value={formData.minScore}
                onChange={(e) => patch({ minScore: parseInt(e.target.value) || 1 })}
                className={formData.minScore < 1 || formData.minScore >= formData.maxScore ? 'border-red-400 focus-visible:ring-red-400' : ''} />
            </Field>
            <Field label={t('admin.contentManagement.evaluation.editor.maximumScore')} htmlFor="dim-maxScore">
              <Input id="dim-maxScore" type="number" min={1} max={10} value={formData.maxScore}
                onChange={(e) => patch({ maxScore: parseInt(e.target.value) || 10 })}
                className={formData.maxScore > 10 || formData.minScore >= formData.maxScore ? 'border-red-400 focus-visible:ring-red-400' : ''} />
            </Field>
          </FieldGrid>
          {rangeInvalid && (
            <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{t('admin.contentManagement.evaluation.editor.invalidScoreRange')}</span>
            </div>
          )}
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="rubric" className="se-stack">
        {formData.scoringRubric.length < 5 && (
          <div className="flex items-center gap-2 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{t('admin.contentManagement.evaluation.editor.rubricMinimum', { count: formData.scoringRubric.length })}</span>
          </div>
        )}
        {anchorsBlocking && (
          <div className="flex items-center gap-2 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{t('admin.contentManagement.evaluation.editor.missingAnchors', { count: missingAnchors })}</span>
          </div>
        )}
        {formData.scoringRubric.length > 0 && (
          <EditorGroup title={<span className="inline-flex items-center gap-1.5"><Bot className="h-4 w-4 text-indigo-500" />{t('admin.contentManagement.evaluation.editor.behaviorAnchorOverview')}</span>}
            description={t('admin.contentManagement.evaluation.editor.behaviorAnchorOverviewDescription')}>
            <Field label={t('admin.contentManagement.evaluation.editor.positiveBehaviorOverview')} htmlFor="dim-positiveOverview">
              <AutoResizeTextarea id="dim-positiveOverview" value={rubricOverview.positiveOverview}
                onChange={(e) => onRubricOverviewChange({ ...rubricOverview, positiveOverview: e.target.value })}
                className="text-xs min-h-[52px]"
                placeholder={t('admin.contentManagement.evaluation.editor.positiveBehaviorPlaceholder')} />
            </Field>
            <Field label={t('admin.contentManagement.evaluation.editor.negativeBehaviorOverview')} htmlFor="dim-negativeOverview">
              <AutoResizeTextarea id="dim-negativeOverview" value={rubricOverview.negativeOverview}
                onChange={(e) => onRubricOverviewChange({ ...rubricOverview, negativeOverview: e.target.value })}
                className="text-xs min-h-[52px]"
                placeholder={t('admin.contentManagement.evaluation.editor.negativeBehaviorPlaceholder')} />
            </Field>
          <AiGenerateButton block variant="primary" label={t('admin.contentManagement.evaluation.editor.generateRubric')} loadingLabel={t('admin.contentManagement.evaluation.editor.generatingRubric')} loading={generating}
            disabled={noOverview || generating} blockedReason={noOverview ? t('admin.contentManagement.evaluation.editor.enterOverviewFirst') : undefined}
              onClick={onGenerate} />
          </EditorGroup>
        )}
        <RubricItemsEditor rubric={formData.scoringRubric} onChange={(updated) => patch({ scoringRubric: updated })} />
        <EditorGroup title={<span className="inline-flex items-center gap-2">{t('admin.contentManagement.evaluation.editor.evaluationPrompt')}<Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-amber-300 text-amber-600 bg-amber-50">{t('admin.contentManagement.evaluation.editor.aiOnly')}</Badge></span>}
          description={t('admin.contentManagement.evaluation.editor.evaluationPromptDescription')}>
          <AutoResizeTextarea id="dim-evaluationPrompt" aria-label={t('admin.contentManagement.evaluation.editor.evaluationPrompt')} value={formData.evaluationPrompt}
            onChange={(e) => patch({ evaluationPrompt: e.target.value })}
            className="font-mono text-xs bg-slate-50 border-dashed"
            placeholder={t('admin.contentManagement.evaluation.editor.evaluationPromptPlaceholder')} />
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="appearance" className="se-stack">
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.display')}>
          <FieldGrid>
            <Field label={t('admin.contentManagement.evaluation.editor.icon')} htmlFor="dim-icon">
              <Popover>
                <PopoverTrigger asChild>
                  <Button id="dim-icon" type="button" variant="outline" className="w-full justify-start gap-2">
                    <IconComp className="h-4 w-4" /><span>{formData.icon || t('admin.contentManagement.evaluation.editor.selectIcon')}</span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-80 p-3" align="start">
                  <div className="grid grid-cols-6 gap-2">
                    {AVAILABLE_ICONS.map(({ name, icon: Ico }) => (
                      <Button key={name} type="button" aria-label={name} variant={formData.icon === name ? "default" : "ghost"} size="icon" className="h-9 w-9" onClick={() => patch({ icon: name })}>
                        <Ico className="h-4 w-4" />
                      </Button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            </Field>
            <Field label={t('admin.contentManagement.evaluation.editor.color')} htmlFor="dim-color">
              <Popover>
                <PopoverTrigger asChild>
                  <Button id="dim-color" type="button" variant="outline" className="w-full justify-between px-3">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <div className="w-4 h-4 rounded-full shrink-0 border border-slate-200" style={{ backgroundColor: formData.color || '#6366f1' }} />
                      <span className="truncate text-xs font-mono">{formData.color || '#6366f1'}</span>
                    </div>
                    <Settings className="h-4 w-4 opacity-50 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[220px] p-3" align="end">
                  <div className="space-y-3">
                    <div className="grid grid-cols-4 gap-2">
                      {presetColors.map((color) => (
                        <button key={color} type="button" aria-label={color} title={color}
                          className={`w-8 h-8 rounded-md border border-slate-200 hover:scale-110 transition-transform ${formData.color === color ? 'ring-2 ring-slate-950 ring-offset-1' : ''}`}
                          style={{ backgroundColor: color }} onClick={() => patch({ color })} />
                      ))}
                    </div>
                    <div className="flex items-center gap-2 pt-2 border-t">
                      <Input type="color" value={formData.color || '#6366f1'} onChange={(e) => patch({ color: e.target.value })} className="w-10 h-8 p-1 cursor-pointer shrink-0 border-none bg-transparent" />
                      <Input type="text" value={formData.color || '#6366f1'} onChange={(e) => patch({ color: e.target.value })} className="h-8 text-xs font-mono" placeholder="#000000" />
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            </Field>
          </FieldGrid>
        </EditorGroup>
        <EditorGroup title={t('admin.contentManagement.evaluation.editor.status')}>
          <ToggleRow id="dim-isActive" label={t('admin.contentManagement.evaluation.editor.active')} checked={formData.isActive}
            description={formData.isActive ? t('admin.contentManagement.evaluation.editor.dimensionActiveDescription') : t('admin.contentManagement.evaluation.editor.dimensionInactiveDescription')}
            onCheckedChange={(checked) => patch({ isActive: checked })} />
        </EditorGroup>
      </ContentEditorRegion>

      {dimensionId && (
        <ContentEditorRegion sections="fewshot" className="se-stack">
          {/* Few-shot rows save independently; keep Enter in their inputs from submitting the dimension form. */}
          <div onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); }}>
            <FewShotLearningTab dimensionId={dimensionId} />
          </div>
        </ContentEditorRegion>
      )}
    </ContentEditor>
  );
}
