import React from 'react';
import { useTranslation } from 'react-i18next';
import { AudioLines, BookUser, Brain, Clapperboard, IdCard, Images, MessagesSquare, ScanFace, Settings2 } from 'lucide-react';
import { ContentEditor, ContentEditorRegion, type EditorSectionDef } from '../contentEditor/ContentEditor';

/** Persona-specific section map rendered inside the shared content editor shell. */
const PERSONA_SECTIONS = [
  { id: 'basic', key: 'basic', group: 'person', icon: IdCard },
  { id: 'personality', key: 'personality', group: 'person', icon: Brain },
  { id: 'background', key: 'background', group: 'person', icon: BookUser },
  { id: 'communication', key: 'communication', group: 'person', icon: MessagesSquare },
  { id: 'voice', key: 'voice', group: 'person', icon: AudioLines },
  { id: 'images', key: 'images', group: 'expression', icon: Images },
  { id: 'avatar', key: 'avatar', group: 'expression', icon: ScanFace },
  { id: 'video', key: 'video', group: 'expression', icon: Clapperboard },
  { id: 'publish', key: 'publishSection', group: 'publish', icon: Settings2 },
] as const;

export type PersonaEditorSection = 'basic' | 'personality' | 'background' | 'communication' | 'voice' | 'images' | 'avatar' | 'video' | 'publish';

export function PersonaEditorRegion({ section, children, id }: { section: PersonaEditorSection; children: React.ReactNode; id?: string }) {
  return <ContentEditorRegion sections={section} id={id} className="se-stack">{children}</ContentEditorRegion>;
}

export function PersonaEditor(props: {
  title: string; revision: string; baseline: string; pending: boolean; isNew: boolean;
  onClose: () => void; onSubmit: React.FormEventHandler<HTMLFormElement>; children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const sections: EditorSectionDef[] = PERSONA_SECTIONS.map(({ id, key, group, icon }) => ({
    id,
    label: t(`admin.contentManagement.editorPersona.sections.${key}.label`),
    description: t(`admin.contentManagement.editorPersona.sections.${key}.description`),
    group: t(`admin.contentManagement.editorPersona.groups.${group}`),
    icon,
  }));
  return <ContentEditor {...props} sections={sections}
    breadcrumb={t('admin.contentManagement.editorPersona.breadcrumb')}
    newTitle={t('admin.contentManagement.editorPersona.newTitle')}
    formId="persona-editor-form" saveTestId="button-save-persona" testId="persona-editor" />;
}
