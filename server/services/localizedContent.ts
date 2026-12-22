import { storage } from "../storage";
import { detectContentLocale, type ContentLocale } from "@shared/contentLocale";

type Named = { id: string; name: string; description?: string | null };
type NameTranslation = { name: string; description: string | null };

// baseName/baseDescription keep the authored original available to edit forms.
function overlay<T extends Named>(items: T[], translations: Map<string, NameTranslation>) {
  return items.map(item => {
    const translation = translations.get(item.id);
    return {
      ...item,
      baseName: item.name,
      baseDescription: item.description ?? null,
      name: translation?.name || item.name,
      description: translation?.description || item.description,
    };
  });
}

/** A null locale (no `?lang=` requested) returns the authored content unchanged. */
export async function localizeCategories<T extends Named>(items: T[], locale: ContentLocale | null): Promise<T[]> {
  if (!locale) return items;
  const rows = await storage.getCategoryTranslationsByLocale(locale);
  return overlay(items, new Map(rows.map(row => [row.categoryId, row])));
}

export async function localizeOrganizations<T extends Named>(items: T[], locale: ContentLocale | null): Promise<T[]> {
  if (!locale) return items;
  const rows = await storage.getOrganizationTranslationsByLocale(locale);
  return overlay(items, new Map(rows.map(row => [row.organizationId, row])));
}

export async function localizeScenarioTitles<T extends { id: string; title: string }>(items: T[], locale: ContentLocale | null): Promise<T[]> {
  if (!locale) return items;
  const rows = await storage.getAllScenarioTranslations(locale);
  const byId = new Map(rows.filter(row => row.sourceLocale !== locale).map(row => [row.scenarioId, row]));
  return items.map(item => ({ ...item, title: byId.get(item.id)?.title || item.title }));
}

/** Display-only: stored overrides and run snapshots keep the dimension keys and original names. */
export async function localizeDimensionNames<T extends { key: string; name: string }>(
  dimensions: T[],
  source: Array<{ id?: string; key: string; name: string; description?: string | null }>,
  locale: ContentLocale | null,
): Promise<T[]> {
  if (!locale) return dimensions;
  return Promise.all(dimensions.map(async dimension => {
    const original = source.find(item => item.key === dimension.key);
    if (!original?.id || detectContentLocale(original.name, original.description) === locale) return dimension;
    const translation = await storage.getEvaluationDimensionTranslation(original.id, locale);
    return translation?.name ? { ...dimension, name: translation.name } : dimension;
  }));
}
