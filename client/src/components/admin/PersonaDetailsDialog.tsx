import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface PersonaDetails {
  id: string;
  mbti: string;
  personality_traits?: string[] | null;
  communication_style?: string | null;
  motivation?: string | null;
  fears?: string[] | null;
  background?: {
    personal_values?: string[] | null;
    hobbies?: string[] | null;
    social?: {
      preference?: string | null;
      behavior?: string | null;
    } | null;
  } | null;
  communication_patterns?: {
    opening_style?: string | null;
    key_phrases?: string[] | null;
    response_to_arguments?: Record<string, string> | null;
    win_conditions?: string[] | null;
  } | null;
  voice?: {
    tone?: string | null;
    pace?: string | null;
  } | null;
}

interface PersonaDetailsDialogProps {
  persona: PersonaDetails | null;
  onOpenChange: (open: boolean) => void;
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
      {children}
    </section>
  );
}

function DetailValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-sm leading-relaxed text-slate-700">{value}</dd>
    </div>
  );
}

function DetailTags({ values }: { values: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((value, index) => (
        <Badge key={`${value}-${index}`} variant="secondary" className="text-xs">
          {value}
        </Badge>
      ))}
    </div>
  );
}

export function PersonaDetailsDialog({ persona, onOpenChange }: PersonaDetailsDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={Boolean(persona)} onOpenChange={onOpenChange}>
      {persona && (
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t('admin.personaManager.detailTitle', { mbti: persona.mbti, id: persona.id })}
            </DialogTitle>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            {!!persona.personality_traits?.length && (
              <DetailSection title={t('admin.personaManager.card.personalityTraits')}>
                <DetailTags values={persona.personality_traits} />
              </DetailSection>
            )}

            {!!persona.communication_style?.trim() && (
              <DetailSection title={t('admin.personaManager.communicationStyle')}>
                <p className="text-sm leading-relaxed text-slate-700">{persona.communication_style}</p>
              </DetailSection>
            )}

            {!!persona.motivation?.trim() && (
              <DetailSection title={t('admin.personaManager.card.motivation')}>
                <p className="text-sm leading-relaxed text-slate-700">{persona.motivation}</p>
              </DetailSection>
            )}

            {!!persona.fears?.length && (
              <DetailSection title={t('admin.personaManager.card.fears')}>
                <DetailTags values={persona.fears} />
              </DetailSection>
            )}

            {persona.background && (
              (persona.background.personal_values?.length ?? 0) > 0 ||
              (persona.background.hobbies?.length ?? 0) > 0 ||
              !!persona.background.social?.preference?.trim() ||
              !!persona.background.social?.behavior?.trim()
            ) && (
              <DetailSection title={t('admin.personaManager.card.background')}>
                <dl className="space-y-3">
                  {!!persona.background.personal_values?.length && (
                    <div>
                      <dt className="mb-1 text-xs font-medium text-slate-500">
                        {t('admin.personaManager.card.values')}
                      </dt>
                      <dd><DetailTags values={persona.background.personal_values} /></dd>
                    </div>
                  )}
                  {!!persona.background.hobbies?.length && (
                    <div>
                      <dt className="mb-1 text-xs font-medium text-slate-500">
                        {t('admin.personaManager.card.hobbies')}
                      </dt>
                      <dd><DetailTags values={persona.background.hobbies} /></dd>
                    </div>
                  )}
                  {!!persona.background.social?.preference?.trim() && (
                    <DetailValue
                      label={t('admin.personaManager.form.socialPreference')}
                      value={persona.background.social.preference}
                    />
                  )}
                  {!!persona.background.social?.behavior?.trim() && (
                    <DetailValue
                      label={t('admin.personaManager.form.socialBehavior')}
                      value={persona.background.social.behavior}
                    />
                  )}
                </dl>
              </DetailSection>
            )}

            {persona.communication_patterns && (
              (persona.communication_patterns.opening_style?.trim() ?? '') !== '' ||
              (persona.communication_patterns.key_phrases?.length ?? 0) > 0 ||
              (persona.communication_patterns.win_conditions?.length ?? 0) > 0 ||
              Object.keys(persona.communication_patterns.response_to_arguments ?? {}).length > 0
            ) && (
              <DetailSection title={t('admin.personaManager.card.communicationPatterns')}>
                <dl className="space-y-3">
                  {!!persona.communication_patterns.opening_style?.trim() && (
                    <DetailValue
                      label={t('admin.personaManager.card.openingStyle')}
                      value={persona.communication_patterns.opening_style}
                    />
                  )}
                  {!!persona.communication_patterns.key_phrases?.length && (
                    <div>
                      <dt className="mb-1 text-xs font-medium text-slate-500">
                        {t('admin.personaManager.card.keyPhrases')}
                      </dt>
                      <dd><DetailTags values={persona.communication_patterns.key_phrases} /></dd>
                    </div>
                  )}
                  {Object.entries(persona.communication_patterns.response_to_arguments ?? {}).map(([key, value]) => (
                    <DetailValue key={key} label={key} value={value} />
                  ))}
                  {!!persona.communication_patterns.win_conditions?.length && (
                    <div>
                      <dt className="mb-1 text-xs font-medium text-slate-500">
                        {t('admin.personaManager.card.winConditions')}
                      </dt>
                      <dd><DetailTags values={persona.communication_patterns.win_conditions} /></dd>
                    </div>
                  )}
                </dl>
              </DetailSection>
            )}

            {!!(persona.voice?.tone?.trim() || persona.voice?.pace?.trim()) && (
              <DetailSection title={t('admin.personaManager.card.voiceTraits')}>
                <dl className="grid gap-3 sm:grid-cols-2">
                  {!!persona.voice?.tone?.trim() && (
                    <DetailValue label={t('admin.personaManager.card.tone')} value={persona.voice.tone} />
                  )}
                  {!!persona.voice?.pace?.trim() && (
                    <DetailValue label={t('admin.personaManager.card.pace')} value={persona.voice.pace} />
                  )}
                </dl>
              </DetailSection>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
