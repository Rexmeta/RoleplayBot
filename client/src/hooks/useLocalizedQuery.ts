import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toContentLocale } from "@shared/contentLocale";
import { apiRequest } from "@/lib/queryClient";

/**
 * Loads a list whose names are overlaid server-side with the current UI language.
 * The URL stays the first key element, so invalidating `[url]` still refreshes it.
 */
export function useLocalizedQuery<T>(url: string, options?: Pick<UseQueryOptions<T>, "enabled">) {
  const { i18n } = useTranslation();
  const lang = toContentLocale(i18n?.language) ?? "ko";
  return useQuery<T>({
    queryKey: [url, "localized", lang],
    queryFn: async () => (await apiRequest("GET", `${url}?lang=${lang}`)).json(),
    placeholderData: previous => previous,
    ...options,
  });
}
