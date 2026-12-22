import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@/lib/i18n';
import { Image as ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/queryClient';
import type { PersonaAvatarMode, PersonaLiveAvatar, PersonaStockAvatar, PersonaVoice } from '@shared/avatar/personaAvatar';
import { isLiveValidatedPersonaAvatar, isSelectableStockAvatar, personaAvatarCatalogSchema, personaVoiceCatalogPageSchema } from '@shared/avatar/personaAvatar';
import { PersonaAvatarCreationPanel, type PersonaAvatarSource } from '@/components/admin/PersonaAvatarCreationPanel';
import { PersonaAvatarValidationPanel } from '@/components/admin/PersonaAvatarValidationPanel';
import { LiveAvatarTestPanel } from '@/components/admin/LiveAvatarTestPanel';
import { AnamAvatarTestPanel } from '@/components/admin/AnamAvatarTestPanel';
import { AvatarVoiceTestPanel } from '@/components/admin/avatarTest/AvatarVoiceTestPanel';
import { PersonaSeedLivePanel } from './PersonaSeedLivePanel';
import { StockAvatarGallery } from './StockAvatarGallery';
import type { PersonaSeedDraft } from '@shared/avatar/personaSeedLive';
export type { PersonaAvatarMode, PersonaLiveAvatar } from '@shared/avatar/personaAvatar';

type AvatarAsset = {
  id: string;
  name: string;
  providerId: 'tavus' | 'anam';
  providerAvatarId: string | null;
  imageAssetId?: string;
  status: 'queued' | 'submitting' | 'processing' | 'ready' | 'failed' | 'reconciliation_required' | 'deleting' | 'deleted';
  capabilities: {
    reusable: boolean;
    liveRendering: boolean;
    validation: 'documentation_only' | 'provisioned' | 'live_verified';
  };
  liveValidated: boolean;
  liveValidation?: {
    status: 'unvalidated' | 'validated';
    runtimeSupported: boolean;
    method: 'client_playback_report' | null;
    sessionId: string | null;
    validatedAt: string | null;
  };
};

type AssetResponse = {
  projectId: string; assets: AvatarAsset[]; stockAvatars: PersonaStockAvatar[];
  voiceCatalog: { providers: Array<{ providerId: 'tavus' | 'anam'; status: 'available' | 'unconfigured' | 'unavailable'; errorCode: string | null }>; voices: PersonaVoice[] };
  voiceCatalogNextOffset: number | null;
  customLiveProviders: Array<'tavus' | 'anam'>;
  runtimeAvailable: false;
};

type Props = {
  creationSource?: PersonaAvatarSource;
  personaId?: string;
  seedSource?: string;
  seedDraft?: PersonaSeedDraft | null;
  onSeedDraftChange?: (draft: PersonaSeedDraft | null) => void;
  mode: PersonaAvatarMode;
  liveAvatar: PersonaLiveAvatar | null;
  videoManagementAllowed?: boolean;
  activeVideoEnabled?: boolean;
  onModeChange: (mode: PersonaAvatarMode) => void;
  onLiveAvatarChange: (avatar: PersonaLiveAvatar | null) => void;
};

let catalogRequestSequence = 0;

function displayCatalogName(name: string): string {
  return name.replace(/\b(Tavus|Anam)\b/gi, i18n.t('admin.contentManagement.persona.avatarSettings.avatarLabel'));
}

const provisioningLabelKeys: Record<AvatarAsset['status'], string> = {
  queued: 'admin.contentManagement.persona.avatarSettings.statusQueued',
  submitting: 'admin.contentManagement.persona.avatarSettings.statusSubmitting',
  processing: 'admin.contentManagement.persona.avatarSettings.statusProcessing',
  ready: 'admin.contentManagement.persona.avatarSettings.statusReady',
  failed: 'admin.contentManagement.persona.avatarSettings.statusFailed',
  reconciliation_required: 'admin.contentManagement.persona.avatarSettings.statusReconciliation',
  deleting: 'admin.contentManagement.persona.avatarSettings.statusDeleting',
  deleted: 'admin.contentManagement.persona.avatarSettings.statusDeleted',
};

function AssetThumbnail({ asset }: { asset: AvatarAsset }) {
  const { t } = useTranslation();
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const name = displayCatalogName(asset.name);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setThumbnailUrl(null);
    setUnavailable(!asset.imageAssetId);
    if (!asset.imageAssetId) return;

    void apiRequest(
      'GET',
      `/api/admin/personas/live-avatar/assets/${encodeURIComponent(asset.id)}/thumbnail`,
    )
      .then(response => response.blob())
      .then(blob => {
        if (!blob.type.startsWith('image/')) throw new Error('invalid_thumbnail_type');
        objectUrl = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setThumbnailUrl(objectUrl);
      })
      .catch(() => { if (active) setUnavailable(true); });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset.id, asset.imageAssetId]);

  return (
    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-100">
      {asset.imageAssetId && thumbnailUrl && !unavailable ? (
        <img
          src={thumbnailUrl}
          alt={t('admin.contentManagement.persona.avatarSettings.thumbnailAlt', { name })}
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setUnavailable(true)}
        />
      ) : (
        <div role="img" aria-label={t('admin.contentManagement.persona.avatarSettings.noPreviewAria', { name })} className="flex flex-col items-center gap-1 px-1 text-center text-[10px] text-slate-500">
          <ImageIcon size={22} aria-hidden="true" />
          <span>{asset.imageAssetId && !unavailable ? t('admin.contentManagement.persona.avatarSettings.loadingPreview') : t('admin.contentManagement.persona.avatarSettings.noPreview')}</span>
        </div>
      )}
    </div>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'ZodError') return i18n.t('admin.contentManagement.persona.avatarSettings.errInvalidCatalog');
  const message = error instanceof Error ? error.message : '';
  if (/persona_voice_unavailable|VOICE_NOT_AVAILABLE|VOICE_GENDER_CHANGED/.test(message)) {
    return i18n.t('admin.contentManagement.persona.avatarSettings.errVoiceUnavailable');
  }
  if (/403/.test(message)) return i18n.t('admin.contentManagement.persona.avatarSettings.errPermission');
  if (/서버에 연결할 수 없습니다|Failed to fetch|NetworkError|fetch/i.test(message)) {
    return i18n.t('admin.contentManagement.persona.avatarSettings.errNetwork');
  }
  return message || i18n.t('admin.contentManagement.persona.avatarSettings.errLoadFailed');
}

export function PersonaAvatarSettings({ mode, liveAvatar, onModeChange, onLiveAvatarChange, videoManagementAllowed = true, activeVideoEnabled = false,
  creationSource, personaId, seedSource = '', seedDraft = null, onSeedDraftChange }: Props) {
  const { t } = useTranslation();
  const [assets, setAssets] = useState<AvatarAsset[] | null>(null);
  const [stockAvatars, setStockAvatars] = useState<PersonaStockAvatar[] | null>(null);
  const [voiceCatalog, setVoiceCatalog] = useState<AssetResponse['voiceCatalog'] | null>(null);
  const [voiceNextOffset, setVoiceNextOffset] = useState<number | null>(null);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [voiceLoadError, setVoiceLoadError] = useState(false);
  const [voiceGenderFilter, setVoiceGenderFilter] = useState<'all' | 'male' | 'female' | 'neutral'>('all');
  const [voiceSearch, setVoiceSearch] = useState('');
  const [browseProvider, setBrowseProvider] = useState<'all' | 'tavus' | 'anam'>('all');
  const [customLiveProviders, setCustomLiveProviders] = useState<AssetResponse['customLiveProviders']>(['tavus']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [testEntry, setTestEntry] = useState<'basic' | 'voice' | null>(null);
  const [selectedKind, setSelectedKind] = useState<'stock' | 'custom'>(
    liveAvatar ? (liveAvatar.kind === 'stock' ? 'stock' : 'custom') : seedDraft ? 'custom' : 'stock',
  );
  const [creationBusy, setCreationBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [creationOpen, setCreationOpen] = useState(false);
  const [seedPanelOpen, setSeedPanelOpen] = useState(false);
  const mountedRef = useRef(false);
  const requestRef = useRef(0);
  const seedFlow = Boolean(personaId && onSeedDraftChange);

  useEffect(() => {
    if (liveAvatar) {
      setSelectedKind(liveAvatar.kind === 'stock' ? 'stock' : 'custom');
    }
  }, [liveAvatar]);

  useEffect(() => {
    setVoiceSearch('');
    setVoiceGenderFilter('all');
  }, [liveAvatar?.providerId]);

  useEffect(() => {
    if (mode === 'live' && selectedKind === 'custom' && seedFlow && assets === null && !loading && !error) {
      void loadAssets();
    }
  }, [mode, selectedKind, seedFlow]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current = ++catalogRequestSequence;
    };
  }, []);

  const loadAssets = async () => {
    const requestId = ++catalogRequestSequence;
    requestRef.current = requestId;
    setLoading(true);
    setLoadingVoices(false);
    setVoiceLoadError(false);
    setError(null);
    try {
      const response = await apiRequest('GET', '/api/admin/personas/live-avatar/assets');
      const result: AssetResponse = personaAvatarCatalogSchema.parse(await response.json());
      if (!mountedRef.current || requestRef.current !== requestId) return;
      setAssets(result.assets);
      setStockAvatars(result.stockAvatars);
      setVoiceCatalog(result.voiceCatalog);
      setVoiceNextOffset(result.voiceCatalogNextOffset);
      setCustomLiveProviders(result.customLiveProviders);
      setProjectId(result.projectId);
    } catch (cause) {
      if (!mountedRef.current || requestRef.current !== requestId) return;
      setError(errorMessage(cause));
    } finally {
      if (mountedRef.current && requestRef.current === requestId) setLoading(false);
    }
  };

  const loadRemainingVoices = async () => {
    if (loadingVoices || loading || !projectId || voiceNextOffset === null) return;
    const requestId = requestRef.current;
    const isCurrent = () => mountedRef.current && requestRef.current === requestId;
    setLoadingVoices(true);
    setVoiceLoadError(false);
    let offset: number | null = voiceNextOffset;
    try {
      while (offset !== null && isCurrent()) {
        const query = new URLSearchParams({ projectId, offset: String(offset) });
        const response = await apiRequest('GET', `/api/admin/personas/live-avatar/voices?${query}`);
        const page = personaVoiceCatalogPageSchema.parse(await response.json());
        if (!isCurrent()) return;
        if (page.nextOffset !== null && page.nextOffset <= offset) throw new Error('invalid_voice_catalog_offset');
        setVoiceCatalog(previous => {
          const unique = new Map<string, PersonaVoice>();
          for (const voice of [...(previous?.voices ?? []), ...page.voices]) unique.set(`${voice.providerId}:${voice.id}`, voice);
          return { providers: page.providers, voices: Array.from(unique.values()) };
        });
        offset = page.nextOffset;
        setVoiceNextOffset(offset);
      }
    } catch {
      if (isCurrent()) setVoiceLoadError(true);
    } finally {
      if (isCurrent()) setLoadingVoices(false);
    }
  };

  const customAssetId = liveAvatar && liveAvatar.kind !== 'stock' ? liveAvatar.assetId : null;
  const stockAvatarId = liveAvatar?.kind === 'stock' ? liveAvatar.avatarId : null;
  const selectedAsset = assets?.find(asset => asset.id === customAssetId);
  const selectedStock = stockAvatars?.find(avatar => avatar.id === stockAvatarId && avatar.providerId === liveAvatar?.providerId);
  const selectedVoice = liveAvatar?.voiceSelection;
  const selectedVoiceEntry = selectedVoice && voiceCatalog?.voices.find(voice =>
    voice.providerId === liveAvatar?.providerId && voice.id === selectedVoice.voiceId && voice.gender === selectedVoice.gender);
  const selectedVoiceProvider = liveAvatar && voiceCatalog?.providers.find(provider => provider.providerId === liveAvatar.providerId);
  const providerVoices = voiceCatalog?.voices.filter(voice =>
    voice.providerId === liveAvatar?.providerId && voice.gender !== 'unclassified' && voice.available) ?? [];
  const selectableVoices = providerVoices.filter(voice =>
    (voiceGenderFilter === 'all' || voice.gender === voiceGenderFilter) &&
    voice.name.toLocaleLowerCase().includes(voiceSearch.trim().toLocaleLowerCase()));
  const selectedMissing = Boolean(liveAvatar && assets && !selectedAsset && !selectedStock);
  const selectedTavusCustom = Boolean(liveAvatar && liveAvatar.kind !== 'stock' && liveAvatar.providerId === 'tavus');
  const selectedLucy = liveAvatar?.kind === 'stock' && liveAvatar.providerId === 'tavus' && liveAvatar.avatarId === 'tavus-stock-lucy';
  const selectedAnam = liveAvatar?.kind === 'stock' && liveAvatar.providerId === 'anam' && liveAvatar.avatarId === 'anam-persona-default';
  const hasSelectedTest = Boolean(selectedTavusCustom || selectedLucy || selectedAnam);
  const selectableAssets = (assets ?? []).filter(asset =>
    asset.status === 'ready' &&
    asset.capabilities.reusable &&
    Boolean(asset.providerAvatarId) &&
    customLiveProviders.includes(asset.providerId)
  );
  const browsedAssets = selectableAssets.filter(asset => browseProvider === 'all' || asset.providerId === browseProvider);
  const customProviderUnavailable = browseProvider !== 'all' && !customLiveProviders.includes(browseProvider);

  const chooseAsset = (assetId: string) => {
    if (testBusy) return;
    setTestEntry(null);
    if (!assetId) {
      onLiveAvatarChange(null);
      return;
    }
    const asset = selectableAssets.find(candidate => candidate.id === assetId);
    if (!asset) return;
    onLiveAvatarChange({
      kind: 'custom',
      assetId: asset.id,
      providerId: asset.providerId,
      voiceMode: 'roleplayx',
      validationStatus: isLiveValidatedPersonaAvatar(asset) ? 'live_verified' : 'unverified',
      activation: 'draft',
      ...(projectId ? { projectId } : {}),
    });
    if (seedFlow) {
      onSeedDraftChange?.(null);
      setSeedPanelOpen(false);
    }
  };

  const chooseStock = (avatarId: string) => {
    if (testBusy) return;
    setTestEntry(null);
    if (!avatarId) return onLiveAvatarChange(null);
    const avatar = stockAvatars?.find(candidate => candidate.id === avatarId && isSelectableStockAvatar(candidate));
    if (!avatar) return;
    onLiveAvatarChange({
      kind: 'stock', avatarId: avatar.id, providerId: avatar.providerId as 'tavus' | 'anam',
      voiceMode: 'roleplayx', validationStatus: 'unverified', activation: 'draft',
      ...(projectId ? { projectId } : {}),
    });
  };

  const chooseVoice = (voiceId: string) => {
    if (!liveAvatar) return;
    const { voiceSelection: _oldSelection, ...withoutVoice } = liveAvatar;
    if (!voiceId) {
      onLiveAvatarChange(withoutVoice);
      return;
    }
    const voice = selectableVoices.find(item => item.id === voiceId);
    if (!voice) return;
    onLiveAvatarChange({ ...liveAvatar, voiceSelection: { voiceId: voice.id, gender: voice.gender as 'male' | 'female' | 'neutral' } });
  };

  const chooseKind = (kind: 'stock' | 'custom') => {
    if (testBusy || creationBusy) return;
    setSelectedKind(kind);
    setTestEntry(null);
    if (liveAvatar && (kind === 'stock') !== (liveAvatar.kind === 'stock')) onLiveAvatarChange(null);
  };
  const changeMode = (nextMode: PersonaAvatarMode) => {
    if (testBusy || creationBusy) return;
    if (nextMode !== 'live') setTestEntry(null);
    onModeChange(nextMode);
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="persona-avatar-settings-title">
      <div className="mb-4">
        <h3 id="persona-avatar-settings-title" className="text-base font-bold text-slate-900">{t('admin.contentManagement.persona.avatarSettings.title')}</h3>
        <p className="mt-1 text-sm text-slate-600">{t('admin.contentManagement.persona.avatarSettings.subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('admin.contentManagement.persona.avatarSettings.title')}>
        {([
          ['image', t('admin.contentManagement.persona.avatarSettings.modeImage')],
          ['video', t('admin.contentManagement.persona.avatarSettings.modeVideo')],
          ['live', t('admin.contentManagement.persona.avatarSettings.modeLive')],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            disabled={!videoManagementAllowed && (value === 'video' || (value === 'image' && activeVideoEnabled)) || testBusy || creationBusy}
            onClick={() => changeMode(value)}
            className={`min-h-11 rounded-md border px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              mode === value
                ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-600'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {!videoManagementAllowed && <p className="mt-2 text-xs text-slate-500">{t('admin.contentManagement.persona.avatarSettings.videoPermissionRequired')}</p>}

      {mode === 'live' && (
        <div className="mt-4 space-y-4">
          {!liveAvatar && (
            <div role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p className="font-semibold">{t('admin.contentManagement.persona.avatarSettings.unlinkedTitle')}</p>
              <p className="mt-1">{t('admin.contentManagement.persona.avatarSettings.unlinkedDesc')}</p>
            </div>
          )}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-700">{t('admin.contentManagement.persona.avatarSettings.kindLegend')}</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('admin.contentManagement.persona.avatarSettings.kindLegend')}>
              {([
                ['stock', t('admin.contentManagement.persona.avatarSettings.kindStock')],
                ['custom', t('admin.contentManagement.persona.avatarSettings.kindCustom')],
              ] as const).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={selectedKind === kind}
                  disabled={testBusy || creationBusy}
                  onClick={() => chooseKind(kind)}
                  className={`min-h-11 rounded-md border px-4 py-2 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                    selectedKind === kind
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-600'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {(testBusy || creationBusy) && (
              <p className="text-xs text-amber-800" role="status">
                {testBusy
                  ? t('admin.contentManagement.persona.avatarSettings.testBusyNotice')
                  : t('admin.contentManagement.persona.avatarSettings.creationBusyNotice')}
              </p>
            )}
          </fieldset>

          <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-bold">{t('admin.contentManagement.persona.avatarSettings.refNoticeTitle')}</p>
            <p className="mt-1 leading-relaxed">
              {t('admin.contentManagement.persona.avatarSettings.refNoticeDesc')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={loadAssets} disabled={loading || testBusy}>
              {loading
                ? t('admin.contentManagement.persona.avatarSettings.loadingCatalog')
                : assets === null
                  ? t('admin.contentManagement.persona.avatarSettings.loadCatalog')
                  : t('admin.contentManagement.persona.avatarSettings.refreshCatalog')}
            </Button>
            {projectId && <span className="text-xs text-slate-500">{t('admin.contentManagement.persona.avatarSettings.projectLabel', { projectId })}</span>}
          </div>

          {loading && (
            <div role="status" className="space-y-2 rounded-md border border-slate-200 p-3">
              <div className="h-3 w-2/5 animate-pulse rounded bg-slate-200" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-slate-100" />
              <span className="sr-only">{t('admin.contentManagement.persona.avatarSettings.loadingCatalogSr')}</span>
            </div>
          )}
          {error && (
            <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p>{error}</p>
              <Button type="button" variant="link" className="h-auto p-0 text-red-800" onClick={loadAssets} disabled={loading}>
                {t('admin.contentManagement.persona.avatarSettings.retry')}
              </Button>
            </div>
          )}

          {!loading && !error && stockAvatars !== null && (
            <label className="block max-w-xs text-sm font-medium text-slate-700">
              {t('admin.contentManagement.persona.avatarSettings.providerLabel')}
              <select value={browseProvider} disabled={testBusy || creationBusy}
                onChange={event => setBrowseProvider(event.target.value as typeof browseProvider)}
                className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
                <option value="all">{t('admin.contentManagement.persona.avatarSettings.allProviders')}</option>
                <option value="tavus">Tavus</option>
                <option value="anam">Anam</option>
              </select>
            </label>
          )}

          {liveAvatar && selectedKind === (liveAvatar.kind === 'stock' ? 'stock' : 'custom') && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <p className="font-semibold text-slate-800">{t('admin.contentManagement.persona.avatarSettings.linkedTitle')}</p>
                  <p className="mt-1 break-all text-slate-600">
                    {t('admin.contentManagement.persona.avatarSettings.linkedExternal', {
                      kind: liveAvatar.kind === 'stock'
                        ? t('admin.contentManagement.persona.avatarSettings.kindStock')
                        : t('admin.contentManagement.persona.avatarSettings.kindCustom'),
                    })}
                  </p>
                </div>
                 <Button type="button" variant="link" className="h-auto p-0" disabled={testBusy} onClick={() => { setTestEntry(null); onLiveAvatarChange(null); }}>
                   {t('admin.contentManagement.persona.avatarSettings.unlinkButton')}
                </Button>
              </div>
            </div>
          )}

          {liveAvatar && selectedKind === (liveAvatar.kind === 'stock' ? 'stock' : 'custom') && (
            <section className="space-y-3 rounded-md border border-indigo-200 bg-indigo-50/50 p-4" aria-label={t('admin.contentManagement.persona.avatarSettings.voiceSectionAria')}>
              <div>
                <h4 className="text-sm font-semibold text-slate-800">{t('admin.contentManagement.persona.avatarSettings.voiceSectionTitle')}</h4>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {t('admin.contentManagement.persona.avatarSettings.voiceSectionDesc')}
                </p>
              </div>
              {!voiceCatalog ? (
                <p className="text-xs text-slate-600">{t('admin.contentManagement.persona.avatarSettings.voiceCatalogHint')}</p>
              ) : selectedVoiceProvider?.status !== 'available' ? (
                <p className="text-xs text-amber-900" role="status">
                  {t('admin.contentManagement.persona.avatarSettings.voiceProviderUnavailable', {
                    provider: liveAvatar.providerId === 'anam' ? 'Anam' : 'Tavus',
                  })}
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                    {t('admin.contentManagement.persona.avatarSettings.voiceSearchLabel')}
                    <input type="search" value={voiceSearch} onChange={event => setVoiceSearch(event.target.value)}
                      className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm" />
                  </label>
                  <label className="text-xs font-medium text-slate-700">
                    {t('admin.contentManagement.persona.avatarSettings.voiceGenderLabel')}
                    <select
                      aria-label={t('admin.contentManagement.persona.avatarSettings.voiceGenderLabel')}
                      value={voiceGenderFilter}
                      disabled={testBusy || creationBusy}
                      onChange={event => setVoiceGenderFilter(event.target.value as typeof voiceGenderFilter)}
                      className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="all">{t('admin.contentManagement.persona.avatarSettings.genderAll')}</option>
                      <option value="male">{t('admin.contentManagement.persona.avatarSettings.genderMale')}</option>
                      <option value="female">{t('admin.contentManagement.persona.avatarSettings.genderFemale')}</option>
                      <option value="neutral">{t('admin.contentManagement.persona.avatarSettings.genderNeutral')}</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-slate-700">
                    {t('admin.contentManagement.persona.avatarSettings.voiceModelLabel')}
                    <select
                      aria-label={t('admin.contentManagement.persona.avatarSettings.voiceModelLabel')}
                      value={selectedVoice?.voiceId ?? ''}
                      disabled={testBusy || creationBusy}
                      onChange={event => chooseVoice(event.target.value)}
                      className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">{t('admin.contentManagement.persona.avatarSettings.useProviderDefaultVoice')}</option>
                      {selectedVoice && !selectableVoices.some(voice => voice.id === selectedVoice.voiceId) && (
                        <option value={selectedVoice.voiceId}>{t('admin.contentManagement.persona.avatarSettings.currentSelectionOption', { name: selectedVoiceEntry?.name ?? t('admin.contentManagement.persona.avatarSettings.savedVoiceFallback') })}</option>
                      )}
                      {selectableVoices.map(voice => (
                        <option key={`${voice.providerId}:${voice.id}`} value={voice.id}>
                          {voice.name}{voice.genderSource === 'admin' ? t('admin.contentManagement.persona.avatarSettings.adminClassifiedSuffix') : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {selectedVoice && !selectedVoiceEntry && voiceCatalog && voiceNextOffset === null && (
                <p className="text-xs text-amber-900" role="alert">
                  {t('admin.contentManagement.persona.avatarSettings.savedVoiceMissing')}
                </p>
              )}
              {selectedVoiceEntry && (
                <p className="text-xs text-slate-600" role="status">
                  {t('admin.contentManagement.persona.avatarSettings.selectedVoiceStatus', {
                    name: selectedVoiceEntry.name,
                    source: selectedVoiceEntry.genderSource === 'admin'
                      ? t('admin.contentManagement.persona.avatarSettings.genderSourceAdmin')
                      : t('admin.contentManagement.persona.avatarSettings.genderSourceProvider'),
                  })}
                </p>
              )}
              {selectedVoiceProvider?.status === 'available' && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span role="status">{voiceSearch
                    ? t('admin.contentManagement.persona.avatarSettings.voiceSearchCount', { count: selectableVoices.length })
                    : t('admin.contentManagement.persona.avatarSettings.voiceLoadedCount', { count: providerVoices.length })}</span>
                  {voiceNextOffset !== null && <Button type="button" size="sm" variant="outline"
                    disabled={loading || loadingVoices || testBusy || creationBusy} onClick={() => void loadRemainingVoices()}>
                    {loadingVoices
                      ? t('admin.contentManagement.persona.avatarSettings.loadingMoreVoices')
                      : t('admin.contentManagement.persona.avatarSettings.loadMoreVoices')}
                  </Button>}
                </div>
              )}
              {voiceLoadError && <p className="text-xs text-amber-900" role="alert">{t('admin.contentManagement.persona.avatarSettings.voiceLoadError')}</p>}
            </section>
          )}

          {selectedKind === 'stock' && liveAvatar?.kind === 'stock' && selectedStock && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-semibold text-slate-800">{t('admin.contentManagement.persona.avatarSettings.selectedStockTitle')}</p>
               <p className="mt-1 text-slate-600">{displayCatalogName(selectedStock.name)} · {isSelectableStockAvatar(selectedStock)
                 ? t('admin.contentManagement.persona.avatarSettings.stockSelectable')
                 : t('admin.contentManagement.persona.avatarSettings.stockUnavailable')}</p>
            </div>
          )}
          {selectedKind === 'stock' && liveAvatar?.kind === 'stock' && selectedMissing && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {t('admin.contentManagement.persona.avatarSettings.selectedStockMissing')}
            </p>
          )}

          {selectedKind === 'stock' && stockAvatars !== null && !loading && !error && (
            <div className="space-y-2">
              <div className="rounded-md border border-indigo-200 bg-indigo-50 p-3 text-xs leading-relaxed text-indigo-900" role="note">
                {t('admin.contentManagement.persona.avatarSettings.stockCatalogNote')}
              </div>
              <p className="text-sm font-semibold text-slate-700">{t('admin.contentManagement.persona.avatarSettings.kindStock')}</p>
              <StockAvatarGallery
                avatars={browseProvider === 'all' ? stockAvatars : stockAvatars.filter(avatar => avatar.providerId === browseProvider)}
                selectedId={selectedStock ? stockAvatarId : null}
                selectedProviderId={selectedStock ? liveAvatar?.providerId ?? null : null}
                disabled={testBusy}
                onSelect={chooseStock}
                displayName={displayCatalogName}
              />
              <p className="text-xs text-slate-500">{t('admin.contentManagement.persona.avatarSettings.stockSaveNote')}</p>
            </div>
          )}

          {selectedKind === 'custom' && liveAvatar?.kind !== 'stock' && selectedAsset && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-semibold text-slate-800">{t('admin.contentManagement.persona.avatarSettings.selectedCustomTitle')}</p>
              <p className="mt-1 text-slate-600">
                {t('admin.contentManagement.persona.avatarSettings.routerAssetStatus', { status: t(provisioningLabelKeys[selectedAsset.status]) })}
              </p>
              {!selectableAssets.some(asset => asset.id === selectedAsset.id) && (
                <p className="mt-1 text-amber-800">{t('admin.contentManagement.persona.avatarSettings.assetIneligible')}</p>
              )}
            </div>
          )}
          {selectedKind === 'custom' && liveAvatar?.kind !== 'stock' && selectedMissing && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {t('admin.contentManagement.persona.avatarSettings.selectedCustomMissing')}
            </p>
          )}

          {selectedKind === 'custom' && assets !== null && browseProvider === 'all' && !customLiveProviders.includes('anam') && (
            <p role="note" className="text-xs text-slate-600">
              {t('admin.contentManagement.persona.avatarSettings.anamStockOnlyNote')}
            </p>
          )}
          {selectedKind === 'custom' && assets !== null && !loading && !error && (
            customProviderUnavailable ? (
              <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                {t('admin.contentManagement.persona.avatarSettings.customProviderUnsupported', { provider: browseProvider === 'anam' ? 'Anam' : 'Tavus' })}
              </p>
            ) : browsedAssets.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-300 p-4 text-sm text-slate-600">
                {t('admin.contentManagement.persona.avatarSettings.noCustomAssets')}
              </div>
            ) : (
              <div className="space-y-2">
                {seedFlow ? (
                  <div className="space-y-2" aria-label={t('admin.contentManagement.persona.avatarSettings.customCatalogAria')}>
                    <p className="text-sm font-semibold text-slate-700">{t('admin.contentManagement.persona.avatarSettings.customCatalogTitle')}</p>
                    <p className="text-xs leading-relaxed text-slate-600">
                      {t('admin.contentManagement.persona.avatarSettings.customCatalogDesc')}
                    </p>
                    {browsedAssets.map(asset => {
                      const selected = customAssetId === asset.id;
                      return (
                        <div key={asset.id} className={`flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between ${selected ? 'border-indigo-400 bg-indigo-50/60' : 'border-slate-200 bg-white'}`}>
                          <AssetThumbnail asset={asset} />
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-sm font-semibold text-slate-800">{displayCatalogName(asset.name)}</p>
                            <p className="mt-1 break-all font-mono text-xs text-slate-500">{t('admin.contentManagement.persona.avatarSettings.assetIdLabel', { id: asset.id })}</p>
                            <p className="mt-1 text-xs text-slate-600">{t('admin.contentManagement.persona.avatarSettings.routerStatusLabel', { status: t(provisioningLabelKeys[asset.status]) })}</p>
                            {selected && <p className="mt-1 text-xs font-semibold text-indigo-800">{t('admin.contentManagement.persona.avatarSettings.linkedToDraftSaveNote')}</p>}
                          </div>
                          <Button type="button" size="sm" variant={selected ? 'default' : 'outline'} disabled={testBusy} onClick={() => chooseAsset(asset.id)}>
                            {selected ? t('admin.contentManagement.persona.avatarSettings.selectedButton') : t('admin.contentManagement.persona.avatarSettings.selectThisAsset')}
                          </Button>
                        </div>
                      );
                    })}
                    <p className="text-xs leading-relaxed text-slate-500">
                      {t('admin.contentManagement.persona.avatarSettings.keepSelectionNote')}
                    </p>
                  </div>
                ) : (
                  <>
                    <label htmlFor="live-avatar-asset" className="text-sm font-semibold text-slate-700">{t('admin.contentManagement.persona.avatarSettings.selectCustomAssetLabel')}</label>
                    <select
                      id="live-avatar-asset"
                      value={selectedAsset ? customAssetId ?? '' : ''}
                      disabled={testBusy}
                      onChange={event => chooseAsset(event.target.value)}
                      className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">{t('admin.contentManagement.persona.avatarSettings.selectAssetPlaceholder')}</option>
                      {browsedAssets.map(asset => (
                          <option key={asset.id} value={asset.id}>
                            {t('admin.contentManagement.persona.avatarSettings.assetOptionLabel', {
                              name: displayCatalogName(asset.name),
                              status: t(provisioningLabelKeys[asset.status]),
                            })}
                          </option>
                      ))}
                    </select>
                  </>
                )}
                <p className="text-xs leading-relaxed text-slate-500">
                  {t('admin.contentManagement.persona.avatarSettings.selectionCriteriaNote')}
                </p>
              </div>
            )
          )}

          {selectedKind === 'custom' && !customProviderUnavailable && customLiveProviders.includes('tavus') && browseProvider !== 'anam' && (
            personaId && onSeedDraftChange ? (
              <>
                {liveAvatar && liveAvatar.kind !== 'stock' && !liveAvatar.seedImageAssetId && !seedPanelOpen ? (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <p className="text-sm font-semibold text-slate-800">{t('admin.contentManagement.persona.avatarSettings.independentAssetTitle')}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{t('admin.contentManagement.persona.avatarSettings.independentAssetDesc')}</p>
                    <Button type="button" size="sm" variant="outline" className="mt-3" disabled={testBusy} onClick={() => setSeedPanelOpen(true)}>{t('admin.contentManagement.persona.avatarSettings.openSeedPrep')}</Button>
                  </div>
                ) : !testBusy && !testEntry ? (
                  <PersonaSeedLivePanel
                    personaId={personaId} source={seedSource} draft={seedDraft}
                    onDraftChange={onSeedDraftChange} onSelect={onLiveAvatarChange} onActivityChange={setCreationBusy}
                  />
                ) : null}
              </>
            ) :
            <section className="rounded-md border border-slate-200 bg-white p-3" aria-labelledby="persona-create-disclosure">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 id="persona-create-disclosure" className="text-sm font-semibold text-slate-800">{t('admin.contentManagement.persona.avatarSettings.needNewCustomTitle')}</h4>
                  <p className="mt-1 text-xs text-slate-600">{t('admin.contentManagement.persona.avatarSettings.needNewCustomDesc')}</p>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={creationBusy} aria-expanded={creationOpen}
                  onClick={() => setCreationOpen(open => !open)}>
                  {creationOpen ? t('admin.contentManagement.persona.avatarSettings.closeCreateForm') : t('admin.contentManagement.persona.avatarSettings.openCreateForm')}
                </Button>
              </div>
              <div className={creationOpen ? 'mt-3' : ''} hidden={!creationOpen} aria-hidden={!creationOpen}>
                <PersonaAvatarCreationPanel source={creationSource} onSubmitted={() => void loadAssets()} onActivityChange={setCreationBusy} />
              </div>
            </section>
          )}
          {liveAvatar && selectedKind === (liveAvatar.kind === 'stock' ? 'stock' : 'custom') && <div className="space-y-2">
            <p className="rounded-md border border-indigo-200 bg-indigo-50 p-3 text-xs leading-relaxed text-indigo-950">
              {t('admin.contentManagement.persona.avatarSettings.routerConnectNote')}
            </p>
            {hasSelectedTest ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={testBusy || creationBusy}
                  aria-expanded={testEntry === 'voice'} onClick={() => setTestEntry(open => open === 'voice' ? null : 'voice')}>
                  {testEntry === 'voice'
                    ? t('admin.contentManagement.persona.avatarSettings.closeVoiceTest')
                    : t('admin.contentManagement.persona.avatarSettings.openVoiceTest')}
                </Button>
                <Button type="button" variant="outline" disabled={testBusy || creationBusy}
                  aria-expanded={testEntry === 'basic'} onClick={() => setTestEntry(open => open === 'basic' ? null : 'basic')}>
                  {testEntry === 'basic'
                    ? t('admin.contentManagement.persona.avatarSettings.closeSelectedTest')
                    : t('admin.contentManagement.persona.avatarSettings.openSelectedTest')}
                </Button>
              </div>
            ) : (
              <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                {liveAvatar.kind !== 'stock'
                  ? t('admin.contentManagement.persona.avatarSettings.unsupportedCustomTest')
                  : t('admin.contentManagement.persona.avatarSettings.unsupportedStockTest')}
              </p>
            )}
            {(testEntry === 'voice' || (testEntry === 'basic' && selectedAnam && Boolean(selectedVoice))) && hasSelectedTest && (
              <AvatarVoiceTestPanel key={liveAvatar.kind === 'stock' ? liveAvatar.avatarId : liveAvatar.assetId}
                target={liveAvatar.kind === 'stock' ? liveAvatar.avatarId : liveAvatar.assetId}
                initialVoice={selectedVoice} initialVoiceName={selectedVoiceEntry?.name} onActivityChange={setTestBusy} />
            )}
            {testEntry === 'basic' && liveAvatar.kind !== 'stock' && selectedTavusCustom && (
                <PersonaAvatarValidationPanel key={liveAvatar.assetId} assetId={liveAvatar.assetId} assetName={displayCatalogName(selectedAsset?.name ?? t('admin.contentManagement.persona.avatarSettings.savedCustomAssetFallback'))} onReported={() => void loadAssets()} onActivityChange={setTestBusy} />
            )}
            {testEntry === 'basic' && selectedLucy && <LiveAvatarTestPanel onActivityChange={setTestBusy} />}
            {testEntry === 'basic' && selectedAnam && !selectedVoice && <AnamAvatarTestPanel onActivityChange={setTestBusy} />}
          </div>}
        </div>
      )}
    </section>
  );
}
