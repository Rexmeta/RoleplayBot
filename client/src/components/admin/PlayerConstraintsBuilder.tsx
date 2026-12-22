import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { X, Plus } from 'lucide-react';
import type { PlayerConstraints } from '@shared/schema/scenarios';

interface TagInputProps {
  label: string;
  description: string;
  items: string[];
  onChange: (items: string[]) => void;
  placeholder?: string;
  readOnly?: boolean;
}

function TagInput({ label, description, items, onChange, placeholder, readOnly }: TagInputProps) {
  const { t } = useTranslation();
  const [inputValue, setInputValue] = useState('');

  const addItem = () => {
    const trimmed = inputValue.trim();
    if (trimmed && !items.includes(trimmed)) {
      onChange([...items, trimmed]);
    }
    setInputValue('');
  };

  const removeItem = (index: number) => {
    onChange(items.filter((_, i) => i !== index));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addItem();
    }
  };

  return (
    <div className="space-y-1.5">
      <div>
        <Label className="text-sm font-medium text-slate-700">{label}</Label>
        <p className="text-xs text-slate-400 mt-0.5">{description}</p>
      </div>
      {!readOnly && (
        <div className="flex gap-2">
          <Input
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder ?? t("admin.contentManagement.scenario.playerConstraints.addItemPlaceholder")}
            className="bg-white text-sm h-8"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addItem}
            className="h-8 px-2 shrink-0"
            aria-label={t("admin.contentManagement.scenario.playerConstraints.addItem")}
          >
            <Plus className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}
      {items.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {items.map((item, i) => (
            <Badge key={i} variant="secondary" className="flex items-center gap-1 text-xs pr-1">
              {item}
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => removeItem(i)}
                  className="ml-0.5 rounded-full hover:bg-slate-300 p-0.5 transition-colors"
                  aria-label={t("admin.contentManagement.scenario.playerConstraints.removeItem", { item })}
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </Badge>
          ))}
        </div>
      ) : readOnly ? (
        <p className="text-xs text-slate-400 italic">{t("admin.contentManagement.scenario.playerConstraints.none")}</p>
      ) : null}
    </div>
  );
}

interface PlayerConstraintsBuilderProps {
  value: PlayerConstraints | null;
  onChange: (value: PlayerConstraints | null) => void;
  readOnly?: boolean;
}

export function PlayerConstraintsBuilder({ value, onChange, readOnly }: PlayerConstraintsBuilderProps) {
  const { t } = useTranslation();
  const pc = value ?? {};

  const update = (patch: Partial<PlayerConstraints>) => {
    const next = { ...pc, ...patch };
    const hasAny =
      (next.authorityLevel?.trim() ?? '') !== '' ||
      (next.canOffer?.length ?? 0) > 0 ||
      (next.cannotOffer?.length ?? 0) > 0 ||
      (next.requiredBehaviors?.length ?? 0) > 0 ||
      (next.forbiddenBehaviors?.length ?? 0) > 0;
    onChange(hasAny ? next : null);
  };

  return (
    <div className="space-y-4 rounded-md border border-slate-200 bg-slate-50 p-4">
      <div className="space-y-1.5">
        <div>
          <Label className="text-sm font-medium text-slate-700">{t("admin.contentManagement.scenario.playerConstraints.authorityLevel")}</Label>
          <p className="text-xs text-slate-400 mt-0.5">{t("admin.contentManagement.scenario.playerConstraints.authorityDescription")}</p>
        </div>
        {readOnly ? (
          <p className="text-sm text-slate-800 bg-white border border-slate-200 rounded px-2.5 py-1.5 min-h-[2rem]">
            {pc.authorityLevel ?? <span className="text-slate-400 italic">{t("admin.contentManagement.scenario.playerConstraints.none")}</span>}
          </p>
        ) : (
          <Input
            value={pc.authorityLevel ?? ''}
            onChange={(e) => update({ authorityLevel: e.target.value || undefined })}
            placeholder={t("admin.contentManagement.scenario.playerConstraints.authorityLevelPlaceholder")}
            className="bg-white text-sm h-8"
          />
        )}
      </div>

      <TagInput
        label={t("admin.contentManagement.scenario.playerConstraints.canOffer")}
        description={t("admin.contentManagement.scenario.playerConstraints.canOfferDescription")}
        items={pc.canOffer ?? []}
        onChange={(items) => update({ canOffer: items.length > 0 ? items : undefined })}
        placeholder={t("admin.contentManagement.scenario.playerConstraints.canOfferPlaceholder")}
        readOnly={readOnly}
      />

      <TagInput
        label={t("admin.contentManagement.scenario.playerConstraints.cannotOffer")}
        description={t("admin.contentManagement.scenario.playerConstraints.cannotOfferDescription")}
        items={pc.cannotOffer ?? []}
        onChange={(items) => update({ cannotOffer: items.length > 0 ? items : undefined })}
        placeholder={t("admin.contentManagement.scenario.playerConstraints.cannotOfferPlaceholder")}
        readOnly={readOnly}
      />

      <TagInput
        label={t("admin.contentManagement.scenario.playerConstraints.requiredBehaviors")}
        description={t("admin.contentManagement.scenario.playerConstraints.requiredBehaviorsDescription")}
        items={pc.requiredBehaviors ?? []}
        onChange={(items) => update({ requiredBehaviors: items.length > 0 ? items : undefined })}
        placeholder={t("admin.contentManagement.scenario.playerConstraints.requiredBehaviorsPlaceholder")}
        readOnly={readOnly}
      />

      <TagInput
        label={t("admin.contentManagement.scenario.playerConstraints.forbiddenBehaviors")}
        description={t("admin.contentManagement.scenario.playerConstraints.forbiddenBehaviorsDescription")}
        items={pc.forbiddenBehaviors ?? []}
        onChange={(items) => update({ forbiddenBehaviors: items.length > 0 ? items : undefined })}
        placeholder={t("admin.contentManagement.scenario.playerConstraints.forbiddenBehaviorsPlaceholder")}
        readOnly={readOnly}
      />
    </div>
  );
}
