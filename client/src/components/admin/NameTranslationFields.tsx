import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CONTENT_LOCALES, type ContentLocale } from "@shared/contentLocale";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { EditorGroup, Field } from "@/components/admin/contentEditor";

const LANGUAGE_NAMES: Record<ContentLocale, string> = { ko: "한국어", en: "English", ja: "日本語", zh: "中文" };

type Draft = { name: string; description: string };
type SavedTranslation = { locale: string; name: string; description: string | null };
export type TranslationChange = { locale: ContentLocale; name: string; description: string };

/** Per-language edits layered over the saved rows, so loading never overwrites typing. */
export function useNameTranslations(url: string | null) {
  const [edits, setEdits] = useState<Partial<Record<ContentLocale, Partial<Draft>>>>({});
  const query = useQuery<SavedTranslation[]>({ queryKey: [url ?? "no-translations"], enabled: !!url });
  const saved = url && Array.isArray(query.data) ? query.data : [];
  const stored = (locale: ContentLocale): Draft => {
    const row = saved.find(item => item.locale === locale);
    return { name: row?.name ?? "", description: row?.description ?? "" };
  };
  const value = (locale: ContentLocale): Draft => ({ ...stored(locale), ...edits[locale] });
  const changes: TranslationChange[] = CONTENT_LOCALES
    .filter(locale => value(locale).name !== stored(locale).name || value(locale).description !== stored(locale).description)
    .map(locale => ({ locale, ...value(locale) }));
  return {
    value,
    changes,
    edits,
    set: (locale: ContentLocale, patch: Partial<Draft>) => setEdits(current => ({ ...current, [locale]: { ...current[locale], ...patch } })),
    reset: () => setEdits({}),
    loading: !!url && !!query.isFetching,
    failed: !!url && !!query.isError,
    retry: () => query.refetch(),
    invalid: CONTENT_LOCALES.some(locale => !value(locale).name.trim() && !!value(locale).description.trim()),
  };
}

/** `baseUrl` is the record's translations collection, e.g. `/api/admin/categories/:id/translations`. */
export async function saveNameTranslations(baseUrl: string, changes: TranslationChange[]) {
  for (const { locale, name, description } of changes) {
    if (name.trim()) await apiRequest("PUT", `${baseUrl}/${locale}`, { name: name.trim(), description: description.trim() });
    else await apiRequest("DELETE", `${baseUrl}/${locale}`);
  }
}

export function NameTranslationFields({ idPrefix, translations }: { idPrefix: string; translations: ReturnType<typeof useNameTranslations> }) {
  const { t } = useTranslation();
  const disabled = translations.loading || translations.failed;
  return (
    <EditorGroup title={t("orgCategoryTree.translations.title")} description={t("orgCategoryTree.translations.hint")}>
      {translations.loading && <p role="status" className="text-sm text-muted-foreground">{t("orgCategoryTree.translations.loading")}</p>}
      {translations.failed && (
        <div role="alert" className="flex items-center gap-2 text-sm text-red-600">
          {t("orgCategoryTree.translations.loadFailed")}
          <Button type="button" variant="outline" size="sm" onClick={() => translations.retry()}>{t("orgCategoryTree.translations.retry")}</Button>
        </div>
      )}
      {CONTENT_LOCALES.map(locale => {
        const draft = translations.value(locale);
        const language = LANGUAGE_NAMES[locale];
        return (
          <div key={locale} lang={locale} className="space-y-2 rounded-md border border-slate-200 p-3">
            <Field label={t("orgCategoryTree.translations.name", { language })} htmlFor={`${idPrefix}-name-${locale}`} optional>
              <Input id={`${idPrefix}-name-${locale}`} data-testid={`input-${idPrefix}-name-${locale}`} value={draft.name} disabled={disabled}
                onChange={event => translations.set(locale, { name: event.target.value })} />
            </Field>
            <Field label={t("orgCategoryTree.translations.description", { language })} htmlFor={`${idPrefix}-description-${locale}`} optional>
              <AutoResizeTextarea id={`${idPrefix}-description-${locale}`} value={draft.description} disabled={disabled}
                onChange={event => translations.set(locale, { description: event.target.value })} />
            </Field>
            {!draft.name.trim() && draft.description.trim() && (
              <p role="alert" className="text-xs text-red-600">{t("orgCategoryTree.translations.nameRequired")}</p>
            )}
          </div>
        );
      })}
    </EditorGroup>
  );
}
