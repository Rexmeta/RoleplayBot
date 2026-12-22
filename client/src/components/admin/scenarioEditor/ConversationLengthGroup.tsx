import React from 'react';
import { useTranslation } from 'react-i18next';
import { Slider } from '@/components/ui/slider';
import { Input } from '@/components/ui/input';
import { EditorGroup } from './EditorPrimitives';

type Patch = { targetDurationMinutes?: number; targetTurns?: number; minValidTurns?: number };

export function recommendedLength(difficulty: number) {
  return difficulty === 1
    ? { durationMin: 5, durationMax: 8, turnsMin: 6, turnsMax: 8, minValid: 3 }
    : difficulty === 2
    ? { durationMin: 7, durationMax: 10, turnsMin: 8, turnsMax: 12, minValid: 4 }
    : difficulty === 3
    ? { durationMin: 10, durationMax: 15, turnsMin: 12, turnsMax: 16, minValid: 5 }
    : { durationMin: 12, durationMax: 20, turnsMin: 14, turnsMax: 20, minValid: 6 };
}

function Meter({ id, label, help, unit, value, min, max, recMin, recMax, onChange, ticks }: {
  id: string; label: string; help: string; unit: string; value: number; min: number; max: number;
  recMin?: number; recMax?: number; onChange: (v: number) => void; ticks: number[];
}) {
  const { t } = useTranslation();
  const hasRange = recMin !== undefined && recMax !== undefined;
  const inRange = hasRange && value >= recMin! && value <= recMax!;
  return (
    <div className="se-meter">
      <div className="se-meter-head">
        <label htmlFor={id} className="se-meter-label">{label}</label>
        <div className="se-meter-value">
          <Input id={id} type="number" min={min} max={max} value={value}
            onChange={e => onChange(parseInt(e.target.value))}
            className={`w-20 h-9 text-center ${hasRange ? (inRange ? 'se-in-range' : 'se-out-range') : ''}`} />
          <span className="text-xs text-[color:var(--editor-muted)]">{unit}</span>
          {hasRange && <span className={`se-chip ${inRange ? 'is-ok' : 'is-warn'}`}>{inRange
            ? t('admin.contentManagement.conversationLength.recommendedRange')
            : t('admin.contentManagement.conversationLength.recommendedBetween', { min: recMin, max: recMax, unit })}</span>}
        </div>
      </div>
      <div className="relative pt-1">
        {hasRange && <div className="se-band" aria-hidden="true"
          style={{ left: `${((recMin! - min) / (max - min)) * 100}%`, width: `${((recMax! - recMin!) / (max - min)) * 100}%` }} />}
        <Slider aria-label={label} min={min} max={max} step={1} value={[value]} onValueChange={([v]) => onChange(v)} className="relative z-20" />
      </div>
      <div className="se-ticks" aria-hidden="true">{ticks.map(t => <span key={t}>{t}{unit}</span>)}</div>
      <p className="se-field-hint">{help}</p>
    </div>
  );
}

/** Conversation length targets. Same bounds/clamping as the original inline editor. */
export function ConversationLengthGroup({ difficulty: rawDifficulty, targetDurationMinutes, targetTurns: rawTurns, minValidTurns, onChange }: {
  difficulty?: number; targetDurationMinutes?: number; targetTurns?: number; minValidTurns?: number; onChange: (patch: Patch) => void;
}) {
  const { t } = useTranslation();
  const difficulty = rawDifficulty ?? 4;
  const rec = recommendedLength(difficulty);
  const difficultyKeys: Record<number, string> = {
    1: 'admin.contentManagement.conversationLength.beginner',
    2: 'admin.contentManagement.conversationLength.basic',
    3: 'admin.contentManagement.conversationLength.advanced',
    4: 'admin.contentManagement.conversationLength.expert',
  };
  const difficultyLabel = t(difficultyKeys[difficulty] ?? difficultyKeys[4]);
  const duration = targetDurationMinutes ?? rec.durationMin;
  const turns = rawTurns ?? rec.turnsMin;
  const minValid = minValidTurns ?? rec.minValid;
  return (
    <EditorGroup id="section-turns" title={t('admin.contentManagement.conversationLength.groupTitle')}
      description={t('admin.contentManagement.conversationLength.description')}
      actions={<span className="se-chip is-info">{t('admin.contentManagement.conversationLength.recommended', { difficulty: difficultyLabel, durationMin: rec.durationMin, durationMax: rec.durationMax, turnsMin: rec.turnsMin, turnsMax: rec.turnsMax })}</span>}>
      <Meter id="target-duration" label={t('admin.contentManagement.conversationLength.duration')} unit={t('admin.contentManagement.conversationLength.minutes')} min={1} max={60} value={duration} recMin={rec.durationMin} recMax={rec.durationMax}
        ticks={[1, 15, 30, 60]} help={t('admin.contentManagement.conversationLength.durationHelp')}
        onChange={v => onChange({ targetDurationMinutes: Math.max(1, Math.min(60, v || rec.durationMin)) })} />
      <Meter id="target-turns" label={t('admin.contentManagement.conversationLength.targetTurns')} unit={t('admin.contentManagement.conversationLength.turn')} min={2} max={30} value={turns} recMin={rec.turnsMin} recMax={rec.turnsMax}
        ticks={[2, 10, 20, 30]} help={t('admin.contentManagement.conversationLength.turnsHelp')}
        onChange={v => onChange({ targetTurns: Math.max(2, Math.min(30, v || rec.turnsMin)) })} />
      <Meter id="min-valid-turns" label={t('admin.contentManagement.conversationLength.minValidTurns', { count: rec.minValid })} unit={t('admin.contentManagement.conversationLength.turn')} min={1} max={turns} value={minValid}
        ticks={[1, turns]} help={t('admin.contentManagement.conversationLength.minValidHelp')}
        onChange={v => onChange({ minValidTurns: Math.max(1, Math.min(turns, v || rec.minValid)) })} />
    </EditorGroup>
  );
}
