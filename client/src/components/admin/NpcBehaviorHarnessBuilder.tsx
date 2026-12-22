import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { X, Plus } from 'lucide-react';
import type { NpcBehaviorHarness, NpcBehaviorHarnessTrigger } from '@shared/schema/scenarios';

interface TriggerRowProps {
  trigger: NpcBehaviorHarnessTrigger;
  onChange: (updated: NpcBehaviorHarnessTrigger) => void;
  onRemove: () => void;
  readOnly?: boolean;
}

function TriggerRow({ trigger, onChange, onRemove, readOnly }: TriggerRowProps) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-[1fr_5rem_5rem_1fr_auto] gap-1.5 items-start">
      <div>
        <Input
          value={trigger.keyword}
          onChange={(e) => onChange({ ...trigger, keyword: e.target.value })}
          placeholder={t("admin.contentManagement.scenario.npcBehavior.keyword")}
          className="bg-white text-xs h-8"
          readOnly={readOnly}
        />
      </div>
      <div>
        <Input
          type="number"
          value={trigger.relationalTrustDelta ?? ''}
          onChange={(e) => {
            const v = e.target.value === '' ? undefined : Number(e.target.value);
            onChange({ ...trigger, relationalTrustDelta: v });
          }}
          placeholder={t("admin.contentManagement.scenario.npcBehavior.trustDelta")}
          title="relational.trust delta"
          className="bg-white text-xs h-8"
          readOnly={readOnly}
        />
      </div>
      <div>
        <Input
          type="number"
          value={trigger.affectiveIntensityDelta ?? ''}
          onChange={(e) => {
            const v = e.target.value === '' ? undefined : Number(e.target.value);
            onChange({ ...trigger, affectiveIntensityDelta: v });
          }}
          placeholder={t("admin.contentManagement.scenario.npcBehavior.intensityDelta")}
          title="affective.intensity delta"
          className="bg-white text-xs h-8"
          readOnly={readOnly}
        />
      </div>
      <div>
        <Input
          value={trigger.description ?? ''}
          onChange={(e) => onChange({ ...trigger, description: e.target.value || undefined })}
          placeholder={t("admin.contentManagement.scenario.npcBehavior.descriptionOptional")}
          className="bg-white text-xs h-8"
          readOnly={readOnly}
        />
      </div>
      {!readOnly && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRemove}
          className="h-8 w-8 p-0 text-slate-400 hover:text-red-500 shrink-0"
          aria-label={t("admin.contentManagement.scenario.npcBehavior.removeTrigger")}
        >
          <X className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  );
}

interface TriggerListProps {
  label: string;
  description: string;
  triggers: NpcBehaviorHarnessTrigger[];
  onChange: (triggers: NpcBehaviorHarnessTrigger[]) => void;
  readOnly?: boolean;
}

function TriggerList({ label, description, triggers, onChange, readOnly }: TriggerListProps) {
  const { t } = useTranslation();
  const addTrigger = () => {
    onChange([...triggers, { keyword: '' }]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div>
          <Label className="text-xs font-semibold text-slate-700">{label}</Label>
          <p className="text-xs text-slate-400 mt-0.5">{description}</p>
        </div>
        {!readOnly && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addTrigger}
            className="h-7 text-xs gap-1 shrink-0 ml-2"
          >
            <Plus className="w-3 h-3" />
            {t("admin.contentManagement.scenario.npcBehavior.add")}
          </Button>
        )}
      </div>
      {triggers.length > 0 && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-[1fr_5rem_5rem_1fr_auto] gap-1.5 px-0.5">
            <span className="text-xs text-slate-400 font-medium">{t("admin.contentManagement.scenario.npcBehavior.keyword")}</span>
            <span className="text-xs text-slate-400 font-medium" title="relational.trust delta">{t("admin.contentManagement.scenario.npcBehavior.trustDelta")}</span>
            <span className="text-xs text-slate-400 font-medium" title="affective.intensity delta">{t("admin.contentManagement.scenario.npcBehavior.intensityDelta")}</span>
            <span className="text-xs text-slate-400 font-medium">{t("admin.contentManagement.scenario.npcBehavior.description")}</span>
            {!readOnly && <span />}
          </div>
          {triggers.map((t, i) => (
            <TriggerRow
              key={i}
              trigger={t}
              onChange={(updated) => {
                const next = [...triggers];
                next[i] = updated;
                onChange(next);
              }}
              onRemove={() => onChange(triggers.filter((_, idx) => idx !== i))}
              readOnly={readOnly}
            />
          ))}
        </div>
      )}
      {triggers.length === 0 && readOnly && (
        <p className="text-xs text-slate-400 italic">{t("admin.contentManagement.scenario.npcBehavior.none")}</p>
      )}
    </div>
  );
}

interface NpcBehaviorHarnessBuilderProps {
  value: NpcBehaviorHarness | null | undefined;
  onChange: (value: NpcBehaviorHarness | null) => void;
  readOnly?: boolean;
}

export function NpcBehaviorHarnessBuilder({ value, onChange, readOnly }: NpcBehaviorHarnessBuilderProps) {
  const { t } = useTranslation();
  const harness = value ?? {};

  const update = (patch: Partial<NpcBehaviorHarness>) => {
    const next = { ...harness, ...patch };
    const bounds = next.negotiationBounds;
    const hasBounds =
      bounds !== undefined &&
      (bounds.minRelationalTrustToYield !== undefined ||
        bounds.maxAffectiveIntensityBeforeWalkout !== undefined ||
        bounds.maxPatienceTurns !== undefined);
    const hasTrust = (next.trustTriggers?.length ?? 0) > 0;
    const hasEscalation = (next.escalationTriggers?.length ?? 0) > 0;
    onChange(hasBounds || hasTrust || hasEscalation ? next : null);
  };

  const bounds = harness.negotiationBounds ?? {};

  const updateBounds = (patch: Partial<NonNullable<NpcBehaviorHarness['negotiationBounds']>>) => {
    const nextBounds = { ...bounds, ...patch };
    const hasAny =
      nextBounds.minRelationalTrustToYield !== undefined ||
      nextBounds.maxAffectiveIntensityBeforeWalkout !== undefined ||
      nextBounds.maxPatienceTurns !== undefined;
    update({ negotiationBounds: hasAny ? nextBounds : undefined });
  };

  return (
    <div className="space-y-4 rounded-md border border-slate-200 bg-slate-50 p-4">
      {/* Negotiation Bounds */}
      <div className="space-y-2">
        <div>
          <Label className="text-xs font-semibold text-slate-700">{t("admin.contentManagement.scenario.npcBehavior.negotiationBounds")}</Label>
          <p className="text-xs text-slate-400 mt-0.5">{t("admin.contentManagement.scenario.npcBehavior.negotiationBoundsDescription")}</p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label className="text-xs text-slate-600">{t("admin.contentManagement.scenario.npcBehavior.minTrustToYield")}</Label>
            <p className="text-xs text-slate-400">minRelationalTrustToYield</p>
            <Input
              type="number"
              min={0}
              max={100}
              value={bounds.minRelationalTrustToYield ?? ''}
              onChange={(e) => {
                const v = e.target.value === '' ? undefined : Number(e.target.value);
                updateBounds({ minRelationalTrustToYield: v });
              }}
              placeholder={t("admin.contentManagement.scenario.npcBehavior.minTrustPlaceholder")}
              className="bg-white text-xs h-8"
              readOnly={readOnly}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-slate-600">{t("admin.contentManagement.scenario.npcBehavior.maxIntensityBeforeWalkout")}</Label>
            <p className="text-xs text-slate-400">maxAffectiveIntensityBeforeWalkout</p>
            <Input
              type="number"
              min={0}
              max={100}
              value={bounds.maxAffectiveIntensityBeforeWalkout ?? ''}
              onChange={(e) => {
                const v = e.target.value === '' ? undefined : Number(e.target.value);
                updateBounds({ maxAffectiveIntensityBeforeWalkout: v });
              }}
              placeholder={t("admin.contentManagement.scenario.npcBehavior.maxIntensityPlaceholder")}
              className="bg-white text-xs h-8"
              readOnly={readOnly}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-slate-600">{t("admin.contentManagement.scenario.npcBehavior.maxPatienceTurns")}</Label>
            <p className="text-xs text-slate-400">maxPatienceTurns</p>
            <Input
              type="number"
              min={1}
              step={1}
              value={bounds.maxPatienceTurns ?? ''}
              onChange={(e) => {
                const v = e.target.value === '' ? undefined : Math.max(1, Math.round(Number(e.target.value)));
                updateBounds({ maxPatienceTurns: v });
              }}
              placeholder={t("admin.contentManagement.scenario.npcBehavior.maxPatiencePlaceholder")}
              className="bg-white text-xs h-8"
              readOnly={readOnly}
            />
          </div>
        </div>
      </div>

      <div className="border-t border-slate-200" />

      {/* Trust Triggers */}
      <TriggerList
        label={t("admin.contentManagement.scenario.npcBehavior.trustTriggers")}
        description={t("admin.contentManagement.scenario.npcBehavior.trustTriggersDescription")}
        triggers={harness.trustTriggers ?? []}
        onChange={(triggers) => update({ trustTriggers: triggers.length > 0 ? triggers : undefined })}
        readOnly={readOnly}
      />

      <div className="border-t border-slate-200" />

      {/* Escalation Triggers */}
      <TriggerList
        label={t("admin.contentManagement.scenario.npcBehavior.escalationTriggers")}
        description={t("admin.contentManagement.scenario.npcBehavior.escalationTriggersDescription")}
        triggers={harness.escalationTriggers ?? []}
        onChange={(triggers) => update({ escalationTriggers: triggers.length > 0 ? triggers : undefined })}
        readOnly={readOnly}
      />
    </div>
  );
}
