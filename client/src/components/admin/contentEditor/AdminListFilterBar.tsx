import React from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export interface AdminFilterOption {
  value: string;
  label: string;
}

export interface AdminFilterSelect {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: AdminFilterOption[];
  defaultValue?: string;
  widthClassName?: string;
}

export interface AdminListFilterBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchAriaLabel?: string;
  filters?: AdminFilterSelect[];
  totalCount: number;
  filteredCount: number;
  unitLabel?: string;
  extraSummary?: React.ReactNode;
  onReset?: () => void;
  testId?: string;
}

export function AdminListFilterBar({
  search,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  filters = [],
  totalCount,
  filteredCount,
  unitLabel,
  extraSummary,
  onReset,
  testId,
}: AdminListFilterBarProps) {
  const { t } = useTranslation();
  const resolvedUnit = unitLabel ?? t('admin.contentManagement.common.defaultUnit');
  const hasActiveFilter =
    search.trim().length > 0 ||
    filters.some((f) => f.value !== (f.defaultValue ?? 'all'));

  const handleReset = () => {
    if (onReset) {
      onReset();
      return;
    }
    onSearchChange('');
    for (const filter of filters) {
      filter.onChange(filter.defaultValue ?? 'all');
    }
  };

  return (
    <div
      className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm space-y-3"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
          <Input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchAriaLabel ?? searchPlaceholder}
            className="h-9 bg-slate-50/70 pl-9 pr-8 text-sm focus:bg-white"
            data-testid={testId ? `${testId}-search` : undefined}
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={t('admin.contentManagement.common.clearSearch')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {filters.map((filter) => (
          <Select key={filter.id} value={filter.value} onValueChange={filter.onChange}>
            <SelectTrigger
              aria-label={filter.label}
              className={`h-9 bg-white text-sm ${filter.widthClassName ?? 'w-[150px]'}`}
              data-testid={testId ? `${testId}-filter-${filter.id}` : undefined}
            >
              <SelectValue placeholder={filter.label} />
            </SelectTrigger>
            <SelectContent>
              {filter.options.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}

        {hasActiveFilter && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="h-9 px-2.5 text-xs text-slate-600 hover:text-slate-900"
            data-testid={testId ? `${testId}-reset` : undefined}
          >
            <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {t('admin.contentManagement.common.reset')}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span data-testid={testId ? `${testId}-count` : undefined}>
          {hasActiveFilter ? (
            <>
              {t('admin.contentManagement.common.searchResultLabel')} <strong className="font-semibold text-slate-800">{filteredCount}</strong> / {t('admin.contentManagement.common.totalLabel')} {totalCount}{resolvedUnit}
            </>
          ) : (
            <>
              {t('admin.contentManagement.common.totalLabel')} <strong className="font-semibold text-slate-800">{totalCount}</strong>{resolvedUnit}
            </>
          )}
        </span>
        {extraSummary && <div>{extraSummary}</div>}
      </div>
    </div>
  );
}
