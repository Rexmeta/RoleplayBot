import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { CULTURE_DIMENSIONS, isSystemCultureProfile, newCultureValues } from "@shared/cultureMap";
import type { CultureProfile, CultureProfileInput, CultureSource } from "@shared/cultureMap";
import { AlertTriangle, BookMarked, IdCard, Plus, Settings2, SlidersHorizontal, Trash2 } from "lucide-react";
import { ContentEditor, ContentEditorRegion, type EditorSectionDef } from "../contentEditor/ContentEditor";
import { EditorGroup, Field, FieldGrid, ToggleRow } from "../contentEditor/EditorPrimitives";
import { CultureOriginNotice } from "./CultureOriginNotice";

export const emptyCultureProfile = (): CultureProfileInput => ({
  name: "", country: "", region: "", description: "", dimensions: newCultureValues(), sources: [], visibility: "private",
});

export function validateCultureProfile(draft: CultureProfileInput, translate?: (key: string) => string): string {
  if (!draft.name.trim() || !draft.country.trim()) return translate?.("cultureMap.form.validationRequired") ?? "프로필 이름과 국가/지역을 입력해 주세요.";
  if (draft.sources.some(source => !source.title.trim() || !/^https?:\/\//i.test(source.url))) {
    return translate?.("cultureMap.form.validationSources") ?? "출처 제목과 유효한 HTTP(S) URL을 확인해 주세요.";
  }
  return "";
}

function getCultureProfileSections(t: (key: string) => string): readonly EditorSectionDef[] {
  return [
    { id: "basic", label: t("cultureMap.form.sections.basic"), description: t("cultureMap.form.sections.basicDescription"), group: t("cultureMap.form.groups.profile"), icon: IdCard },
    { id: "dimensions", label: t("cultureMap.form.sections.dimensions"), description: t("cultureMap.form.sections.dimensionsDescription"), group: t("cultureMap.form.groups.profile"), icon: SlidersHorizontal },
    { id: "sources", label: t("cultureMap.form.sections.sources"), description: t("cultureMap.form.sections.sourcesDescription"), group: t("cultureMap.form.groups.sources"), icon: BookMarked },
    { id: "publish", label: t("cultureMap.form.sections.publish"), description: t("cultureMap.form.sections.publishDescription"), group: t("cultureMap.form.groups.publish"), icon: Settings2 },
  ];
}

type Props = {
  draft: CultureProfileInput;
  onChange: (draft: CultureProfileInput) => void;
  isAdmin: boolean;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  errorText: string;
  editing?: CultureProfile | null;
  readOnly?: boolean;
  duplicatePending?: boolean;
  onDuplicate?: () => void;
  /** @deprecated The form always renders in the shared full-screen editor shell. */
  inDialog?: boolean;
  nameInputRef?: Ref<HTMLInputElement>;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/** Single create/edit/inspect implementation. Must be rendered inside a <Dialog>. */
export function CultureProfileForm({
  draft, onChange, isAdmin, saving, onSave, onCancel, errorText,
  editing = null, readOnly = false, duplicatePending = false, onDuplicate,
  nameInputRef, onOpenAutoFocus, onCloseAutoFocus,
}: Props) {
  const { t } = useTranslation();
  const prefix = useId();
  const fieldId = (field: string) => `${prefix}-${field}`;
  const isSystem = !!editing && isSystemCultureProfile(editing);
  const setField = <K extends keyof CultureProfileInput>(key: K, value: CultureProfileInput[K]) =>
    onChange({ ...draft, [key]: value });
  const updateSource = (index: number, patch: Partial<CultureSource>) =>
    setField("sources", draft.sources.map((source, i) => i === index ? { ...source, ...patch } : source));

  const notice = <div className="se-stack mb-4 space-y-3">
    {errorText && <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{errorText}</div>}
    {isSystem && <div className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-slate-50 p-3 text-sm"><span>{t("cultureMap.form.systemReadOnly")}</span><Button type="button" variant="outline" size="sm" disabled={duplicatePending || saving} onClick={onDuplicate}>{t("cultureMap.form.duplicateAndEdit")}</Button></div>}
    {readOnly && !isSystem && <p className="rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">{t("cultureMap.form.sharedAdminOnly")}</p>}
  </div>;

  return (
    <ContentEditor
      title={editing ? draft.name || editing.name : draft.name}
      revision={JSON.stringify(draft)}
      pending={saving}
      isNew={!editing}
      readOnly={readOnly}
      sections={getCultureProfileSections(key => t(key))}
      breadcrumb="Culture Map"
      newTitle={t("cultureMap.form.newTitle")}
      formId="culture-profile-editor-form"
      saveTestId="button-save-culture-profile"
      testId="culture-profile-editor"
      saveLabel={editing ? t("cultureMap.form.saveChanges") : t("cultureMap.form.create")}
      notice={notice}
      onClose={onCancel}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
      onSubmit={event => { event.preventDefault(); if (!readOnly && !saving) onSave(); }}
    >
      <ContentEditorRegion sections="basic" className="se-stack">
        <div className="mb-4"><CultureOriginNotice origin={draft.origin} /></div>
        {editing?.assessment && <p className="mb-4 rounded border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-950">{editing.assessment.notice}</p>}
        <EditorGroup title={t("cultureMap.form.profileIdentity")} description={t("cultureMap.form.profileIdentityDescription")}>
          <FieldGrid>
            <Field label={t("cultureMap.form.name")} htmlFor={fieldId("name")}><Input ref={nameInputRef} id={fieldId("name")} required value={draft.name} maxLength={150} onChange={event => setField("name", event.target.value)} /></Field>
            <Field label={t("cultureMap.form.country")} htmlFor={fieldId("country")}><Input id={fieldId("country")} required value={draft.country} maxLength={100} onChange={event => setField("country", event.target.value)} /></Field>
            <Field label={t("cultureMap.form.regionContext")} htmlFor={fieldId("region")}><Input id={fieldId("region")} value={draft.region} maxLength={100} onChange={event => setField("region", event.target.value)} /></Field>
          </FieldGrid>
          <Field label={t("cultureMap.form.description")} htmlFor={fieldId("description")}><AutoResizeTextarea id={fieldId("description")} value={draft.description} maxLength={2000} rows={3} onChange={event => setField("description", event.target.value)} /></Field>
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="dimensions" className="se-stack">
        <EditorGroup title={<>{t("cultureMap.form.sections.dimensions")} <span className="text-xs font-normal text-slate-500">(0–100)</span></>} description={t("cultureMap.form.dimensionDescription")}>
          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">{CULTURE_DIMENSIONS.map(dimension => (
            <div key={dimension.key}>
              <div className="mb-1 flex justify-between text-sm"><Label htmlFor={fieldId(dimension.key)}>{t(`cultureMap.dimensions.${dimension.key}.label`)}</Label><output htmlFor={fieldId(dimension.key)} className="font-mono text-xs text-slate-600">{draft.dimensions[dimension.key]}</output></div>
              <input id={fieldId(dimension.key)} aria-label={t("cultureMap.form.dimensionScore", { dimension: t(`cultureMap.dimensions.${dimension.key}.label`) })} type="range" min="0" max="100" step="1" value={draft.dimensions[dimension.key]} onChange={event => setField("dimensions", { ...draft.dimensions, [dimension.key]: Number(event.target.value) })} className="w-full accent-teal-700" />
              <div className="flex justify-between text-[11px] text-slate-500"><span>{t(`cultureMap.dimensions.${dimension.key}.low`)}</span><span>{t(`cultureMap.dimensions.${dimension.key}.high`)}</span></div>
            </div>
          ))}</div>
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="sources" className="se-stack">
        <EditorGroup title={t("cultureMap.form.sections.sources")} description={t("cultureMap.form.sourcesDescription")}
          actions={<Button type="button" variant="outline" size="sm" disabled={readOnly || draft.sources.length >= 20} onClick={() => setField("sources", [...draft.sources, { title: "", url: "", locator: "", note: "" }])}><Plus className="mr-1 h-4 w-4" />{t("cultureMap.form.addSource")}</Button>}>
          {draft.sources.length === 0 && <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">{t("cultureMap.form.noSources")}</p>}
          {draft.sources.map((source, index) => <div key={index} className="grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
            <Input aria-label={t("cultureMap.form.sourceField", { index: index + 1, field: t("cultureMap.form.sourceTitle") })} required value={source.title} placeholder={t("cultureMap.form.sourceTitle")} onChange={event => updateSource(index, { title: event.target.value })} />
            <Input aria-label={t("cultureMap.form.sourceField", { index: index + 1, field: "URL" })} required type="url" pattern="https?://.+" value={source.url} placeholder="https://" onChange={event => updateSource(index, { url: event.target.value })} />
            <Input aria-label={t("cultureMap.form.sourceField", { index: index + 1, field: t("cultureMap.form.sourceLocation") })} value={source.locator} placeholder={t("cultureMap.form.sourceLocation")} onChange={event => updateSource(index, { locator: event.target.value })} />
            <div className="flex gap-2"><Input aria-label={t("cultureMap.form.sourceField", { index: index + 1, field: t("cultureMap.form.sourceNote") })} value={source.note} placeholder={t("cultureMap.form.sourceNote")} onChange={event => updateSource(index, { note: event.target.value })} /><Button type="button" variant="ghost" aria-label={t("cultureMap.form.sourceDelete", { index: index + 1 })} onClick={() => setField("sources", draft.sources.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></Button></div>
          </div>)}
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="publish" className="se-stack">
        <EditorGroup title={t("cultureMap.form.visibility")}>
          {isAdmin
            ? <ToggleRow id={fieldId("visibility")} label={t("cultureMap.form.sharedProfile")} description={draft.visibility === "shared" ? t("cultureMap.form.sharedDescription") : t("cultureMap.form.privateDescription")}
                checked={draft.visibility === "shared"} onCheckedChange={checked => setField("visibility", checked ? "shared" : "private")} />
            : <p className="text-sm text-slate-600">{draft.visibility === "shared" ? t("cultureMap.form.sharedStatus") : t("cultureMap.form.privateStatus")} {t("cultureMap.form.visibilityAdminOnly")}</p>}
          {editing && <p className="text-xs text-slate-500">{t("cultureMap.form.saveVersion", { version: editing.version })}</p>}
        </EditorGroup>
      </ContentEditorRegion>
    </ContentEditor>
  );
}
