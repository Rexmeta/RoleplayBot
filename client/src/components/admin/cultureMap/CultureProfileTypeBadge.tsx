import type { CultureProfile } from "@shared/cultureMap";
import { useTranslation } from "react-i18next";

export function getCultureProfileTypeKey(profile: Pick<CultureProfile, "assessment" | "origin">) {
  if (profile.assessment?.kind === "organization_editorial_estimate") return "company";
  if (profile.origin) return "country";
  return "custom";
}

export function CultureProfileTypeBadge({ profile }: { profile: Pick<CultureProfile, "assessment" | "origin"> }) {
  const { t } = useTranslation();
  const type = getCultureProfileTypeKey(profile);
  const label = t(`admin.contentManagement.cultureManager.picker.${type}`);
  const colorClass = type === "company"
    ? "bg-amber-100 text-amber-900"
    : type === "country"
      ? "bg-teal-100 text-teal-900"
      : "bg-slate-100 text-slate-700";

  return (
    <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${colorClass}`}>
      {label}
    </span>
  );
}
