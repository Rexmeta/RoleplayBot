import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronRight, Lock, Save, X } from 'lucide-react';
import { DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AutoResizeTextareaHeightProvider } from '@/components/ui/auto-resize-textarea';
import { focusSectionHeading, LeaveConfirmDialog, SectionMobileNav, SectionPager, SectionSidebar, useBeforeUnloadGuard, type SectionDef } from './sectionNavigation';
import '../scenarioEditor/scenario-editor.css';

/** Section definition shared by every full-screen content editor (scenario, persona, rubric, culture profile). */
export type EditorSectionDef = SectionDef;

type EditorNavigation = { active: string; reveal: (id: string) => void };
const Navigation = createContext<EditorNavigation | null>(null);
export const useContentEditorNavigation = () => useContext(Navigation);
const REVEAL_EVENT = 'scenario-editor-reveal';
export function revealContentEditorTarget(id: string) {
  document.getElementById(id)?.dispatchEvent(new CustomEvent(REVEAL_EVENT, { bubbles: true, detail: { id } }));
}

/** Keep every section mounted: local builder state must survive navigation. */
export function ContentEditorRegion({ sections, children, className, id }: {
  sections: string | string[]; children: React.ReactNode; className?: string; id?: string;
}) {
  const navigation = useContentEditorNavigation();
  const allowed: string[] = typeof sections === 'string' ? [sections] : sections;
  const hidden = !!navigation && !allowed.includes(navigation.active);
  return <div id={id} data-scenario-editor-section={allowed[0]} hidden={hidden}
    className={className} style={hidden ? { display: 'none' } : className ? undefined : { display: 'contents' }}>{children}</div>;
}

export type ContentEditorProps = {
  title: string; revision: string; pending: boolean; onClose: () => void;
  onSubmit: React.FormEventHandler<HTMLFormElement>; children: React.ReactNode; isNew: boolean;
  sections: readonly EditorSectionDef[]; breadcrumb: string; newTitle: string; formId: string; saveTestId?: string;
  /** Test id for the header close button. */
  closeTestId?: string;
  /** Controlled clean revision (e.g. after background auto-save). Defaults to the revision at mount. */
  baseline?: string; testId?: string;
  /** Inspect-only mode: fields are disabled, save is hidden, no dirty warning. */
  readOnly?: boolean;
  /** Disable save (and Ctrl+S) without hiding it, e.g. while required business rules are unmet. */
  saveDisabled?: boolean;
  saveLabel?: React.ReactNode;
  breadcrumbMode?: React.ReactNode;
  headerActions?: React.ReactNode;
  footerActions?: React.ReactNode;
  /** Rendered above section content, outside the read-only fieldset (notices, errors, duplicate actions). */
  notice?: React.ReactNode;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

export function ContentEditor({ title, revision, pending, onClose, onSubmit, children, isNew, sections, breadcrumb, newTitle,
  formId, saveTestId, closeTestId, baseline: baselineOverride, testId, readOnly = false, saveDisabled = false, saveLabel,
  breadcrumbMode, headerActions, footerActions, notice, onOpenAutoFocus, onCloseAutoFocus }: ContentEditorProps) {
  const { t } = useTranslation();
  const [active, setActive] = useState(sections[0].id);
  const [initialBaseline] = useState(revision);
  const baseline = baselineOverride ?? initialBaseline;
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [invalidMessage, setInvalidMessage] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLFormElement>(null);
  const firstInvalid = useRef(false);
  const dirty = !readOnly && baseline !== revision;
  const canSave = !readOnly && !pending && !saveDisabled;
  const section = sections.find(s => s.id === active) ?? sections[0];
  const requestClose = () => { if (!pending) dirty ? setConfirmLeave(true) : onClose(); };
  const navigate = (id: string) => {
    setActive(id);
    scroll.current?.scrollTo?.({ top: 0, behavior: 'auto' });
    focusSectionHeading(root.current, '[data-editor-heading]');
  };
  const reveal = (id: string) => {
    const element = document.getElementById(id);
    if (!element || !root.current?.contains(element)) return;
    const region = element.closest<HTMLElement>('[data-scenario-editor-section]');
    if (region?.dataset.scenarioEditorSection) setActive(region.dataset.scenarioEditorSection);
    for (let parent: HTMLElement | null = element; parent && parent !== root.current; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    requestAnimationFrame(() => element.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  };
  useEffect(() => {
    const handle = (event: Event) => reveal((event as CustomEvent<{ id: string }>).detail.id);
    // Radix may attach the portal after the first effect; reveal() fences to the mounted editor.
    document.addEventListener(REVEAL_EVENT, handle);
    return () => document.removeEventListener(REVEAL_EVENT, handle);
  }, []);
  useBeforeUnloadGuard(dirty);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        if (document.querySelector('[role="alertdialog"]') ||
          Array.from(document.querySelectorAll('[role="dialog"]')).some(dialog => dialog !== root.current)) return;
        event.preventDefault();
        if (canSave) scroll.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [canSave]);
  const statusText = pending
    ? t('admin.contentManagement.workspace.saving')
    : readOnly
      ? t('admin.contentManagement.workspace.editorReadOnly')
      : dirty
        ? t('admin.contentManagement.workspace.unsavedStatus')
        : isNew
          ? newTitle
          : t('admin.contentManagement.workspace.unchanged');

  return <DialogContent ref={root} className="scenario-editor" data-testid={testId}
    onEscapeKeyDown={event => { event.preventDefault(); requestClose(); }}
    onPointerDownOutside={event => event.preventDefault()}
    onInteractOutside={event => event.preventDefault()}
    onOpenAutoFocus={onOpenAutoFocus} onCloseAutoFocus={onCloseAutoFocus}>
    <Navigation.Provider value={{ active, reveal }}>
      <AutoResizeTextareaHeightProvider value={Infinity}>
        <header className="scenario-editor-header">
          <div className="scenario-editor-bar">
            <div className="min-w-0 flex-1">
              <div className="scenario-editor-breadcrumb">{breadcrumb} <ChevronRight size={12} /> {breadcrumbMode ?? (readOnly ? t('admin.contentManagement.workspace.modeInspect') : isNew ? t('admin.contentManagement.workspace.modeCreate') : t('admin.contentManagement.workspace.modeEdit'))}</div>
              <DialogTitle className="scenario-editor-title">{title || newTitle}</DialogTitle>
              <DialogDescription className="sr-only">
                {readOnly ? t('admin.contentManagement.workspace.readOnlyDescription') : t('admin.contentManagement.workspace.editDescription')}
              </DialogDescription>
            </div>
            <span className={`scenario-editor-status ${dirty ? 'is-dirty' : ''}`} role="status">
              {readOnly && <Lock size={13} aria-hidden="true" className="mr-1 inline" />}{statusText}
            </span>
            {headerActions}
            <button type="button" className="scenario-editor-button" onClick={requestClose} disabled={pending} aria-label={t('admin.contentManagement.workspace.closeEditorAria')} data-testid={closeTestId}><X size={16} /><span className="hidden sm:inline">{t('admin.contentManagement.workspace.close')}</span></button>
            {!readOnly && <button type="submit" form={formId} className="scenario-editor-button primary" disabled={!canSave} data-testid={saveTestId}><Save size={16} />{pending ? t('admin.contentManagement.workspace.saving') : (saveLabel ?? t('admin.contentManagement.workspace.save'))}</button>}
          </div>
          <SectionMobileNav sections={sections} active={active} onSelect={navigate} label={t('admin.contentManagement.workspace.editorSections')} />
        </header>
        <form ref={scroll} id={formId} className="scenario-editor-scroll"
          onSubmit={event => { if (!canSave) { event.preventDefault(); return; } setInvalidMessage(''); onSubmit(event); }}
          onInvalidCapture={event => {
            event.preventDefault();
            if (firstInvalid.current) return;
            firstInvalid.current = true;
            const field = event.target as HTMLInputElement;
            setInvalidMessage(field.validationMessage || t('admin.contentManagement.workspace.checkRequiredFields'));
            const region = field.closest<HTMLElement>('[data-scenario-editor-section]');
            if (region?.dataset.scenarioEditorSection) setActive(region.dataset.scenarioEditorSection);
            for (let parent = field.parentElement; parent && parent !== root.current; parent = parent.parentElement) {
              if (parent instanceof HTMLDetailsElement) parent.open = true;
            }
            requestAnimationFrame(() => { field.focus(); field.scrollIntoView?.({ block: 'center' }); firstInvalid.current = false; });
          }}>
          <div className="scenario-editor-layout">
            <SectionSidebar sections={sections} active={active} onSelect={navigate} label={t('admin.contentManagement.workspace.editorSections')} />
            <main className="scenario-editor-main">
              <div className="scenario-editor-heading"><h2 data-editor-heading tabIndex={-1}>{section.label}</h2><p>{section.description}</p></div>
              {invalidMessage && <div role="alert" className="scenario-editor-validation">{invalidMessage}</div>}
              {notice}
              {/* One consistent fence: nothing is editable while saving or in inspect-only mode. */}
              <fieldset disabled={pending || readOnly} className="contents min-w-0 border-0 p-0 m-0">{children}</fieldset>
            </main>
          </div>
        </form>
        <footer className="scenario-editor-footer">
          <span className="scenario-editor-footer-status">{readOnly ? t('admin.contentManagement.workspace.readOnlyFooter') : dirty ? t('admin.contentManagement.workspace.dirtyEditorFooter') : <><Check size={15} />{t('admin.contentManagement.workspace.cleanEditorFooter')}</>}</span>
          <div className="flex items-center gap-2">
            {footerActions}
            <SectionPager sections={sections} active={section.id} onSelect={navigate} />
          </div>
        </footer>
        <LeaveConfirmDialog open={confirmLeave} onOpenChange={setConfirmLeave} onConfirm={onClose} />
      </AutoResizeTextareaHeightProvider>
    </Navigation.Provider>
  </DialogContent>;
}
