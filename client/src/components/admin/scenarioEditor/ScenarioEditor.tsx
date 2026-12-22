import React from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Flag, Image, ListChecks, MessagesSquare, Settings2, Users, Workflow } from 'lucide-react';
import { ContentEditor, ContentEditorRegion, useContentEditorNavigation, revealContentEditorTarget, type EditorSectionDef } from '../contentEditor/ContentEditor';

export type { EditorSectionDef } from '../contentEditor/ContentEditor';

export const EDITOR_SECTIONS = [
  { id: 'basic', labelKey: 'basic', groupKey: 'content', icon: FileText },
  { id: 'situation', labelKey: 'situation', groupKey: 'content', icon: MessagesSquare },
  { id: 'actors', labelKey: 'actors', groupKey: 'content', icon: Users },
  { id: 'goals', labelKey: 'goals', groupKey: 'content', icon: Flag },
  { id: 'flow', labelKey: 'flowSection', groupKey: 'flow', icon: Workflow },
  { id: 'assessment', labelKey: 'assessment', groupKey: 'flow', icon: ListChecks },
  { id: 'media', labelKey: 'media', groupKey: 'publish', icon: Image },
  { id: 'publish', labelKey: 'publishSection', groupKey: 'publish', icon: Settings2 },
] as const;
export type EditorSection = typeof EDITOR_SECTIONS[number]['id'];

/** Backward-compatible aliases: the shell itself lives in admin/contentEditor. */
export const useScenarioEditorNavigation = useContentEditorNavigation;
export const revealScenarioEditorTarget = revealContentEditorTarget;
export const ScenarioEditorRegion = ContentEditorRegion;

/** Thin wrapper keeping the scenario defaults stable. */
export function ScenarioEditor({ sections, breadcrumb, newTitle,
  formId = 'scenario-editor-form', saveTestId = 'button-save-scenario', ...rest }: {
  title: string; revision: string; pending: boolean; onClose: () => void;
  onSubmit: React.FormEventHandler<HTMLFormElement>; children: React.ReactNode; isNew: boolean;
  sections?: readonly EditorSectionDef[]; breadcrumb?: string; newTitle?: string; formId?: string; saveTestId?: string;
  baseline?: string; testId?: string;
}) {
  const { t } = useTranslation();
  const translatedDefaults: EditorSectionDef[] = EDITOR_SECTIONS.map(({ id, labelKey, groupKey, icon }) => ({
    id,
    label: t(`admin.contentManagement.editorScenario.sections.${labelKey}.label`),
    description: t(`admin.contentManagement.editorScenario.sections.${labelKey}.description`),
    group: t(`admin.contentManagement.editorScenario.groups.${groupKey}`),
    icon,
  }));
  return <ContentEditor {...rest} sections={sections ?? translatedDefaults}
    breadcrumb={breadcrumb ?? t('admin.contentManagement.editorScenario.breadcrumb')}
    newTitle={newTitle ?? t('admin.contentManagement.editorScenario.newTitle')}
    formId={formId} saveTestId={saveTestId} />;
}
