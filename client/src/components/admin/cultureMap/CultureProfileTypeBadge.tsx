import type { CultureProfile } from "@shared/cultureMap";
import { useTranslation } from "react-i18next";

export type CultureProfileTypeKey = "cultureMap.types.company" | "cultureMap.types.country" | "cultureMap.types.custom";

export function getCultureProfileTypeKey(profile: Pick<CultureProfile, "assessment" | "origin">): CultureProfileTypeKey {
  if (profile.assessment?.kind === "organization_editorial_estimate") return "cultureMap.types.company";
  if (profile.origin) return "cultureMap.types.country";
  return "cultureMap.types.custom";
}

export function CultureProfileTypeBadge({ profile }: { profile: Pick<CultureProfile, "assessment" | "origin"> }) {
  const { t } = useTranslation();
  const typeKey = getCultureProfileTypeKey(profile);
  const colorClass = typeKey === "cultureMap.types.company"
    ? "bg-amber-100 text-amber-900"
    : typeKey === "cultureMap.types.country"
      ? "bg-teal-100 text-teal-900"
      : "bg-slate-100 text-slate-700";

  return (
    <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${colorClass}`}>
      {t(typeKey)}
    </span>
  );
}
