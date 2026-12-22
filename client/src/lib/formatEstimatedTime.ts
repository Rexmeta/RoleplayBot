export function formatEstimatedTime(
  value: string | null | undefined,
  language: string,
  fallback?: string,
): string {
  if (!value) return fallback ?? "";
  const lang = language.toLowerCase();
  if (lang.startsWith("en")) {
    return value
      .replace(/(\d+)\s*분/g, "$1 min")
      .replace(/(\d+)\s*시간/g, "$1 hr")
      .replace(/~/g, "–");
  }
  if (lang.startsWith("ja")) {
    return value
      .replace(/(\d+)\s*분/g, "$1分")
      .replace(/(\d+)\s*시간/g, "$1時間");
  }
  if (lang.startsWith("zh")) {
    return value
      .replace(/(\d+)\s*분/g, "$1分钟")
      .replace(/(\d+)\s*시간/g, "$1小时");
  }
  return value;
}
