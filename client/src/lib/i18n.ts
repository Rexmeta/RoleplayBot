import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import ko from '@/locales/ko.json';
import en from '@/locales/en.json';
import ja from '@/locales/ja.json';
import zh from '@/locales/zh.json';
import koExtra from '@/locales/ko-extra';
import enExtra from '@/locales/en-extra';
import jaExtra from '@/locales/ja-extra';
import zhExtra from '@/locales/zh-extra';
import jaAutoTranslations from '@/locales/ja-auto';
import zhAutoTranslations from '@/locales/zh-auto';
import myPageTranslations from '@/locales/my-page';
import adminManagementTranslations from '@/locales/admin-management';
import cultureMapTranslations from '@/locales/culture-map';
import personaAdminTranslations from '@/locales/persona-admin';
import personaXTranslations from '@/locales/persona-x';

function mergeTranslations(
  base: Record<string, any>,
  additions: Record<string, any>,
): Record<string, any> {
  const merged = { ...base };
  for (const [key, value] of Object.entries(additions)) {
    const current = merged[key];
    merged[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? mergeTranslations(current && typeof current === 'object' ? current : {}, value)
      : value;
  }
  return merged;
}

function expandFlatTranslations(
  entries: Record<string, string>,
): Record<string, any> {
  const nested: Record<string, any> = {};
  for (const [path, value] of Object.entries(entries)) {
    const segments = path.split('.');
    let current = nested;
    for (const segment of segments.slice(0, -1)) {
      current[segment] ??= {};
      current = current[segment];
    }
    current[segments[segments.length - 1]] = value;
  }
  return nested;
}

export const SUPPORTED_LANGUAGES = [
  { code: 'ko', name: '한국어', flag: '🇰🇷' },
  { code: 'en', name: 'English', flag: '🇺🇸' },
  { code: 'ja', name: '日本語', flag: '🇯🇵' },
  { code: 'zh', name: '中文', flag: '🇨🇳' },
] as const;

export type LanguageCode = typeof SUPPORTED_LANGUAGES[number]['code'];
const supportedLanguageCodes = SUPPORTED_LANGUAGES.map(({ code }) => code);

const resources = {
  ko: { translation: mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(ko, koExtra), expandFlatTranslations(myPageTranslations.ko)), expandFlatTranslations(adminManagementTranslations.ko)), expandFlatTranslations(cultureMapTranslations.ko)), expandFlatTranslations(personaAdminTranslations.ko)), personaXTranslations.ko) },
  en: { translation: mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(en, enExtra), expandFlatTranslations(myPageTranslations.en)), expandFlatTranslations(adminManagementTranslations.en)), expandFlatTranslations(cultureMapTranslations.en)), expandFlatTranslations(personaAdminTranslations.en)), personaXTranslations.en) },
  ja: { translation: mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(ja, jaExtra), expandFlatTranslations(jaAutoTranslations)), expandFlatTranslations(myPageTranslations.ja)), expandFlatTranslations(adminManagementTranslations.ja)), expandFlatTranslations(cultureMapTranslations.ja)), expandFlatTranslations(personaAdminTranslations.ja)), personaXTranslations.ja) },
  zh: { translation: mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(mergeTranslations(zh, zhExtra), expandFlatTranslations(zhAutoTranslations)), expandFlatTranslations(myPageTranslations.zh)), expandFlatTranslations(adminManagementTranslations.zh)), expandFlatTranslations(cultureMapTranslations.zh)), expandFlatTranslations(personaAdminTranslations.zh)), personaXTranslations.zh) },
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    supportedLngs: supportedLanguageCodes,
    load: 'languageOnly',
    fallbackLng: 'ko',
    debug: false,
    interpolation: {
      escapeValue: false,
    },
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'preferredLanguage',
      caches: ['localStorage'],
      convertDetectedLanguage: (language) => {
        const baseLanguage = language.toLowerCase().split('-')[0];
        return supportedLanguageCodes.includes(baseLanguage as LanguageCode) ? baseLanguage : language;
      },
    },
  });

export default i18n;
