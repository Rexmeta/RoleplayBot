import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "react-i18next";
import { Search, SlidersHorizontal } from "lucide-react";
import type { ChangeEvent } from "react";

type CultureProfileFiltersProps = {
  profileType: "all" | "country" | "company" | "custom";
  onProfileTypeChange: (value: "all" | "country" | "company" | "custom") => void;
  profileTypeCounts: { all: number; country: number; company: number; custom: number };
  search: string;
  onSearchChange: (value: string) => void;
  region: string;
  onRegionChange: (value: string) => void;
  regions: string[];
  regionLabel?: (region: string) => string;
  confidence: string;
  onConfidenceChange: (value: string) => void;
};

export function CultureProfileFilters({
  profileType,
  onProfileTypeChange,
  profileTypeCounts,
  search,
  onSearchChange,
  region,
  onRegionChange,
  regions,
  regionLabel = (value) => value,
  confidence,
  onConfidenceChange,
}: CultureProfileFiltersProps) {
  const { t } = useTranslation();
  const handleSearch = (event: ChangeEvent<HTMLInputElement>) => onSearchChange(event.target.value);

  return (
    <div className="space-y-3 rounded-md border border-slate-200 bg-slate-50/80 p-3">
      <label className="relative block">
        <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          aria-label={t("admin.contentManagement.cultureManager.filters.searchAria")}
          value={search}
          onChange={handleSearch}
          placeholder={t("admin.contentManagement.cultureManager.filters.searchPlaceholder")}
          className="bg-white pl-9"
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        <div>
          <Label htmlFor="culture-filter-type" className="mb-1 block text-xs text-slate-600">{t("admin.contentManagement.cultureManager.filters.type")}</Label>
          <select
            id="culture-filter-type"
            value={profileType}
            onChange={(event) => onProfileTypeChange(event.target.value as "all" | "country" | "company" | "custom")}
            className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-800 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">{t("admin.contentManagement.cultureManager.filters.allTypes", { count: profileTypeCounts.all })}</option>
            <option value="country">{t("admin.contentManagement.cultureManager.filters.country", { count: profileTypeCounts.country })}</option>
            <option value="company">{t("admin.contentManagement.cultureManager.filters.company", { count: profileTypeCounts.company })}</option>
            <option value="custom">{t("admin.contentManagement.cultureManager.filters.custom", { count: profileTypeCounts.custom })}</option>
          </select>
        </div>
        <div>
          <Label htmlFor="culture-filter-region" className="mb-1 flex items-center gap-1 text-xs text-slate-600">
            <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />{t("admin.contentManagement.cultureManager.filters.region")}
          </Label>
          <select
            id="culture-filter-region"
            value={region}
            onChange={(event) => onRegionChange(event.target.value)}
            className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-800 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">{t("admin.contentManagement.cultureManager.filters.allRegions")}</option>
            {regions.map((item) => item === "__unspecified__"
              ? <option key={item} value={item}>{t("admin.contentManagement.cultureManager.filters.unspecifiedRegion")}</option>
              : <option key={item} value={item}>{regionLabel(item)}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="culture-filter-confidence" className="mb-1 block text-xs text-slate-600">{t("admin.contentManagement.cultureManager.filters.confidence")}</Label>
          <select
            id="culture-filter-confidence"
            value={confidence}
            onChange={(event) => onConfidenceChange(event.target.value)}
            className="h-9 w-full rounded-md border border-input bg-white px-3 text-sm text-slate-800 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">{t("admin.contentManagement.cultureManager.filters.allConfidence")}</option>
            <option value="low">{t("admin.contentManagement.cultureManager.filters.low")}</option>
            <option value="medium">{t("admin.contentManagement.cultureManager.filters.medium")}</option>
            <option value="high">{t("admin.contentManagement.cultureManager.filters.high")}</option>
            <option value="unspecified">{t("admin.contentManagement.cultureManager.filters.unspecified")}</option>
          </select>
        </div>
      </div>
    </div>
  );
}
