import { CONVERSATION_LANGUAGES, isConversationLanguage, type ConversationLanguage } from "./conversationLanguage";

export { CONVERSATION_LANGUAGES as CONTENT_LOCALES };
export type ContentLocale = ConversationLanguage;

/** "en-US" -> "en". Returns null for languages without built-in content. */
export function toContentLocale(value: unknown): ContentLocale | null {
  if (typeof value !== "string") return null;
  const base = value.split(/[-_]/)[0].toLowerCase();
  return isConversationLanguage(base) ? base : null;
}

// Constructed at runtime because the TypeScript target predates the `u` regex flag.
const HANGUL = new RegExp("\\p{Script=Hangul}", "u");
const KANA = new RegExp("[\\p{Script=Hiragana}\\p{Script=Katakana}]", "u");
const HAN = new RegExp("\\p{Script=Han}", "u");

/**
 * Language that authored base content is written in. Evaluation criteria rows do not
 * store it, so translations must not be applied over content already in the target language.
 */
export function detectContentLocale(...texts: Array<string | null | undefined>): ContentLocale {
  const text = texts.filter(Boolean).join(" ");
  if (HANGUL.test(text)) return "ko";
  if (KANA.test(text)) return "ja";
  if (HAN.test(text)) return "zh";
  return text.trim() ? "en" : "ko";
}

/** Translated bands keep base fields (anchors, indicators) that the translation lacks. */
export function mergeTranslatedRubric<T extends { score: number }>(base: T[] | null | undefined, translated: Partial<T>[] | null | undefined): T[] | null {
  if (!translated?.length) return base ?? null;
  if (!base?.length) return translated as T[];
  return base.map((band) => ({ ...band, ...translated.find((item) => item.score === band.score) }));
}
