import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { CULTURE_DIMENSIONS, isSystemCultureProfile, newCultureValues } from "@shared/cultureMap";
import type { CultureProfile, CultureProfileInput, CultureSource, CultureTranslatedField } from "@shared/cultureMap";
import { AlertTriangle, BookMarked, IdCard, Plus, Settings2, SlidersHorizontal, Trash2 } from "lucide-react";
import { ContentEditor, ContentEditorRegion, type EditorSectionDef } from "../contentEditor/ContentEditor";
import { EditorGroup, Field, FieldGrid, ToggleRow } from "../contentEditor/EditorPrimitives";
import { useLocalizedCulture } from "./useLocalizedCulture";
import { CultureOriginNotice } from "./CultureOriginNotice";

export const emptyCultureProfile = (): CultureProfileInput => ({
  name: "", country: "", region: "", description: "", dimensions: newCultureValues(), sources: [], visibility: "private",
});

export function validateCultureProfile(draft: CultureProfileInput, translate: (key: string) => string): string {
  if (!draft.name.trim() || !draft.country.trim()) return translate("admin.contentManagement.cultureManager.form.validationRequired");
  if (draft.sources.some(source => !source.title.trim() || !/^https?:\/\//i.test(source.url))) {
    return translate("admin.contentManagement.cultureManager.form.validationSources");
  }
  return "";
}

export const getCultureProfileSections = (t: (key: string) => string): readonly EditorSectionDef[] => [
  { id: "basic", label: t("admin.contentManagement.cultureManager.form.basicTitle"), description: t("admin.contentManagement.cultureManager.form.basicDescription"), group: t("admin.contentManagement.cultureManager.form.profileGroup"), icon: IdCard },
  { id: "dimensions", label: t("admin.contentManagement.cultureManager.form.dimensionsTitle"), description: t("admin.contentManagement.cultureManager.form.dimensionsDescription"), group: t("admin.contentManagement.cultureManager.form.profileGroup"), icon: SlidersHorizontal },
  { id: "sources", label: t("admin.contentManagement.cultureManager.form.sourcesTitle"), description: t("admin.contentManagement.cultureManager.form.sourcesDescription"), group: t("admin.contentManagement.cultureManager.form.sourcesGroup"), icon: BookMarked },
  { id: "publish", label: t("admin.contentManagement.cultureManager.form.publishTitle"), description: t("admin.contentManagement.cultureManager.form.publishDescription"), group: t("admin.contentManagement.cultureManager.form.publishGroup"), icon: Settings2 },
];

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
  const localize = useLocalizedCulture();
  // Read-only views show the display language; editable fields keep the stored base text.
  const shown = readOnly ? localize({ ...draft, ownerId: editing?.ownerId, assessment: editing?.assessment }) : draft;
  const prefix = useId();
  const fieldId = (field: string) => `${prefix}-${field}`;
  const isSystem = !!editing && isSystemCultureProfile(editing);
  const setField = <K extends keyof CultureProfileInput>(key: K, value: CultureProfileInput[K]) =>
    onChange({ ...draft, [key]: value });
  const setTranslation = (language: "ko" | "en", field: CultureTranslatedField, value: string) =>
    setField("translations", { ...draft.translations, [language]: { ...draft.translations?.[language], [field]: value } });
  const translationLabel = (language: "ko" | "en", field: CultureTranslatedField) =>
    t(`admin.contentManagement.cultureManager.form.translationFields.${field}`, { language: t(`admin.contentManagement.cultureManager.form.languageNames.${language}`) });
  const updateSource = (index: number, patch: Partial<CultureSource>) =>
    setField("sources", draft.sources.map((source, i) => i === index ? { ...source, ...patch } : source));

  const notice = <div className="se-stack mb-4 space-y-3">
    {errorText && <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{errorText}</div>}
    {isSystem && <div className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-slate-50 p-3 text-sm"><span>{t("admin.contentManagement.cultureManager.form.systemReadOnly")}</span><Button type="button" variant="outline" size="sm" disabled={duplicatePending || saving} onClick={onDuplicate}>{t("admin.contentManagement.cultureManager.form.duplicate")}</Button></div>}
    {readOnly && !isSystem && <p className="rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">{t("admin.contentManagement.cultureManager.form.sharedReadOnly")}</p>}
  </div>;

  return (
    <ContentEditor
      title={editing ? shown.name || localize(editing).name : shown.name}
      revision={JSON.stringify(draft)}
      pending={saving}
      isNew={!editing}
      readOnly={readOnly}
      sections={getCultureProfileSections(t)}
      breadcrumb="Culture Map"
      newTitle={t("admin.contentManagement.cultureManager.form.newTitle")}
      formId="culture-profile-editor-form"
      saveTestId="button-save-culture-profile"
      testId="culture-profile-editor"
      saveLabel={t(editing ? "admin.contentManagement.cultureManager.form.save" : "admin.contentManagement.cultureManager.form.create")}
      notice={notice}
      onClose={onCancel}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
      onSubmit={event => { event.preventDefault(); if (!readOnly && !saving) onSave(); }}
    >
      <ContentEditorRegion sections="basic" className="se-stack">
        <div className="mb-4"><CultureOriginNotice origin={draft.origin} /></div>
        {editing?.assessment && <p className="mb-4 rounded border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-950">{localize(editing).assessment?.notice}</p>}
        <EditorGroup title={t("admin.contentManagement.cultureManager.form.identityTitle")} description={t("admin.contentManagement.cultureManager.form.identityDescription")}>
          <FieldGrid>
            <Field label={t("admin.contentManagement.cultureManager.form.name")} htmlFor={fieldId("name")}><Input ref={nameInputRef} id={fieldId("name")} required value={shown.name} maxLength={150} onChange={event => setField("name", event.target.value)} /></Field>
            <Field label={t("admin.contentManagement.cultureManager.form.country")} htmlFor={fieldId("country")}><Input id={fieldId("country")} required value={shown.country} maxLength={100} onChange={event => setField("country", event.target.value)} /></Field>
            <Field label={t("admin.contentManagement.cultureManager.form.region")} htmlFor={fieldId("region")}><Input id={fieldId("region")} value={shown.region} maxLength={100} onChange={event => setField("region", event.target.value)} /></Field>
          </FieldGrid>
          <Field label={t("admin.contentManagement.cultureManager.form.description")} htmlFor={fieldId("description")}><AutoResizeTextarea id={fieldId("description")} value={shown.description} maxLength={2000} rows={3} onChange={event => setField("description", event.target.value)} /></Field>
        </EditorGroup>
        {!readOnly && <EditorGroup title={t("admin.contentManagement.cultureManager.form.translationsTitle")} description={t("admin.contentManagement.cultureManager.form.translationsDescription")}>
          {(["ko", "en"] as const).map(language => (
            <fieldset key={language} className="space-y-3 rounded-md border border-slate-200 p-3">
              <legend className="px-1 text-sm font-medium">{t(`admin.contentManagement.cultureManager.form.displayLanguage.${language}`)}</legend>
              <FieldGrid>
                {(["name", "country", "region"] as const).map(field => (
                  <Field key={field} label={translationLabel(language, field)} htmlFor={fieldId(`${language}-${field}`)}>
                    <Input id={fieldId(`${language}-${field}`)} value={draft.translations?.[language]?.[field] ?? ""} maxLength={field === "name" ? 150 : 100} onChange={event => setTranslation(language, field, event.target.value)} />
                  </Field>
                ))}
              </FieldGrid>
              <Field label={translationLabel(language, "description")} htmlFor={fieldId(`${language}-description`)}>
                <AutoResizeTextarea id={fieldId(`${language}-description`)} value={draft.translations?.[language]?.description ?? ""} maxLength={2000} rows={2} onChange={event => setTranslation(language, "description", event.target.value)} />
              </Field>
            </fieldset>
          ))}
        </EditorGroup>}
      </ContentEditorRegion>

      <ContentEditorRegion sections="dimensions" className="se-stack">
        <EditorGroup title={<>{t("admin.contentManagement.cultureManager.form.dimensionsTitle")} <span className="text-xs font-normal text-slate-500">(0–100)</span></>} description={t("admin.contentManagement.cultureManager.form.dimensionDescription")}>
          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">{CULTURE_DIMENSIONS.map(dimension => (
            <div key={dimension.key}>
              <div className="mb-1 flex justify-between text-sm"><Label htmlFor={fieldId(dimension.key)}>{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`)}</Label><output htmlFor={fieldId(dimension.key)} className="font-mono text-xs text-slate-600">{draft.dimensions[dimension.key]}</output></div>
              <input id={fieldId(dimension.key)} aria-label={t("admin.contentManagement.cultureManager.form.score", { dimension: t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.label`) })} type="range" min="0" max="100" step="1" value={draft.dimensions[dimension.key]} onChange={event => setField("dimensions", { ...draft.dimensions, [dimension.key]: Number(event.target.value) })} className="w-full accent-teal-700" />
              <div className="flex justify-between text-[11px] text-slate-500"><span>{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.low`)}</span><span>{t(`admin.contentManagement.cultureManager.comparison.dimensions.${dimension.key}.high`)}</span></div>
            </div>
          ))}</div>
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="sources" className="se-stack">
        <EditorGroup title={t("admin.contentManagement.cultureManager.form.sourcesTitle")} description={t("admin.contentManagement.cultureManager.form.sourcesDescription")}
          actions={<Button type="button" variant="outline" size="sm" disabled={readOnly || draft.sources.length >= 20} onClick={() => setField("sources", [...draft.sources, { title: "", url: "", locator: "", note: "" }])}><Plus className="mr-1 h-4 w-4" />{t("admin.contentManagement.cultureManager.form.sourceAdd")}</Button>}>
          {draft.sources.length === 0 && <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">{t("admin.contentManagement.cultureManager.form.noSources")}</p>}
          {(shown.sources).map((source, index) => <div key={index} className="grid gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
            <Input aria-label={t("admin.contentManagement.cultureManager.form.sourceTitle", { index: index + 1 })} required value={source.title} placeholder={t("admin.contentManagement.cultureManager.form.sourceTitlePlaceholder")} onChange={event => updateSource(index, { title: event.target.value })} />
            <Input aria-label={t("admin.contentManagement.cultureManager.form.sourceUrl", { index: index + 1 })} required type="url" pattern="https?://.+" value={source.url} placeholder="https://" onChange={event => updateSource(index, { url: event.target.value })} />
            <Input aria-label={t("admin.contentManagement.cultureManager.form.sourceLocation", { index: index + 1 })} value={source.locator} placeholder={t("admin.contentManagement.cultureManager.form.sourceLocationPlaceholder")} onChange={event => updateSource(index, { locator: event.target.value })} />
            <div className="flex gap-2"><Input aria-label={t("admin.contentManagement.cultureManager.form.sourceNote", { index: index + 1 })} value={source.note} placeholder={t("admin.contentManagement.cultureManager.form.sourceNotePlaceholder")} onChange={event => updateSource(index, { note: event.target.value })} /><Button type="button" variant="ghost" aria-label={t("admin.contentManagement.cultureManager.form.sourceDelete", { index: index + 1 })} onClick={() => setField("sources", draft.sources.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></Button></div>
          </div>)}
        </EditorGroup>
      </ContentEditorRegion>

      <ContentEditorRegion sections="publish" className="se-stack">
        <EditorGroup title={t("admin.contentManagement.cultureManager.form.visibilityTitle")}>
          {isAdmin
            ? <ToggleRow id={fieldId("visibility")} label={t("admin.contentManagement.cultureManager.form.shared")} description={t(draft.visibility === "shared" ? "admin.contentManagement.cultureManager.form.sharedDescription" : "admin.contentManagement.cultureManager.form.privateDescription")}
                checked={draft.visibility === "shared"} onCheckedChange={checked => setField("visibility", checked ? "shared" : "private")} />
            : <p className="text-sm text-slate-600">{t(draft.visibility === "shared" ? "admin.contentManagement.cultureManager.form.sharedValue" : "admin.contentManagement.cultureManager.form.privateValue")} {t("admin.contentManagement.cultureManager.form.adminOnly")}</p>}
          {editing && <p className="text-xs text-slate-500">{t("admin.contentManagement.cultureManager.form.versionBasis", { version: editing.version })}</p>}
        </EditorGroup>
      </ContentEditorRegion>
    </ContentEditor>
  );
}
