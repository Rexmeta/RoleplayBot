export function formatEstimatedTime(
  value: string | null | undefined,
  language: string,
  fallback?: string,
): string {
  if (!value) return fallback ?? "";
  if (!language.toLowerCase().startsWith("en")) return value;
  return value
    .replace(/(\d+)\s*분/g, "$1 min")
    .replace(/(\d+)\s*시간/g, "$1 hr")
    .replace(/~/g, "–");
}
