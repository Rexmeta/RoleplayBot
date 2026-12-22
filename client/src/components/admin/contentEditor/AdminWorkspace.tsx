import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronRight, Info, X } from 'lucide-react';
import {
  focusSectionHeading, LeaveConfirmDialog, SectionMobileNav, SectionPager, SectionSidebar,
  sectionPanelId, sectionTabId, useBeforeUnloadGuard, type SectionDef,
} from './sectionNavigation';
import '../scenarioEditor/scenario-editor.css';

/**
 * `view`: a hub of independent actions (tables, toggles that save immediately, dialogs). No page-level Save.
 * `form`: the section holds drafts that the page saves explicitly (see `headerActions`).
 */
export type WorkspaceSectionDef = SectionDef & { kind?: 'view' | 'form' };

type PanelContext = { active: string; mounted: ReadonlySet<string>; idPrefix: string };
const Panels = createContext<PanelContext | null>(null);

/**
 * Section content. Only the active section is mounted, plus (with `keepVisited`) sections already
 * visited, so costly/provider panels are never eagerly mounted and drafts in visited panels survive.
 */
export function WorkspacePanel({ id, children, className = 'space-y-6' }: { id: string; children: React.ReactNode; className?: string }) {
  const ctx = useContext(Panels);
  if (!ctx) return <>{children}</>;
  const isActive = ctx.active === id;
  if (!isActive && !ctx.mounted.has(id)) return null;
  return <div role="tabpanel" id={sectionPanelId(ctx.idPrefix, id)} aria-labelledby={sectionTabId(ctx.idPrefix, id)}
    hidden={!isActive} data-workspace-panel={id} className={className}>{children}</div>;
}

type Target = { kind: 'section'; id: string } | { kind: 'close' };

export type AdminWorkspaceProps = {
  title: string; breadcrumb: string; sections: readonly WorkspaceSectionDef[];
  active: string; onActiveChange: (id: string) => void;
  /** Close/back action. Defaults to browser history back (or home). */
  onClose?: () => void; closeLabel?: string;
  /** Unsaved drafts that would be lost by leaving the current section or page. */
  dirty?: boolean; dirtyLabel?: string;
  /** A save is running: navigation and close are blocked until it settles. */
  pending?: boolean;
  /** Called after the user confirms discarding drafts; restore drafts to their clean baseline here. */
  onDiscard?: (sectionId: string) => void;
  /** Keep visited sections mounted (hidden) instead of unmounting them. */
  keepVisited?: boolean;
  headerActions?: React.ReactNode; sectionActions?: React.ReactNode;
  /** Rendered above the desktop section list. */
  navHeader?: React.ReactNode;
  /** Rendered between the section heading and its content (filters, notices). */
  toolbar?: React.ReactNode;
  /** Overrides the footer explanation for the active section. */
  footerNote?: React.ReactNode;
  /** Hides the active section title and description above its content. */
  hideSectionHeading?: boolean;
  idPrefix?: string; testId?: string; children: React.ReactNode;
};

const defaultClose = () => {
  if (window.history.length > 1) window.history.back();
  else window.location.assign('/');
};

export function AdminWorkspace({ title, breadcrumb, sections, active, onActiveChange, onClose = defaultClose, closeLabel,
  dirty = false, dirtyLabel, pending = false, onDiscard, keepVisited = false,
  headerActions, sectionActions, navHeader, toolbar, footerNote, hideSectionHeading = false,
  idPrefix = 'workspace', testId, children }: AdminWorkspaceProps) {
  const root = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();
  const closeText = closeLabel ?? t('admin.contentManagement.workspace.close');
  const [visited, setVisited] = useState<Set<string>>(() => new Set([active]));
  const [target, setTarget] = useState<Target | null>(null);
  const section = sections.find(s => s.id === active) ?? sections[0];
  const isForm = section.kind === 'form';
  useBeforeUnloadGuard(dirty || pending);

  // AppHeader is independently sticky. Measure it instead of assuming a fixed height:
  // language, zoom, and responsive actions can all change the available top offset.
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const appHeader = node.previousElementSibling;
    const workspaceHeader = node.querySelector<HTMLElement>(':scope > header');
    const measure = () => {
      const appHeight = appHeader instanceof HTMLElement && getComputedStyle(appHeader).position === 'sticky'
        ? appHeader.getBoundingClientRect().height : 0;
      node.style.setProperty('--workspace-app-header-height', `${appHeight}px`);
      node.style.setProperty('--workspace-header-height', `${workspaceHeader?.getBoundingClientRect().height ?? 0}px`);
      node.style.scrollMarginTop = `${appHeight}px`;
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (appHeader) observer?.observe(appHeader);
    if (workspaceHeader) observer?.observe(workspaceHeader);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  useEffect(() => {
    if (keepVisited) setVisited(prev => prev.has(active) ? prev : new Set(prev).add(active));
  }, [active, keepVisited]);

  const commit = (next: Target) => {
    if (next.kind === 'close') { onClose(); return; }
    if (next.id === active) return;
    onActiveChange(next.id);
    root.current?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    focusSectionHeading(root.current, '[data-workspace-heading]');
  };
  const request = (next: Target) => {
    if (pending) return;
    if (next.kind === 'section' && next.id === active) return;
    if (dirty) { setTarget(next); return; }
    commit(next);
  };
  const discardAndContinue = () => {
    const next = target;
    setTarget(null);
    onDiscard?.(active);
    // Remount the discarded section fresh next time so no stale draft survives.
    setVisited(prev => { const copy = new Set(prev); copy.delete(active); return copy; });
    if (next) commit(next);
  };
  const select = (id: string) => request({ kind: 'section', id });
  const tabs = { idPrefix, testIdPrefix: 'tab-' };
  const status = pending ? t('admin.contentManagement.workspace.saving') : dirty ? (dirtyLabel ?? t('admin.contentManagement.workspace.unsavedStatus')) : isForm ? t('admin.contentManagement.workspace.unchanged') : t('admin.contentManagement.workspace.readOnly');
  const footer = footerNote ?? (pending
    ? t('admin.contentManagement.workspace.pendingFooter')
    : dirty ? t('admin.contentManagement.workspace.dirtyFooter')
    : isForm ? <><Check size={15} />{t('admin.contentManagement.workspace.savedFooter')}</>
    : <><Info size={15} />{t('admin.contentManagement.workspace.viewFooter')}</>);

  return <div ref={root} className="admin-workspace" data-testid={testId}>
    <header className="scenario-editor-header">
      <div className="scenario-editor-bar">
        <div className="min-w-0 flex-1">
          <div className="scenario-editor-breadcrumb">{breadcrumb} <ChevronRight size={12} aria-hidden="true" /> {section.group}</div>
          <h1 className="scenario-editor-title">{title}</h1>
        </div>
        <span className={`scenario-editor-status ${dirty ? 'is-dirty' : ''}`} role="status" data-testid="workspace-status">{status}</span>
        {headerActions}
        <button type="button" className="scenario-editor-button" onClick={() => request({ kind: 'close' })} disabled={pending}
           aria-label={closeText} data-testid="workspace-close"><X size={16} aria-hidden="true" /><span className="hidden sm:inline">{closeText}</span></button>
      </div>
       <SectionMobileNav sections={sections} active={section.id} onSelect={select} label={t('admin.contentManagement.workspace.navigationLabel', { title })} tabs={tabs} disabled={pending} />
    </header>
    <div className="admin-workspace-body">
      <div className="scenario-editor-layout">
         <SectionSidebar header={navHeader} sections={sections} active={section.id} onSelect={select} label={t('admin.contentManagement.workspace.navigationLabel', { title })} tabs={tabs} disabled={pending} />
        <main className="scenario-editor-main">
          {(!hideSectionHeading || sectionActions) && <div className="scenario-editor-heading">
            {!hideSectionHeading && <div className="min-w-0">
              <h2 data-workspace-heading tabIndex={-1}>{section.label}</h2>
              <p>{section.description}</p>
            </div>}
            {sectionActions && <div className="flex shrink-0 flex-wrap items-center gap-2">{sectionActions}</div>}
          </div>}
          {toolbar && <div className="admin-workspace-toolbar">{toolbar}</div>}
          <Panels.Provider value={{ active: section.id, mounted: keepVisited ? visited : new Set(), idPrefix }}>
            {children}
          </Panels.Provider>
        </main>
      </div>
    </div>
    <footer className="scenario-editor-footer">
      <div className="admin-workspace-footer-inner">
        <span className="scenario-editor-footer-status">{footer}</span>
        <div className="flex items-center gap-2">
          <SectionPager sections={sections} active={section.id} onSelect={select} disabled={pending} />
        </div>
      </div>
    </footer>
    <LeaveConfirmDialog open={!!target} onOpenChange={open => { if (!open) setTarget(null); }} onConfirm={discardAndContinue}
      title={target?.kind === 'close' ? t('admin.contentManagement.workspace.leaveCloseTitle') : t('admin.contentManagement.workspace.leaveSectionTitle')}
      description={t('admin.contentManagement.workspace.leaveDescription', { section: section.label })}
      confirmLabel={target?.kind === 'close' ? t('admin.contentManagement.workspace.leaveCloseConfirm') : t('admin.contentManagement.workspace.leaveSectionConfirm')} />
  </div>;
}
