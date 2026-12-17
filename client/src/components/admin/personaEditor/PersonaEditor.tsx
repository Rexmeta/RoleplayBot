import React from 'react';
import { useTranslation } from 'react-i18next';
import { AudioLines, BookUser, Brain, Clapperboard, IdCard, Images, MessagesSquare, ScanFace, Settings2 } from 'lucide-react';
import { ContentEditor, ContentEditorRegion, type EditorSectionDef } from '../contentEditor/ContentEditor';

/** Persona-specific sections use the same translated navigation labels in desktop and mobile views. */
function buildPersonaEditorSections(t: (key: string) => string): readonly EditorSectionDef[] {
  const person = t('admin.personaManager.editor.groupPerson');
  const expression = t('admin.personaManager.editor.groupExpression');
  const publish = t('admin.personaManager.editor.groupPublish');
  return [
    { id: 'basic', label: t('admin.personaManager.section.basicInfo'), description: t('admin.personaManager.editor.basicDescription'), group: person, icon: IdCard },
    { id: 'personality', label: t('admin.personaManager.section.personalityTraits'), description: t('admin.personaManager.editor.personalityDescription'), group: person, icon: Brain },
    { id: 'background', label: t('admin.personaManager.section.backgroundInfo'), description: t('admin.personaManager.editor.backgroundSectionDescription'), group: person, icon: BookUser },
    { id: 'communication', label: t('admin.personaManager.section.communicationPatterns'), description: t('admin.personaManager.editor.communicationDescription'), group: person, icon: MessagesSquare },
    { id: 'voice', label: t('admin.personaManager.section.voiceAndGender'), description: t('admin.personaManager.editor.voiceSectionDescription'), group: person, icon: AudioLines },
    { id: 'images', label: t('admin.personaManager.section.expressionImages'), description: t('admin.personaManager.editor.imagesDescription'), group: expression, icon: Images },
    { id: 'avatar', label: t('admin.personaManager.editor.avatarSection'), description: t('admin.personaManager.editor.avatarDescription'), group: expression, icon: ScanFace },
    { id: 'video', label: t('admin.personaManager.editor.videoSection'), description: t('admin.personaManager.editor.videoDescription'), group: expression, icon: Clapperboard },
    { id: 'publish', label: t('admin.personaManager.editor.publishSection'), description: t('admin.personaManager.editor.publishDescription'), group: publish, icon: Settings2 },
  ];
}

export type PersonaEditorSection = 'basic' | 'personality' | 'background' | 'communication' | 'voice' | 'images' | 'avatar' | 'video' | 'publish';

export function PersonaEditorRegion({ section, children, id }: { section: PersonaEditorSection; children: React.ReactNode; id?: string }) {
  return <ContentEditorRegion sections={section} id={id} className="se-stack">{children}</ContentEditorRegion>;
}

export function PersonaEditor(props: {
  title: string; revision: string; baseline: string; pending: boolean; isNew: boolean;
  onClose: () => void; onSubmit: React.FormEventHandler<HTMLFormElement>; children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return <ContentEditor {...props} sections={buildPersonaEditorSections(t)} breadcrumb={t('admin.personaManager.title')} newTitle={t('admin.personaManager.newPersona')}
    formId="persona-editor-form" saveTestId="button-save-persona" testId="persona-editor" />;
}
