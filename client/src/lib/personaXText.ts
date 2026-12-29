import i18n from "@/lib/i18n";

/** Translate PersonaX screen copy. Components also call useTranslation() to re-render on language change. */
export const personaXText = (key: string, options?: Record<string, unknown>): string =>
  i18n.t(`personaX.${key}`, options ?? {}) as string;

const GENRE_KEYS: Record<string, string> = {
  "전체": "t254", "직장/현실": "k_genreWork", "로맨스": "t83", "판타지": "t88", "미스터리": "t93",
  "SF": "SF", "일상": "t102", "직장": "t107", "학교": "t112", "역사": "t117",
};

/** Genres are stored in Korean; show them in the UI language and leave custom values as written. */
export const genreLabel = (genre: string): string =>
  genre !== "SF" && GENRE_KEYS[genre] ? personaXText(GENRE_KEYS[genre]) : genre;
