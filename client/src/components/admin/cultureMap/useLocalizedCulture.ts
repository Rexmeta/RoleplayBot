import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { localizeCultureProfile } from "@shared/cultureMapLocalization";

/** Display-language view of a culture profile. Keep the original object for edits and saves. */
export function useLocalizedCulture() {
  const { i18n } = useTranslation();
  return useCallback(
    <T extends Parameters<typeof localizeCultureProfile>[0]>(profile: T): T => localizeCultureProfile(profile, i18n.language),
    [i18n.language],
  );
}
