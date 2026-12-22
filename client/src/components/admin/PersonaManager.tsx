import { useCreateRequest } from "@/hooks/useCreateRequest";
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { AutoResizeTextarea } from '@/components/ui/auto-resize-textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { MoreVertical, RefreshCw, Languages, Download, Upload, Wand2, Eye, Images } from 'lucide-react';
import { PersonaEditor, PersonaEditorRegion } from './personaEditor/PersonaEditor';
import { BulkPersonaImageDialog } from './BulkPersonaImageDialog';
import { AiGenerateButton, EditorGroup, Field, FieldGrid, ToggleRow } from './contentEditor/EditorPrimitives';
import { AdminListFilterBar } from './contentEditor';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { PersonaTranslationEditor } from './PersonaTranslationEditor';
import { PersonaDetailsDialog } from './PersonaDetailsDialog';
import { PersonaAvatarSettings, type PersonaAvatarMode, type PersonaLiveAvatar } from './PersonaAvatarSettings';
import { toMediaUrl } from '@/lib/mediaUrl';
import { useAuth } from '@/hooks/useAuth';
import { personaLiveAvatarSchema } from '@shared/avatar/personaAvatar';
import {
  BUILTIN_PERSONA_IMAGE_TEMPLATES,
  ENGLISH_DIVERSITY_PRESETS,
  countVariantExpressions,
  extractGenderExpressionsEn,
  getDeterministicDiversityPreset,
  type PersonaImageVariant,
} from '@shared/personaImageTemplates';
import type { PersonaSeedDraft } from '@shared/avatar/personaSeedLive';

/**
 * Video avatar clip library: behaviour (decided by the audio stream) × emotion
 * (decided by the LLM). Six slots per gender cover every combination.
 */
const VIDEO_CLIP_BEHAVIORS = ['listening', 'speaking'] as const;
const VIDEO_CLIP_EMOTIONS = ['positive', 'neutral', 'negative'] as const;
type VideoClipBehavior = typeof VIDEO_CLIP_BEHAVIORS[number];
type VideoClipEmotion = typeof VIDEO_CLIP_EMOTIONS[number];

const VIDEO_CLIP_SLOTS: ReadonlyArray<{
  behavior: VideoClipBehavior;
  emotion: VideoClipEmotion;
  slot: string;
}> = VIDEO_CLIP_BEHAVIORS.flatMap(behavior =>
  VIDEO_CLIP_EMOTIONS.map(emotion => ({ behavior, emotion, slot: `${behavior}_${emotion}` })),
);

const VIDEO_CLIP_SLOT_KEYS: readonly string[] = VIDEO_CLIP_SLOTS.map(s => s.slot);


/** Keep only the six known slots, dropping anything left over from older records. */
function pickClipSlots(value: unknown): Partial<Record<string, string>> {
  if (!value || typeof value !== 'object') return {};
  const source = value as Record<string, unknown>;
  const result: Partial<Record<string, string>> = {};
  for (const slot of VIDEO_CLIP_SLOT_KEYS) {
    const url = source[slot];
    if (typeof url === 'string' && url) result[slot] = url;
  }
  return result;
}

/**
 * Returns a user-friendly error description for avatar clip generation failures.
 * Content-policy blocks get a distinct, actionable message; other errors pass through as-is.
 */
function getAvatarClipErrorMessage(raw: string | undefined, t: (key: string) => string): string {
  if (!raw) return t('admin.contentManagement.persona.videoClips.generationFailed');
  const lower = raw.toLowerCase();
  if (
    lower.includes('콘텐츠 정책') ||
    lower.includes('content polic') ||
    lower.includes('content filter') ||
    lower.includes('필터링되었을 수 있습니다')
  ) {
    return t('admin.contentManagement.persona.videoClips.policyBlocked');
  }
  return t('admin.contentManagement.persona.videoClips.requestFailed');
}

/**
 * Derives a video model badge label (Lite/Fast/Full) from a persona's stored
 * clipModels or modelVideoOverride. Returns null when no model data is present.
 */
function getVideoModelBadge(persona: any): { label: string; colorClass: string } | null {
  // Check explicit per-persona override first
  const override: string | undefined = persona.modelVideoOverride;
  if (override) {
    if (override.includes('lite')) return { label: 'Lite', colorClass: 'bg-violet-100 text-violet-800' };
    if (override.includes('fast')) return { label: 'Fast', colorClass: 'bg-sky-100 text-sky-800' };
    return { label: 'Full', colorClass: 'bg-emerald-100 text-emerald-800' };
  }

  // Collect all clip model strings from clipModels
  const clipModels = persona.videos?.clipModels;
  if (!clipModels) return null;

  const allModels: string[] = [
    ...Object.values(clipModels.male ?? {}).filter(Boolean),
    ...Object.values(clipModels.female ?? {}).filter(Boolean),
  ] as string[];

  if (allModels.length === 0) return null;

  const liteCount = allModels.filter(m => m.includes('lite')).length;
  const fastCount = allModels.filter(m => m.includes('fast')).length;
  const fullCount = allModels.length - liteCount - fastCount;

  if (liteCount >= fastCount && liteCount >= fullCount) {
    return { label: 'Lite', colorClass: 'bg-violet-100 text-violet-800' };
  }
  if (fastCount >= fullCount) {
    return { label: 'Fast', colorClass: 'bg-sky-100 text-sky-800' };
  }
  return { label: 'Full', colorClass: 'bg-emerald-100 text-emerald-800' };
}

// 한글 감정명을 번역 키로 매핑
const emotionKeyMap: Record<string, string> = {
  '중립': 'neutral',
  '기쁨': 'joy',
  '슬픔': 'sadness',
  '분노': 'anger',
  '놀람': 'surprise',
  '호기심': 'curiosity',
  '불안': 'anxiety',
  '단호': 'determination',
  '실망': 'disappointment',
  '당혹': 'embarrassment'
};
interface MBTIPersona {
  id: string;
  mbti: string;
  authoredByAgent?: { agentKeyId: string; agentKeyName: string; ownerUserId: string } | null;
  /** Display name; optional because older persona records were stored without one. */
  name?: string;
  gender: 'male' | 'female'; // 성별 필드 추가
  personality_traits: string[];
  communication_style: string;
  motivation: string;
  fears: string[];
  background: {
    personal_values: string[];
    hobbies: string[];
    social: {
      preference: string;
      behavior: string;
    };
  };
  communication_patterns: {
    opening_style: string;
    key_phrases: string[];
    response_to_arguments: Record<string, string>;
    win_conditions: string[];
  };
  voice: {
    tone: string;
    pace: string;
  };
  images: {
    base: string;  // 기본 프로필 이미지
    style: string;  // 이미지 스타일 설명
    male?: {
      expressions: {
        중립: string;
        기쁨: string;
        슬픔: string;
        분노: string;
        놀람: string;
        호기심: string;
        불안: string;
        단호: string;
        실망: string;
        당혹: string;
      };
    };
    female?: {
      expressions: {
        중립: string;
        기쁨: string;
        슬픔: string;
        분노: string;
        놀람: string;
        호기심: string;
        불안: string;
        단호: string;
        실망: string;
        당혹: string;
      };
    };
    expressions?: {
      중립: string;
      기쁨: string;
      슬픔: string;
      분노: string;
      놀람: string;
      호기심: string;
      불안: string;
      단호: string;
      실망: string;
      당혹: string;
    };
    variants?: Record<string, PersonaImageVariant>;
  };
  /**
   * Avatar video clips, keyed gender → `${behavior}_${emotion}` slot
   * (e.g. `clips.male.listening_neutral`).
   */
  videos?: {
    enabled?: boolean;
    avatarId?: string;
    model?: string;
    clips?: {
      male?: Record<string, string>;
      female?: Record<string, string>;
    };
  };
  avatarMode?: PersonaAvatarMode;
  liveAvatar?: PersonaLiveAvatar | null;
  liveAvatarSeed?: PersonaSeedDraft | null;
}

// 시나리오별 페르소나 정보
interface ScenarioPersonaInfo {
  scenarioId: string;
  scenarioTitle: string;
  name: string;
  department: string;
  position: string;
  experience: string;
  stance: string;
  goal: string;
  tradeoff: string;
}

interface MBTIPersonaFormData {
  id: string;
  mbti: string;
  gender: 'male' | 'female'; // 성별 필드 추가
  personality_traits: string[];
  communication_style: string;
  motivation: string;
  fears: string[];
  background: {
    personal_values: string[];
    hobbies: string[];
    social: {
      preference: string;
      behavior: string;
    };
  };
  communication_patterns: {
    opening_style: string;
    key_phrases: string[];
    response_to_arguments: Record<string, string>;
    win_conditions: string[];
  };
  voice: {
    tone: string;
    pace: string;
  };
  images: {
    base: string;  // 기본 프로필 이미지
    style: string;  // 이미지 스타일 설명
    male?: {
      expressions: {
        중립: string;
        기쁨: string;
        슬픔: string;
        분노: string;
        놀람: string;
        호기심: string;
        불안: string;
        단호: string;
        실망: string;
        당혹: string;
      };
    };
    female?: {
      expressions: {
        중립: string;
        기쁨: string;
        슬픔: string;
        분노: string;
        놀람: string;
        호기심: string;
        불안: string;
        단호: string;
        실망: string;
        당혹: string;
      };
    };
    expressions?: {
      중립: string;
      기쁨: string;
      슬픔: string;
      분노: string;
      놀람: string;
      호기심: string;
      불안: string;
      단호: string;
      실망: string;
      당혹: string;
    };
    variants?: Record<string, PersonaImageVariant>;
  };
  freeChatAvailable: boolean;
  freeChatDescription: string;
  storeListed?: boolean;
  storePriceUsd?: number | null;
  storePackId?: string | null;
  videos?: {
    enabled: boolean;
    avatarId: string;
    clips: {
      male?: Partial<Record<string, string>>;
      female?: Partial<Record<string, string>>;
    };
    clipModels?: {
      male?: Partial<Record<string, string>>;
      female?: Partial<Record<string, string>>;
    };
  };
  avatarMode?: PersonaAvatarMode;
  liveAvatar?: PersonaLiveAvatar | null;
  liveAvatarSeed?: PersonaSeedDraft | null;
}

type PersonaRawInputs = {
  personality_traits: string; fears: string; personal_values: string;
  hobbies: string; key_phrases: string; win_conditions: string;
};

const splitList = (value: string) => value.split(',').map(s => s.trim()).filter(s => s);

const emptyExpressions = () => ({ 중립: '', 기쁨: '', 슬픔: '', 분노: '', 놀람: '', 호기심: '', 불안: '', 단호: '', 실망: '', 당혹: '' });

function emptyPersonaForm(): MBTIPersonaFormData {
  return {
    id: '', mbti: '', gender: 'male',
    personality_traits: [], communication_style: '', motivation: '', fears: [],
    background: { personal_values: [], hobbies: [], social: { preference: '', behavior: '' } },
    communication_patterns: { opening_style: '', key_phrases: [], response_to_arguments: {}, win_conditions: [] },
    voice: { tone: '', pace: '' },
    freeChatAvailable: false, freeChatDescription: '',
    storeListed: false, storePriceUsd: null, storePackId: null,
    avatarMode: 'image', liveAvatar: null, liveAvatarSeed: null,
    images: { base: '', style: '', male: { expressions: emptyExpressions() }, female: { expressions: emptyExpressions() }, variants: {} },
    videos: { enabled: false, avatarId: '', clips: { male: {}, female: {} } },
  };
}

function rawFromForm(form: MBTIPersonaFormData): PersonaRawInputs {
  return {
    personality_traits: (form.personality_traits || []).join(', '),
    fears: (form.fears || []).join(', '),
    personal_values: (form.background?.personal_values || []).join(', '),
    hobbies: (form.background?.hobbies || []).join(', '),
    key_phrases: (form.communication_patterns?.key_phrases || []).join(', '),
    win_conditions: (form.communication_patterns?.win_conditions || []).join(', '),
  };
}

/** Fold the comma-separated text fields into the payload arrays (same parsing as onBlur). */
function applyRawInputs(form: MBTIPersonaFormData, raw: PersonaRawInputs): MBTIPersonaFormData {
  return {
    ...form,
    personality_traits: splitList(raw.personality_traits),
    fears: splitList(raw.fears),
    background: { ...form.background, personal_values: splitList(raw.personal_values), hobbies: splitList(raw.hobbies) },
    communication_patterns: { ...form.communication_patterns, key_phrases: splitList(raw.key_phrases), win_conditions: splitList(raw.win_conditions) },
  };
}

/** Dirty-tracking snapshot. Includes raw list text so un-blurred edits count as changes. */
function editorRevision(form: MBTIPersonaFormData, raw: PersonaRawInputs) {
  return JSON.stringify({ form, raw });
}

interface PersonaManagerProps {
  openCreateTrigger?: number;
}

export function PersonaManager({ openCreateTrigger = 0 }: PersonaManagerProps = {}) {
  const { t, i18n } = useTranslation();
  const korean = i18n.language.startsWith('ko');
  const { toast } = useToast();
  const { user } = useAuth();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  // Remounts the editor shell per open so the active section resets to the first page.
  const [editorSession, setEditorSession] = useState(0);
  const [editorBaseline, setEditorBaseline] = useState('');
  const openCreateRef = useRef<() => void>(() => {});
  const prevTriggerRef = useRef(0);

  useEffect(() => {
    if (openCreateTrigger > prevTriggerRef.current) {
      prevTriggerRef.current = openCreateTrigger;
      openCreateRef.current();
    }
  }, [openCreateTrigger]);

  const [editingPersona, setEditingPersona] = useState<MBTIPersona | null>(null);
  const [deletingPersona, setDeletingPersona] = useState<MBTIPersona | null>(null);
  const [translatingPersona, setTranslatingPersona] = useState<MBTIPersona | null>(null);
  const [viewingPersonaDetails, setViewingPersonaDetails] = useState<MBTIPersona | null>(null);
  const [isBulkImageOpen, setIsBulkImageOpen] = useState(false);
  
  // 이미지 생성 상태
  const [isGeneratingBase, setIsGeneratingBase] = useState(false);
  const [isGeneratingExpressions, setIsGeneratingExpressions] = useState(false);
  const [generationProgress, setGenerationProgress] = useState({ current: 0, total: 0 });
  const autoSavingRef = useRef(false);
  
  // 이미지 원본 보기 모달
  const [viewingImage, setViewingImage] = useState<{ url: string; emotion: string } | null>(null);
  
  // 기본 이미지 재생성 확인 다이얼로그
  const [showBaseImageConfirm, setShowBaseImageConfirm] = useState(false);
  
  // 개별 표정 이미지 생성 상태
  const [generatingSingleEmotion, setGeneratingSingleEmotion] = useState<string | null>(null);
  // 현재 편집 중인 언어·지역 이미지 템플릿 ('default' = 기본/한국어 레거시, 'ko' | 'en' | 'ja' | 'zh')
  const [activeImageTemplate, setActiveImageTemplate] = useState<'default' | 'ko' | 'en' | 'ja' | 'zh'>('default');
  
  // 비디오 아바타 생성 상태 (여러 클립을 동시에 추적)
  const [generatingVideoClip, setGeneratingVideoClip] = useState<Set<string>>(new Set());
  const [uploadingVideoClip, setUploadingVideoClip] = useState<Set<string>>(new Set());
  // Extra prompt text per clip slot, keyed "gender:state"
  const [clipExtraPrompts, setClipExtraPrompts] = useState<Record<string, string>>({});
  // Seed image toggle per clip slot — default true (use seed image when available)
  const [clipUseSeedImage, setClipUseSeedImage] = useState<Record<string, boolean>>({});
  
  // 비디오 섹션 성별 탭
  const [videoGender, setVideoGender] = useState<'male' | 'female'>('male');
  
  // 이미지 로드 실패 상태 추적
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [imageCacheBuster, setImageCacheBuster] = useState<number>(Date.now());
  
  // 쉼표로 구분된 입력 필드의 원시 텍스트 상태 (타이핑 중 쉼표 유지)
  const [rawInputs, setRawInputs] = useState<PersonaRawInputs>({
    personality_traits: '',
    fears: '',
    personal_values: '',
    hobbies: '',
    key_phrases: '',
    win_conditions: ''
  });
  
  const [formData, setFormData] = useState<MBTIPersonaFormData>({
    id: '',
    mbti: '',
    gender: 'male', // 성별 기본값 설정
    personality_traits: [],
    communication_style: '',
    motivation: '',
    fears: [],
    background: {
      personal_values: [],
      hobbies: [],
      social: {
        preference: '',
        behavior: ''
      }
    },
    communication_patterns: {
      opening_style: '',
      key_phrases: [],
      response_to_arguments: {},
      win_conditions: []
    },
    voice: {
      tone: '',
      pace: '',
    },
    freeChatAvailable: false,
    freeChatDescription: '',
    storeListed: false,
    storePriceUsd: null,
    storePackId: null,
    avatarMode: 'image',
    liveAvatar: null,
    liveAvatarSeed: null,
    images: {
      base: '',
      style: '',
      expressions: {
        중립: '',
        기쁨: '',
        슬픔: '',
        분노: '',
        놀람: '',
        호기심: '',
        불안: '',
        단호: '',
        실망: '',
        당혹: ''
      }
    }
  });

  // MBTI 페르소나 목록 조회
  const { data: personas = [], isLoading, error } = useQuery({
    queryKey: ['/api/admin/personas'],
    queryFn: () => fetch('/api/admin/personas').then(res => res.json())
  });

  // 페르소나 목록 검색·필터 상태
  const [personaSearch, setPersonaSearch] = useState('');
  const [mbtiFilter, setMbtiFilter] = useState('all');
  const [avatarModeFilter, setAvatarModeFilter] = useState('all');
  const [personaUsageFilter, setPersonaUsageFilter] = useState('all');
  // 카드에 표시할 언어·지역 이미지 세트 (학습자 화면의 언어별 이미지 전환 결과를 미리 확인)
  const [previewImageTemplate, setPreviewImageTemplate] = useState('default');

  const { data: videoAvatarAccess } = useQuery<{ operatorEnabled: boolean }>({
    queryKey: ['/api/settings/video-avatar-access'],
    staleTime: 1000 * 60,
  });
  const canManageVideoAvatar = user?.role === 'admin' || videoAvatarAccess?.operatorEnabled === true;

  // 활성 언어 목록 조회 (번역 상태 뱃지용)
  const { data: activeLanguages = [] } = useQuery<{ code: string; name: string; nativeName: string; isDefault: boolean }[]>({
    queryKey: ['/api/languages'],
  });

  // 시나리오 목록 조회 (페르소나 사용 현황 확인용)
  const { data: scenarios = [] } = useQuery({
    queryKey: ['/api/scenarios'],
    queryFn: () => {
      const token = localStorage.getItem("authToken");
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      return fetch('/api/scenarios', { credentials: 'include', headers }).then(res => res.json());
    }
  });

  // 특정 MBTI 페르소나가 사용된 시나리오들 찾기
  const getPersonaUsageInScenarios = (personaId: string): ScenarioPersonaInfo[] => {
    const usage: ScenarioPersonaInfo[] = [];
    
    scenarios.forEach((scenario: any) => {
      if (scenario.personas) {
        const personaInScenario = scenario.personas.find((p: any) => 
          (typeof p === 'string' ? p === personaId : p.id === personaId)
        );
        
        if (personaInScenario && typeof personaInScenario === 'object') {
          usage.push({
            scenarioId: scenario.id,
            scenarioTitle: scenario.title,
            name: personaInScenario.name,
            department: personaInScenario.department,
            position: personaInScenario.position,
            experience: personaInScenario.experience,
            stance: personaInScenario.stance,
            goal: personaInScenario.goal,
            tradeoff: personaInScenario.tradeoff
          });
        }
      }
    });
    
    return usage;
  };

  const mbtiOptions = useMemo(() => {
    const set = new Set<string>();
    (personas as MBTIPersona[]).forEach((p) => {
      if (p.mbti) set.add(p.mbti.toUpperCase());
    });
    return Array.from(set).sort();
  }, [personas]);

  const filteredPersonas = useMemo(() => {
    const list = personas as MBTIPersona[];
    const q = personaSearch.trim().toLowerCase();
    return list.filter((persona) => {
      if (mbtiFilter !== 'all' && (persona.mbti || '').toUpperCase() !== mbtiFilter) {
        return false;
      }
      if (avatarModeFilter !== 'all') {
        const effectiveMode =
          persona.avatarMode ||
          (persona.liveAvatar ? 'live' : (persona as any).videos?.enabled ? 'video' : 'image');
        if (effectiveMode !== avatarModeFilter) return false;
      }
      if (personaUsageFilter !== 'all') {
        const used = getPersonaUsageInScenarios(persona.id).length > 0;
        if (personaUsageFilter === 'used' && !used) return false;
        if (personaUsageFilter === 'unused' && used) return false;
        if (personaUsageFilter === 'freeChat' && !(persona as any).freeChatAvailable) return false;
        if (personaUsageFilter === 'store' && !(persona as any).storeListed) return false;
        if (personaUsageFilter === 'agent' && !persona.authoredByAgent) return false;
      }
      if (q) {
        const haystack = [
          persona.id,
          persona.name,
          persona.mbti,
          persona.communication_style,
          persona.motivation,
          ...(persona.personality_traits ?? []),
          ...(persona.fears ?? []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [personas, scenarios, personaSearch, mbtiFilter, avatarModeFilter, personaUsageFilter]);

  const createMutation = useMutation({
    mutationFn: async (personaData: MBTIPersonaFormData) => {
      const response = await apiRequest("POST", "/api/admin/personas", personaData);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/personas'] });
      setIsCreateOpen(false);
      resetForm();
      toast({
        title: t('admin.personaManager.toast.createSuccess'),
        description: t('admin.personaManager.toast.createSuccessDesc')
      });
    },
    onError: () => {
      toast({
        title: t('admin.personaManager.toast.createError'),
        description: t('admin.personaManager.toast.createErrorDesc'),
        variant: "destructive"
      });
    }
  });

  const updateMutation = useMutation({
    mutationFn: async (personaData: MBTIPersonaFormData) => {
      const response = await apiRequest("PUT", `/api/admin/personas/${personaData.id}`, personaData);
      return response.json();
    },
    onSuccess: (_data, savedForm) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/personas'] });
      if (autoSavingRef.current) {
        // Background auto-save persisted the whole form: treat it as the new clean state.
        setEditorBaseline(editorRevision(savedForm, rawFromForm(savedForm)));
      }
      
      // 이미지 자동 저장인 경우 다이얼로그 유지, 수동 저장인 경우만 닫기
      if (!autoSavingRef.current) {
        setEditingPersona(null);
        resetForm();
        toast({
          title: t('admin.personaManager.toast.updateSuccess'),
          description: t('admin.personaManager.toast.updateSuccessDesc')
        });
      } else {
        autoSavingRef.current = false;
      }
    },
    onError: () => {
      toast({
        title: t('admin.personaManager.toast.updateError'),
        description: t('admin.personaManager.toast.updateErrorDesc'),
        variant: "destructive"
      });
      autoSavingRef.current = false;
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (personaId: string) => {
      const response = await apiRequest("DELETE", `/api/admin/personas/${personaId}`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/personas'] });
      setDeletingPersona(null);
      toast({
        title: t('admin.personaManager.toast.deleteSuccess'),
        description: t('admin.personaManager.toast.deleteSuccessDesc')
      });
    },
    onError: () => {
      toast({
        title: t('admin.personaManager.toast.deleteError'),
        description: t('admin.personaManager.toast.deleteErrorDesc'),
        variant: "destructive"
      });
    }
  });

  // 현재 선택된 언어·지역 이미지 템플릿의 버킷 조회/갱신 헬퍼
  const getActiveImageBucket = (
    images: MBTIPersonaFormData['images'] | undefined,
    templateKey: 'default' | 'ko' | 'en' | 'ja' | 'zh' = activeImageTemplate,
  ): PersonaImageVariant => {
    if (!images) return {};
    if (templateKey === 'default') return images;
    return images.variants?.[templateKey] ?? {};
  };

  const updateActiveImageBucket = (
    prev: MBTIPersonaFormData,
    updater: (bucket: PersonaImageVariant) => PersonaImageVariant,
    templateKey: 'default' | 'ko' | 'en' | 'ja' | 'zh' = activeImageTemplate,
  ): MBTIPersonaFormData => {
    if (templateKey === 'default') {
      const nextBucket = updater(prev.images);
      return {
        ...prev,
        images: {
          ...prev.images,
          base: nextBucket.base ?? prev.images.base,
          style: nextBucket.style ?? prev.images.style,
          male: (nextBucket.male ?? prev.images.male) as any,
          female: (nextBucket.female ?? prev.images.female) as any,
        },
      };
    }
    const existingVariants = prev.images.variants ?? {};
    const currentVariant = existingVariants[templateKey] ?? {};
    const nextVariant = updater(currentVariant);
    return {
      ...prev,
      images: {
        ...prev.images,
        variants: {
          ...existingVariants,
          [templateKey]: nextVariant,
        },
      },
    };
  };

  // 기본 이미지 생성 함수 (실제 생성)
  const generateBaseImage = async () => {
    setIsGeneratingBase(true);
    try {
      const activeBucket = getActiveImageBucket(formData.images);
      const response = await apiRequest("POST", "/api/image/generate-persona-base", {
        personaId: formData.id,
        mbti: formData.mbti,
        gender: formData.gender,
        personalityTraits: formData.personality_traits,
        imageStyle: activeBucket.style || formData.images.style,
        templateKey: activeImageTemplate === 'default' ? undefined : activeImageTemplate,
        appearanceHint: activeBucket.appearanceHint || undefined,
      });

      const result = await response.json();
      
      if (result.success) {
        const storagePath = result.storagePath || result.imageUrl;
        const currentGender = formData.gender;
        
        const updatedFormData = updateActiveImageBucket(formData, (bucket) => {
          const maleExpressions = { ...(bucket.male?.expressions || {}) };
          const femaleExpressions = { ...(bucket.female?.expressions || {}) };
          if (currentGender === 'male') {
            maleExpressions['중립'] = storagePath;
          } else {
            femaleExpressions['중립'] = storagePath;
          }
          return {
            ...bucket,
            base: storagePath,
            male: { expressions: maleExpressions },
            female: { expressions: femaleExpressions },
          };
        });
        setFormData(updatedFormData);
        
        setFailedImages(prev => {
          const newSet = new Set(prev);
          newSet.delete(`${activeImageTemplate}:중립`);
          newSet.delete('중립');
          return newSet;
        });
        setImageCacheBuster(Date.now());

        toast({
          title: t('admin.personaManager.toast.saving'),
          description: t('admin.personaManager.toast.baseImageCreated')
        });

        autoSavingRef.current = true;
        updateMutation.mutate(updatedFormData);
      }
    } catch (error: any) {
      toast({
        title: t('admin.personaManager.toast.createError'),
        description: t('admin.personaManager.toast.baseImageError'),
        variant: "destructive"
      });
    } finally {
      setIsGeneratingBase(false);
    }
  };

  // 기본 이미지 생성 핸들러 (확인 로직 포함)
  const handleGenerateBaseImage = () => {
    if (!formData.id || !formData.mbti || !formData.gender) {
      toast({
        title: t('admin.personaManager.toast.createError'),
        description: t('admin.personaManager.toast.requireIdMbtiGender'),
        variant: "destructive"
      });
      return;
    }

    // 현재 성별·템플릿의 기본 이미지(중립)가 있는지 확인
    const currentGender = formData.gender;
    const activeBucket = getActiveImageBucket(formData.images);
    const genderImages = currentGender === 'male' 
      ? activeBucket.male?.expressions?.['중립']
      : activeBucket.female?.expressions?.['중립'];
    
    if (genderImages) {
      setShowBaseImageConfirm(true);
    } else {
      // 기존 이미지가 없으면 바로 생성
      generateBaseImage();
    }
  };

  // 전체 표정 이미지 생성 핸들러
  const handleGenerateExpressions = async () => {
    if (!formData.id || !formData.mbti || !formData.gender) {
      toast({
        title: t('admin.personaManager.toast.createError'),
        description: t('admin.personaManager.toast.requireIdMbtiGender'),
        variant: "destructive"
      });
      return;
    }

    setIsGeneratingExpressions(true);
    setGenerationProgress({ current: 0, total: 9 });
    
    try {
      const activeBucket = getActiveImageBucket(formData.images);
      const response = await apiRequest("POST", "/api/image/generate-persona-expressions", {
        personaId: formData.id,
        mbti: formData.mbti,
        gender: formData.gender,
        personalityTraits: formData.personality_traits,
        imageStyle: activeBucket.style || formData.images.style,
        templateKey: activeImageTemplate === 'default' ? undefined : activeImageTemplate,
      });

      const result = await response.json();
      
      if (result.success) {
        const currentGender = formData.gender;
        const newExpressions: Record<string, string> = {};
        
        result.images.forEach((img: any) => {
          if (img.success && img.emotionKorean) {
            newExpressions[img.emotionKorean] = img.storagePath || img.imageUrl;
          }
        });

        const updatedFormData = updateActiveImageBucket(formData, (bucket) => {
          const maleExpressions = { ...(bucket.male?.expressions || {}) };
          const femaleExpressions = { ...(bucket.female?.expressions || {}) };
          if (currentGender === 'male') {
            Object.assign(maleExpressions, newExpressions);
          } else {
            Object.assign(femaleExpressions, newExpressions);
          }
          return {
            ...bucket,
            male: { expressions: maleExpressions },
            female: { expressions: femaleExpressions },
          };
        });
        setFormData(updatedFormData);
        
        // 모든 표정 이미지 생성 성공 시 실패 상태 초기화
        setFailedImages(new Set());
        setImageCacheBuster(Date.now());

        toast({
          title: t('admin.personaManager.toast.saving'),
          description: t('admin.personaManager.toast.expressionCreated', { count: result.totalGenerated })
        });

        autoSavingRef.current = true;
        updateMutation.mutate(updatedFormData);
      }
    } catch (error: any) {
      toast({
        title: t('admin.personaManager.toast.createError'),
        description: t('admin.personaManager.toast.expressionError'),
        variant: "destructive"
      });
    } finally {
      setIsGeneratingExpressions(false);
      setGenerationProgress({ current: 0, total: 0 });
    }
  };

  // 개별 표정 이미지 재생성 핸들러
  const handleGenerateSingleExpression = async (emotion: string) => {
    if (!formData.id || !formData.mbti || !formData.gender) {
      toast({
        title: t('admin.personaManager.toast.createError'),
        description: t('admin.personaManager.toast.requireIdMbtiGenderShort'),
        variant: "destructive"
      });
      return;
    }

    setGeneratingSingleEmotion(emotion);
    
    try {
      const activeBucket = getActiveImageBucket(formData.images);
      const response = await apiRequest("POST", "/api/image/generate-persona-single-expression", {
        personaId: formData.id,
        mbti: formData.mbti,
        gender: formData.gender,
        personalityTraits: formData.personality_traits,
        imageStyle: activeBucket.style || formData.images.style,
        emotion,
        templateKey: activeImageTemplate === 'default' ? undefined : activeImageTemplate,
        appearanceHint: activeBucket.appearanceHint || undefined,
      });

      const result = await response.json();
      
      if (result.success) {
        const storagePath = result.storagePath || result.imageUrl;
        const currentGender = formData.gender;
        
        const updatedFormData = updateActiveImageBucket(formData, (bucket) => {
          const maleExpressions = { ...(bucket.male?.expressions || {}) };
          const femaleExpressions = { ...(bucket.female?.expressions || {}) };
          if (currentGender === 'male') {
            maleExpressions[emotion] = storagePath;
          } else {
            femaleExpressions[emotion] = storagePath;
          }
          return {
            ...bucket,
            ...(emotion === '중립' ? { base: storagePath } : {}),
            male: { expressions: maleExpressions },
            female: { expressions: femaleExpressions },
          };
        });
        setFormData(updatedFormData);
        
        setFailedImages(prev => {
          const newSet = new Set(prev);
          newSet.delete(`${activeImageTemplate}:${emotion}`);
          newSet.delete(emotion);
          return newSet;
        });
        setImageCacheBuster(Date.now());

        toast({
          title: t('admin.personaManager.toast.saving'),
          description: t('admin.personaManager.toast.singleExpressionCreated', { emotion })
        });

        autoSavingRef.current = true;
        updateMutation.mutate(updatedFormData);
      }
    } catch (error: any) {
      toast({
        title: t('admin.personaManager.toast.createError'),
        description: t('admin.personaManager.toast.singleExpressionError', { emotion }),
        variant: "destructive"
      });
    } finally {
      setGeneratingSingleEmotion(null);
    }
  };

  // localStorage 키 헬퍼 (gender + 슬롯 포함)
  const videoJobKey = (personaId: string, gender: string, slot: string) => `videoJob:${personaId}:${gender}:${slot}`;

  // 비디오 클립 폴링 (재개 가능)
  const pollVideoJob = (personaId: string, gender: string, slot: string, jobId: string, deadline: number) => {
    const POLL_INTERVAL_MS = 5_000;

    const poll = async (): Promise<void> => {
      if (Date.now() > deadline) {
        localStorage.removeItem(videoJobKey(personaId, gender, slot));
        setGeneratingVideoClip(prev => { const s = new Set(prev); s.delete(`${gender}:${slot}`); return s; });
          toast({ title: t('admin.contentManagement.persona.videoClips.jobTimedOut'), description: t('admin.contentManagement.common.requestFailed'), variant: 'destructive' });
        return;
      }

      try {
        const statusRes = await apiRequest('GET', `/api/admin/personas/${personaId}/video/generate-clip/status?jobId=${encodeURIComponent(jobId)}`);
        const data = await statusRes.json();

        if (data.status === 'done' && data.result?.videoUrl) {
          localStorage.removeItem(videoJobKey(personaId, gender, slot));
          const doneGender: 'male' | 'female' = data.result.gender === 'female' ? 'female' : 'male';
          const doneSlot: string = data.result.slot || slot;
          // Persist the stable storage key (not the expiring signed URL) so saved clips don't break
          const persistUrl: string = data.result.storageKey || data.result.videoUrl;
          const doneModel: string | undefined = data.result.model;
          setFormData(prev => {
            const prevClips = prev.videos?.clips ?? {};
            const genderClips = prevClips[doneGender] ?? {};
            const prevClipModels = prev.videos?.clipModels ?? {};
            const genderModels = prevClipModels[doneGender] ?? {};
            return {
              ...prev,
              videos: {
                // Always enable video when a clip is confirmed saved (server also sets enabled:true).
                enabled: true,
                avatarId: prev.videos?.avatarId ?? prev.id,
                clips: {
                  ...prevClips,
                  [doneGender]: { ...genderClips, [doneSlot]: persistUrl },
                },
                clipModels: {
                  ...prevClipModels,
                  [doneGender]: doneModel
                    ? { ...genderModels, [doneSlot]: doneModel }
                    : genderModels,
                },
              },
            };
          });
          setGeneratingVideoClip(prev => { const s = new Set(prev); s.delete(`${gender}:${slot}`); return s; });
          toast({ title: t('admin.contentManagement.persona.videoClips.generated'), description: t('admin.contentManagement.persona.videoClips.generatedDescription', { gender: doneGender, slot: doneSlot }) });
        } else if (data.status === 'error') {
          localStorage.removeItem(videoJobKey(personaId, gender, slot));
          setGeneratingVideoClip(prev => { const s = new Set(prev); s.delete(`${gender}:${slot}`); return s; });
          toast({ title: t('admin.contentManagement.persona.videoClips.generationFailed'), description: getAvatarClipErrorMessage(data.error, t), variant: 'destructive' });
        } else if (data.status === undefined && !data.jobId) {
          // Job expired from server store (> 30 min) — clear gracefully
          localStorage.removeItem(videoJobKey(personaId, gender, slot));
          setGeneratingVideoClip(prev => { const s = new Set(prev); s.delete(`${gender}:${slot}`); return s; });
        } else {
          // pending or running — keep polling
          setTimeout(poll, POLL_INTERVAL_MS);
        }
      } catch (pollErr: any) {
        // 404 means server restarted and the in-flight job is gone.
        // The status endpoint now falls back to DB, so 404 only happens if
        // the job truly expired. Treat as a terminal error rather than retrying.
        const is404 = (pollErr as any)?.status === 404
          || String((pollErr as any)?.message ?? '').includes('404')
          || String((pollErr as any)?.message ?? '').includes('not found');
        if (is404) {
          localStorage.removeItem(videoJobKey(personaId, gender, slot));
          setGeneratingVideoClip(prev => { const s = new Set(prev); s.delete(`${gender}:${slot}`); return s; });
          toast({ title: t('admin.contentManagement.persona.videoClips.jobExpired'), description: t('admin.contentManagement.common.requestFailed'), variant: 'destructive' });
          return;
        }
        // Network glitch — keep polling unless we've timed out
        setTimeout(poll, POLL_INTERVAL_MS);
      }
    };

    setTimeout(poll, POLL_INTERVAL_MS);
  };

  // 비디오 클립 개별 생성 핸들러 (백그라운드 폴링 방식)
  const handleGenerateVideoClip = async (
    behavior: VideoClipBehavior,
    emotion: VideoClipEmotion,
    gender: 'male' | 'female',
    extraPrompt?: string,
    useSeedImage?: boolean,
  ) => {
    if (!formData.id || !editingPersona) {
      toast({ title: t('admin.contentManagement.persona.videoClips.generationFailed'), description: t('admin.contentManagement.persona.videoClips.savePersonaFirst'), variant: 'destructive' });
      return;
    }
    const personaId = formData.id;
    const slot = `${behavior}_${emotion}`;
    const clipKey = `${gender}:${slot}`;
    setGeneratingVideoClip(prev => new Set(Array.from(prev).concat(clipKey)));

    // 해당 성별의 중립 표정 이미지 URL 가져오기 (토글이 꺼져 있으면 전달하지 않음)
    const neutralImageUrl = (useSeedImage !== false)
      ? (gender === 'male'
          ? formData.images?.male?.expressions?.['중립'] || ''
          : formData.images?.female?.expressions?.['중립'] || '')
      : '';

    try {
      // Step 1: kick off background job, get jobId immediately
      const startResponse = await apiRequest('POST', `/api/admin/personas/${personaId}/video/generate-clip`, {
        behavior,
        emotion,
        styleHint: formData.images?.style || undefined,
        gender,
        neutralImageUrl: neutralImageUrl || undefined,
        extraPrompt: extraPrompt?.trim() || undefined,
      });
      const { jobId } = await startResponse.json();
      if (!jobId) throw new Error(t('admin.contentManagement.persona.videoClips.requestFailed'));

      // Step 2: persist job reference so it survives page navigations
      const POLL_TIMEOUT_MS = 6 * 60 * 1_000;
      const deadline = Date.now() + POLL_TIMEOUT_MS;
      localStorage.setItem(videoJobKey(personaId, gender, slot), JSON.stringify({ jobId, deadline }));

      toast({ title: t('admin.contentManagement.persona.videoClips.generationStarted'), description: t('admin.contentManagement.persona.videoClips.generationStartedDescription', { gender, slot }) });

      // Step 3: start polling
      pollVideoJob(personaId, gender, slot, jobId, deadline);
    } catch (error: any) {
      localStorage.removeItem(videoJobKey(personaId, gender, slot));
      setGeneratingVideoClip(prev => { const s = new Set(prev); s.delete(clipKey); return s; });
      toast({ title: t('admin.contentManagement.persona.videoClips.generationFailed'), description: getAvatarClipErrorMessage(error.message, t), variant: 'destructive' });
    }
  };

  // 비디오 클립 다운로드 핸들러
  const handleDownloadVideoClip = async (url: string, filename: string) => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(t('admin.contentManagement.persona.videoClips.downloadFailed'));
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
    } catch {
      toast({ title: t('admin.contentManagement.persona.videoClips.downloadFailed'), description: t('admin.contentManagement.common.requestFailed'), variant: 'destructive' });
    }
  };

  // 비디오 클립 업로드 핸들러
  const handleUploadVideoClip = async (
    behavior: VideoClipBehavior,
    emotion: VideoClipEmotion,
    gender: 'male' | 'female',
    file: File,
  ) => {
    if (!formData.id || !editingPersona) {
      toast({ title: t('admin.contentManagement.persona.videoClips.uploadFailed'), description: t('admin.contentManagement.persona.videoClips.savePersonaFirst'), variant: 'destructive' });
      return;
    }
    const personaId = formData.id;
    const slot = `${behavior}_${emotion}`;
    const clipKey = `${gender}:${slot}`;
    setUploadingVideoClip(prev => new Set(Array.from(prev).concat(clipKey)));
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('behavior', behavior);
      fd.append('emotion', emotion);
      fd.append('gender', gender);
      const response = await fetch(`/api/admin/personas/${personaId}/video/upload-clip`, {
        method: 'POST',
        credentials: 'include',
        body: fd,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error('UPLOAD_FAILED');
      }
      const { storageKey } = await response.json();
      // Update form state with the new storage key (stable path, not signed URL)
      setFormData(prev => {
        const prevClips = prev.videos?.clips ?? { male: {}, female: {} };
        const genderClips = prevClips[gender] ?? {};
        return {
          ...prev,
          videos: {
            // Always enable video avatar when a clip is uploaded (server also sets enabled:true).
            enabled: true,
            avatarId: prev.videos?.avatarId ?? prev.id,
            clips: { ...prevClips, [gender]: { ...genderClips, [slot]: storageKey } },
            clipModels: prev.videos?.clipModels,
          },
        };
      });
      toast({ title: t('admin.contentManagement.persona.videoClips.uploaded'), description: t('admin.contentManagement.persona.videoClips.uploadedDescription', { gender, slot }) });
    } catch (error: any) {
      toast({ title: t('admin.contentManagement.persona.videoClips.uploadFailed'), description: t('admin.contentManagement.common.requestFailed'), variant: 'destructive' });
    } finally {
      setUploadingVideoClip(prev => { const s = new Set(prev); s.delete(clipKey); return s; });
    }
  };

  const resetForm = () => {
    setFormData(emptyPersonaForm());
    setRawInputs(rawFromForm(emptyPersonaForm()));
    setFailedImages(new Set());
  };

  const openCreate = () => {
    const empty = emptyPersonaForm();
    setFormData(empty);
    setRawInputs(rawFromForm(empty));
    setFailedImages(new Set());
    setEditorBaseline(editorRevision(empty, rawFromForm(empty)));
    setEditorSession(n => n + 1);
    setEditingPersona(null);
    setIsCreateOpen(true);
  };

  openCreateRef.current = openCreate;

  const closeEditor = () => {
    setIsCreateOpen(false);
    setEditingPersona(null);
    resetForm();
  };

  const handleEdit = (persona: MBTIPersona) => {
    setFailedImages(new Set());
    const next: MBTIPersonaFormData = {
      id: persona.id,
      mbti: persona.mbti,
      gender: persona.gender || 'male',
      personality_traits: persona.personality_traits || [],
      communication_style: persona.communication_style || '',
      motivation: persona.motivation || '',
      fears: persona.fears || [],
      background: {
        personal_values: persona.background?.personal_values || [],
        hobbies: persona.background?.hobbies || [],
        social: {
          preference: persona.background?.social?.preference || '',
          behavior: persona.background?.social?.behavior || ''
        }
      },
      communication_patterns: {
        opening_style: persona.communication_patterns?.opening_style || '',
        key_phrases: persona.communication_patterns?.key_phrases || [],
        response_to_arguments: persona.communication_patterns?.response_to_arguments || {},
        win_conditions: persona.communication_patterns?.win_conditions || []
      },
      voice: {
        tone: persona.voice?.tone || '',
        pace: persona.voice?.pace || '',
      },
      images: {
        base: persona.gender === 'male'
          ? (persona.images?.male?.expressions?.중립 || persona.images?.base || '')
          : (persona.images?.female?.expressions?.중립 || persona.images?.base || ''),
        style: persona.images?.style || '',
        male: {
          expressions: {
            중립: persona.images?.male?.expressions?.중립 || '',
            기쁨: persona.images?.male?.expressions?.기쁨 || '',
            슬픔: persona.images?.male?.expressions?.슬픔 || '',
            분노: persona.images?.male?.expressions?.분노 || '',
            놀람: persona.images?.male?.expressions?.놀람 || '',
            호기심: persona.images?.male?.expressions?.호기심 || '',
            불안: persona.images?.male?.expressions?.불안 || '',
            단호: persona.images?.male?.expressions?.단호 || '',
            실망: persona.images?.male?.expressions?.실망 || '',
            당혹: persona.images?.male?.expressions?.당혹 || ''
          }
        },
        female: {
          expressions: {
            중립: persona.images?.female?.expressions?.중립 || '',
            기쁨: persona.images?.female?.expressions?.기쁨 || '',
            슬픔: persona.images?.female?.expressions?.슬픔 || '',
            분노: persona.images?.female?.expressions?.분노 || '',
            놀람: persona.images?.female?.expressions?.놀람 || '',
            호기심: persona.images?.female?.expressions?.호기심 || '',
            불안: persona.images?.female?.expressions?.불안 || '',
            단호: persona.images?.female?.expressions?.단호 || '',
            실망: persona.images?.female?.expressions?.실망 || '',
            당혹: persona.images?.female?.expressions?.당혹 || ''
          }
        },
        variants: persona.images?.variants ? structuredClone(persona.images.variants) : {},
      },
      freeChatAvailable: (persona as any).freeChatAvailable ?? false,
      freeChatDescription: (persona as any).freeChatDescription ?? '',
      storeListed: (persona as any).storeListed ?? false,
      storePriceUsd: (persona as any).storePriceUsd ?? null,
      storePackId: (persona as any).storePackId ?? null,
      // Preserve legacy absence; the selector derives a display-only image/video mode.
      avatarMode: persona.avatarMode ?? undefined,
      liveAvatar: persona.liveAvatar ?? null,
      liveAvatarSeed: persona.liveAvatarSeed ?? null,
      videos: (() => {
        const pv = (persona as any).videos;
        if (!pv) return { enabled: false, avatarId: persona.id, clips: { male: {}, female: {} }, clipModels: { male: {}, female: {} } };
        const rawClips = pv.clips ?? {};
        const rawClipModels = pv.clipModels ?? {};
        return {
          enabled: pv.enabled ?? false,
          avatarId: pv.avatarId ?? persona.id,
          clips: { male: pickClipSlots(rawClips.male), female: pickClipSlots(rawClips.female) },
          clipModels: { male: rawClipModels.male ?? {}, female: rawClipModels.female ?? {} },
        };
      })(),
        };
    setFormData(next);
    const nextRaw = rawFromForm(next);
    setRawInputs(nextRaw);
    setEditorBaseline(editorRevision(next, nextRaw));
    setEditorSession(n => n + 1);
    setIsCreateOpen(false);
    setEditingPersona(persona);
    setVideoGender(persona.gender === 'female' ? 'female' : 'male');

    // 페이지 이동 후 다시 열었을 때 진행 중인 비디오 클립 작업 복구
    const GENDERS: Array<'male' | 'female'> = ['male', 'female'];
    const resumingKeys: string[] = [];
    GENDERS.forEach(g => {
      VIDEO_CLIP_SLOT_KEYS.forEach(slot => {
        const stored = localStorage.getItem(`videoJob:${persona.id}:${g}:${slot}`);
        if (!stored) return;
        try {
          const { jobId, deadline } = JSON.parse(stored);
          if (Date.now() > deadline) {
            localStorage.removeItem(`videoJob:${persona.id}:${g}:${slot}`);
            return;
          }
          resumingKeys.push(`${g}:${slot}`);
          pollVideoJob(persona.id, g, slot, jobId, deadline);
        } catch {
          localStorage.removeItem(`videoJob:${persona.id}:${g}:${slot}`);
        }
      });
    });
    if (resumingKeys.length > 0) {
      setGeneratingVideoClip(prev => new Set(Array.from(prev).concat(resumingKeys)));
      toast({ title: t('admin.contentManagement.persona.videoClips.resumeTitle'), description: t('admin.contentManagement.persona.videoClips.resumeDescription', { jobs: resumingKeys.join(', ') }) });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Comma-separated fields commit on blur; fold any un-blurred text in at final submit
    // (e.g. when the save shortcut is used while a list field still has focus).
    const payload = applyRawInputs(formData, rawInputs);
    setFormData(payload);
    if (editingPersona) {
      updateMutation.mutate(payload);
    } else {
      createMutation.mutate(payload);
    }
  };

  useCreateRequest("persona", openCreate, !isLoading && !error);

  if (isLoading) {
    return <div className="text-center py-8">{t('admin.personaManager.loading')}</div>;
  }

  if (error) {
    return <div className="text-center py-8 text-red-600">{t('admin.personaManager.loadError')}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{t('admin.personaManager.title')}</h2>
          <p className="text-slate-600 mt-1">{t('admin.personaManager.description')}</p>
        </div>
        
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setIsBulkImageOpen(true)}
            data-testid="button-bulk-persona-images"
          >
            <Images className="h-4 w-4 mr-1.5" />
            {t('admin.contentManagement.persona.videoClips.bulkTemplates')}
          </Button>
          <Dialog open={isCreateOpen || !!editingPersona} onOpenChange={(open) => {
            if (!open) closeEditor();
          }}>
            <Button
              type="button"
              onClick={openCreate}
              className="bg-corporate-600 hover:bg-corporate-700"
              data-testid="button-create-persona"
            >
              {t('admin.personaManager.createPersona')}
            </Button>
          {(isCreateOpen || !!editingPersona) && (
            <PersonaEditor
              key={editorSession}
              title={formData.id ? `${formData.id}${formData.mbti ? ` · ${formData.mbti}` : ''}` : ''}
              revision={editorRevision(formData, rawInputs)}
              baseline={editorBaseline}
              pending={createMutation.isPending || updateMutation.isPending}
              isNew={!editingPersona}
              onClose={closeEditor}
              onSubmit={handleSubmit}
            >
              <PersonaEditorRegion section="basic">
                <EditorGroup title={t('admin.contentManagement.persona.identificationTitle')} description={t('admin.contentManagement.persona.basicDescription')}>
                  <FieldGrid>
                    <Field label={t('admin.personaManager.form.personaId')} htmlFor="id" required hint={editingPersona ? t('admin.contentManagement.persona.savedIdHint') : undefined}>
                      <Input
                        id="id"
                        value={formData.id}
                        onChange={(e) => {
                          const value = e.target.value.replace(/[^a-z]/g, '');
                          setFormData(prev => ({ ...prev, id: value }));
                        }}
                        placeholder={t('admin.personaManager.form.personaIdPlaceholder')}
                        required
                        data-testid="input-persona-id"
                      />
                    </Field>
                    <Field label={t('admin.personaManager.form.personaType')} htmlFor="mbti" required>
                      <Input
                        id="mbti"
                        value={formData.mbti}
                        onChange={(e) => {
                          const value = e.target.value.replace(/[^A-Z]/g, '');
                          setFormData(prev => ({ ...prev, mbti: value }));
                        }}
                        placeholder={t('admin.personaManager.form.personaTypePlaceholder')}
                        required
                        data-testid="input-mbti"
                      />
                    </Field>
                  </FieldGrid>
                </EditorGroup>
              </PersonaEditorRegion>

              <PersonaEditorRegion section="personality">
                <EditorGroup title={t('admin.personaManager.section.personalityTraits')} description={t('admin.contentManagement.persona.commaDescription')}>
                  <Field label={t('admin.personaManager.form.personalityTraits')} htmlFor="personality_traits" hint={t('admin.contentManagement.persona.commaHint')}>
                    <AutoResizeTextarea
                      id="personality_traits"
                      value={rawInputs.personality_traits}
                      onChange={(e) => setRawInputs(prev => ({ ...prev, personality_traits: e.target.value }))}
                      onBlur={(e) => setFormData(prev => ({
                        ...prev,
                        personality_traits: splitList(e.target.value)
                      }))}
                      placeholder={t('admin.personaManager.form.personalityTraitsPlaceholder')}
                      className="min-h-[80px]"
                      data-testid="textarea-personality-traits"
                    />
                  </Field>
                  <Field label={t('admin.personaManager.form.communicationStyle')} htmlFor="communication_style">
                    <AutoResizeTextarea
                      id="communication_style"
                      value={formData.communication_style}
                      onChange={(e) => setFormData(prev => ({ ...prev, communication_style: e.target.value }))}
                      placeholder={t('admin.personaManager.form.communicationStylePlaceholder')}
                      className="min-h-[60px]"
                      data-testid="textarea-communication-style"
                    />
                  </Field>
                  <Field label={t('admin.personaManager.form.motivation')} htmlFor="motivation">
                    <AutoResizeTextarea
                      id="motivation"
                      value={formData.motivation}
                      onChange={(e) => setFormData(prev => ({ ...prev, motivation: e.target.value }))}
                      placeholder={t('admin.personaManager.form.motivationPlaceholder')}
                      data-testid="input-motivation"
                    />
                  </Field>
                  <Field label={t('admin.personaManager.form.fears')} htmlFor="fears" hint={t('admin.contentManagement.persona.commaHint')}>
                    <Input
                      id="fears"
                      value={rawInputs.fears}
                      onChange={(e) => setRawInputs(prev => ({ ...prev, fears: e.target.value }))}
                      onBlur={(e) => setFormData(prev => ({
                        ...prev,
                        fears: splitList(e.target.value)
                      }))}
                      placeholder={t('admin.personaManager.form.fearsPlaceholder')}
                      data-testid="input-fears"
                    />
                  </Field>
                </EditorGroup>
              </PersonaEditorRegion>

              <PersonaEditorRegion section="background">
                <EditorGroup title={t('admin.personaManager.section.backgroundInfo')} description={t('admin.contentManagement.persona.backgroundDescription')}>
                  <Field label={t('admin.personaManager.form.personalValues')} htmlFor="personal_values">
                    <Input
                      id="personal_values"
                      value={rawInputs.personal_values}
                      onChange={(e) => setRawInputs(prev => ({ ...prev, personal_values: e.target.value }))}
                      onBlur={(e) => setFormData(prev => ({
                        ...prev,
                        background: { ...prev.background, personal_values: splitList(e.target.value) }
                      }))}
                      placeholder={t('admin.personaManager.form.personalValuesPlaceholder')}
                      data-testid="input-personal-values"
                    />
                  </Field>
                  <Field label={t('admin.personaManager.form.hobbies')} htmlFor="hobbies">
                    <Input
                      id="hobbies"
                      value={rawInputs.hobbies}
                      onChange={(e) => setRawInputs(prev => ({ ...prev, hobbies: e.target.value }))}
                      onBlur={(e) => setFormData(prev => ({
                        ...prev,
                        background: { ...prev.background, hobbies: splitList(e.target.value) }
                      }))}
                      placeholder={t('admin.personaManager.form.hobbiesPlaceholder')}
                      data-testid="input-hobbies"
                    />
                  </Field>
                </EditorGroup>
                <EditorGroup title={t('admin.contentManagement.persona.socialTitle')} description={t('admin.contentManagement.persona.socialDescription')}>
                  <FieldGrid>
                    <Field label={t('admin.personaManager.form.socialPreference')} htmlFor="social_preference">
                      <Input
                        id="social_preference"
                        value={formData.background?.social?.preference || ''}
                        onChange={(e) => setFormData(prev => ({
                          ...prev,
                          background: { ...prev.background, social: { ...prev.background?.social, preference: e.target.value } }
                        }))}
                        placeholder={t('admin.personaManager.form.socialPreferencePlaceholder')}
                        data-testid="input-social-preference"
                      />
                    </Field>
                    <Field label={t('admin.personaManager.form.socialBehavior')} htmlFor="social_behavior">
                      <Input
                        id="social_behavior"
                        value={formData.background?.social?.behavior || ''}
                        onChange={(e) => setFormData(prev => ({
                          ...prev,
                          background: { ...prev.background, social: { ...prev.background?.social, behavior: e.target.value } }
                        }))}
                        placeholder={t('admin.personaManager.form.socialBehaviorPlaceholder')}
                        data-testid="input-social-behavior"
                      />
                    </Field>
                  </FieldGrid>
                </EditorGroup>
              </PersonaEditorRegion>

              <PersonaEditorRegion section="communication">
                <EditorGroup title={t('admin.personaManager.section.communicationPatterns')}>
                  <Field label={t('admin.personaManager.form.openingStyle')} htmlFor="opening_style">
                    <Input
                      id="opening_style"
                      value={formData.communication_patterns?.opening_style || ''}
                      onChange={(e) => setFormData(prev => ({
                        ...prev,
                        communication_patterns: { ...prev.communication_patterns, opening_style: e.target.value }
                      }))}
                      placeholder={t('admin.personaManager.form.openingStylePlaceholder')}
                      data-testid="input-opening-style"
                    />
                  </Field>
                  <Field label={t('admin.personaManager.form.keyPhrases')} htmlFor="key_phrases" hint={t('admin.contentManagement.persona.commaHint')}>
                    <AutoResizeTextarea
                      id="key_phrases"
                      value={rawInputs.key_phrases}
                      onChange={(e) => setRawInputs(prev => ({ ...prev, key_phrases: e.target.value }))}
                      onBlur={(e) => setFormData(prev => ({
                        ...prev,
                        communication_patterns: { ...prev.communication_patterns, key_phrases: splitList(e.target.value) }
                      }))}
                      placeholder={t('admin.personaManager.form.keyPhrasesPlaceholder')}
                      className="min-h-[60px]"
                      data-testid="textarea-key-phrases"
                    />
                  </Field>
                  <Field label={t('admin.personaManager.form.winConditions')} htmlFor="win_conditions" hint={t('admin.contentManagement.persona.commaHint')}>
                    <AutoResizeTextarea
                      id="win_conditions"
                      value={rawInputs.win_conditions}
                      onChange={(e) => setRawInputs(prev => ({ ...prev, win_conditions: e.target.value }))}
                      onBlur={(e) => setFormData(prev => ({
                        ...prev,
                        communication_patterns: { ...prev.communication_patterns, win_conditions: splitList(e.target.value) }
                      }))}
                      placeholder={t('admin.personaManager.form.winConditionsPlaceholder')}
                      className="min-h-[60px]"
                      data-testid="textarea-win-conditions"
                    />
                  </Field>
                </EditorGroup>
              </PersonaEditorRegion>

              <PersonaEditorRegion section="voice">
                <EditorGroup title={t('admin.contentManagement.persona.voiceTitle')} description={t('admin.contentManagement.persona.voiceDescription')}>
                  <FieldGrid>
                    <Field label={t('admin.personaManager.form.voiceTone')} htmlFor="voice_tone">
                      <Input
                        id="voice_tone"
                        value={formData.voice?.tone || ''}
                        onChange={(e) => setFormData(prev => ({ ...prev, voice: { ...prev.voice, tone: e.target.value } }))}
                        placeholder={t('admin.personaManager.form.voiceTonePlaceholder')}
                        data-testid="input-voice-tone"
                      />
                    </Field>
                    <Field label={t('admin.personaManager.form.voicePace')} htmlFor="voice_pace">
                      <Input
                        id="voice_pace"
                        value={formData.voice?.pace || ''}
                        onChange={(e) => setFormData(prev => ({ ...prev, voice: { ...prev.voice, pace: e.target.value } }))}
                        placeholder={t('admin.personaManager.form.voicePacePlaceholder')}
                        data-testid="input-voice-pace"
                      />
                    </Field>
                  </FieldGrid>
                </EditorGroup>
                <EditorGroup title={t('admin.personaManager.gender')} description={t('admin.contentManagement.persona.genderDescription')}>
                  <Field label={t('admin.personaManager.gender')} htmlFor="gender" className="se-narrow">
                    <Select value={formData.gender} onValueChange={(value: 'male' | 'female') => {
                      setFormData(prev => {
                        const neutralImage = value === 'male'
                          ? prev.images?.male?.expressions?.['중립']
                          : prev.images?.female?.expressions?.['중립'];
                        return { ...prev, gender: value, images: { ...prev.images, base: neutralImage || prev.images?.base || '' } };
                      });
                    }}>
                      <SelectTrigger id="gender" data-testid="select-gender">
                        <SelectValue placeholder={t('admin.personaManager.form.selectGender')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="male">{t('admin.personaManager.male')}</SelectItem>
                        <SelectItem value="female">{t('admin.personaManager.female')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </EditorGroup>
              </PersonaEditorRegion>

              <PersonaEditorRegion section="images">
                {(() => {
                  const activeBucket = getActiveImageBucket(formData.images);
                  const activeMeta = BUILTIN_PERSONA_IMAGE_TEMPLATES.find((tpl) => tpl.key === activeImageTemplate);
                  const autoDiversityPreset = activeImageTemplate === 'en'
                    ? getDeterministicDiversityPreset(formData.id || formData.mbti || 'persona', formData.gender)
                    : null;
                  const templateTabs: Array<{ key: 'default' | 'ko' | 'en' | 'ja' | 'zh'; label: string }> = [
                    { key: 'default', label: t('admin.contentManagement.persona.defaultTemplateLabel') },
                    ...BUILTIN_PERSONA_IMAGE_TEMPLATES.map((tpl) => ({
                      key: tpl.key,
                      label: korean ? tpl.labelKo : tpl.labelEn,
                    })),
                  ];

                  return (
                    <>
                      <EditorGroup
                        title={t('admin.contentManagement.persona.templateTitle')}
                        description={t('admin.contentManagement.persona.templateDescription')}
                      >
                        <div className="flex flex-wrap gap-2" data-testid="persona-image-template-tabs">
                          {templateTabs.map((tab) => {
                            const count = countVariantExpressions(
                              getActiveImageBucket(formData.images, tab.key),
                              formData.gender,
                            );
                            const isActive = activeImageTemplate === tab.key;
                            return (
                              <button
                                key={tab.key}
                                type="button"
                                onClick={() => setActiveImageTemplate(tab.key)}
                                data-testid={`button-image-template-${tab.key}`}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                                  isActive
                                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span>{tab.label}</span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                                    count === 10
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : count > 0
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {count}/10
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {activeMeta && (
                          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 space-y-2">
                            <p className="font-medium text-slate-800">{korean ? activeMeta.descriptionKo : activeMeta.descriptionEn}</p>
                            {autoDiversityPreset && (
                              <p>
                                {t('admin.contentManagement.persona.autoDiversityPresetLabel')} <span className="font-semibold text-slate-800">{korean ? autoDiversityPreset.labelKo : autoDiversityPreset.labelEn}</span>{korean && <> ({autoDiversityPreset.labelEn})</>}
                              </p>
                            )}
                            <Field label={t('admin.contentManagement.persona.appearanceHint')} htmlFor="images_appearance_hint">
                              <Input
                                id="images_appearance_hint"
                                value={activeBucket.appearanceHint || ''}
                                onChange={(e) => setFormData((prev) =>
                                  updateActiveImageBucket(prev, (bucket) => ({
                                    ...bucket,
                                    appearanceHint: e.target.value,
                                  }))
                                )}
                                placeholder={autoDiversityPreset ? autoDiversityPreset.promptHint : activeMeta.defaultPromptHint}
                                data-testid="input-images-appearance-hint"
                              />
                            </Field>
                            {activeImageTemplate === 'en' && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {ENGLISH_DIVERSITY_PRESETS.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => setFormData((prev) =>
                                      updateActiveImageBucket(prev, (bucket) => ({
                                        ...bucket,
                                        appearanceHint: preset.promptHint,
                                      }))
                                    )}
                                    className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:border-blue-400 hover:text-blue-700"
                                  >
                                    {korean ? preset.labelKo : preset.labelEn}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </EditorGroup>

                      <EditorGroup title={t('admin.personaManager.section.imageInfo')}>
                        <FieldGrid>
                          <Field label={t('admin.personaManager.form.baseImageUrl')} htmlFor="images_base">
                            <Input
                              id="images_base"
                              value={activeBucket.base || ''}
                              onChange={(e) => setFormData((prev) =>
                                updateActiveImageBucket(prev, (bucket) => ({
                                  ...bucket,
                                  base: e.target.value,
                                }))
                              )}
                              placeholder={t('admin.personaManager.form.baseImageUrlPlaceholder')}
                              data-testid="input-images-base"
                            />
                          </Field>
                          <Field label={t('admin.personaManager.form.imageStyle')} htmlFor="images_style">
                            <Input
                              id="images_style"
                              value={activeBucket.style || ''}
                              onChange={(e) => setFormData((prev) =>
                                updateActiveImageBucket(prev, (bucket) => ({
                                  ...bucket,
                                  style: e.target.value,
                                }))
                              )}
                              placeholder={t('admin.personaManager.form.imageStylePlaceholder')}
                              data-testid="input-images-style"
                            />
                          </Field>
                        </FieldGrid>
                      </EditorGroup>
                      <EditorGroup
                        title={t('admin.personaManager.section.expressionImages')}
                        description={
                          <>
                            {t('admin.personaManager.image.currentSelection')}:{' '}
                            <span className="font-semibold">
                              {activeImageTemplate === 'default' ? t('admin.contentManagement.persona.defaultTemplateLabel') : (korean ? activeMeta?.labelKo : activeMeta?.labelEn) || activeImageTemplate}
                              {' · '}
                              {formData.gender === 'male' ? t('admin.personaManager.image.maleExpressions') : t('admin.personaManager.image.femaleExpressions')}
                            </span>
                          </>
                        }
                        actions={<>
                          <AiGenerateButton
                            onClick={handleGenerateBaseImage}
                            loading={isGeneratingBase}
                            disabled={isGeneratingBase || !editingPersona}
                            blockedReason={!editingPersona ? t('admin.personaManager.image.saveFirstMessage') : undefined}
                            label={t('admin.personaManager.image.generateBase')}
                            loadingLabel={t('admin.personaManager.image.generating')}
                            testId="button-generate-base-image"
                          />
                          <AiGenerateButton
                            onClick={handleGenerateExpressions}
                            loading={isGeneratingExpressions}
                            disabled={isGeneratingExpressions || !editingPersona}
                            blockedReason={!editingPersona ? t('admin.personaManager.image.saveFirstMessage') : undefined}
                            label={t('admin.personaManager.image.generateAll')}
                            loadingLabel={`${t('admin.personaManager.image.generating')} (${generationProgress.current}/${generationProgress.total})`}
                            testId="button-generate-expressions"
                          />
                        </>}
                      >
                        {!editingPersona && (
                          <div className="se-alert is-warn">{t('admin.personaManager.image.saveFirstMessage')}</div>
                        )}
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                        {['중립', '기쁨', '슬픔', '분노', '놀람', '호기심', '불안', '단호', '실망', '당혹'].map((emotion) => {
                          const currentGender = formData.gender;
                          const imageUrl = currentGender === 'male'
                            ? activeBucket.male?.expressions?.[emotion] || ''
                            : activeBucket.female?.expressions?.[emotion] || '';
                          const failKey = `${activeImageTemplate}:${emotion}`;
                          const isGenerating = generatingSingleEmotion === emotion;
                          
                          return (
                            <div key={emotion} className="flex flex-col items-center gap-1">
                              <div 
                                className={`w-20 h-20 rounded-lg border-2 border-slate-200 overflow-hidden bg-slate-50 flex items-center justify-center ${imageUrl && !failedImages.has(failKey) ? 'cursor-pointer hover:border-blue-400 transition-colors' : ''}`}
                                onClick={() => {
                                  if (imageUrl && !failedImages.has(failKey)) {
                                    setViewingImage({ url: imageUrl, emotion });
                                  }
                                }}
                              >
                                {isGenerating ? (
                                  <RefreshCw className="w-5 h-5 text-slate-400 animate-spin" />
                                ) : imageUrl && !failedImages.has(failKey) ? (
                                  (() => {
                                    const mediaSrc = toMediaUrl(imageUrl);
                                    return <img 
                                      src={`${mediaSrc}${mediaSrc.includes('?') ? '&' : '?'}v=${imageCacheBuster}`} 
                                      alt={t(`admin.personaManager.emotions.${emotionKeyMap[emotion]}`)}
                                      className="w-full h-full object-cover"
                                      onError={() => {
                                        setFailedImages(prev => new Set(prev).add(failKey));
                                      }}
                                    />;
                                  })()
                                ) : (
                                  <span className="text-xs text-slate-400 text-center px-1">{t('admin.personaManager.image.noImage')}</span>
                                )}
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-slate-600 font-medium">{t(`admin.personaManager.emotions.${emotionKeyMap[emotion]}`)}</span>
                                {editingPersona && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleGenerateSingleExpression(emotion);
                                    }}
                                    disabled={isGenerating || isGeneratingExpressions}
                                    className="p-0.5 rounded hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    title={t('admin.personaManager.image.regenerateTooltip')}
                                    data-testid={`button-regenerate-${emotion}`}
                                  >
                                    <RefreshCw className={`w-3 h-3 text-slate-500 ${isGenerating ? 'animate-spin' : ''}`} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      </EditorGroup>
                    </>
                  );
                })()}
              </PersonaEditorRegion>

              <PersonaEditorRegion section="avatar">
              <PersonaAvatarSettings
                creationSource={{
                  image: (formData.gender === 'male'
                    ? formData.images.male?.expressions?.중립
                    : formData.images.female?.expressions?.중립) || formData.images.base || '',
                  personaId: formData.id,
                }}
                personaId={editingPersona?.id ?? formData.id}
                seedSource={formData.images?.base ?? ''}
                seedDraft={formData.liveAvatarSeed ?? null}
                onSeedDraftChange={liveAvatarSeed => setFormData(prev => ({ ...prev, liveAvatarSeed }))}
                videoManagementAllowed={canManageVideoAvatar}
                activeVideoEnabled={formData.videos?.enabled ?? false}
                mode={formData.avatarMode ?? (formData.videos?.enabled ? 'video' : 'image')}
                liveAvatar={formData.liveAvatar ?? null}
                onModeChange={(mode) => setFormData(prev => ({
                  ...prev,
                  avatarMode: mode,
                  // Live is a draft-only preference in this phase. Keep the existing
                  // conversation fallback untouched until an admin selects image/video.
                  ...(mode === 'live' ? {} : {
                    videos: {
                      ...(prev.videos ?? { avatarId: prev.id, clips: { male: {}, female: {} } }),
                      enabled: mode === 'video',
                    },
                  }),
                }))}
                onLiveAvatarChange={(liveAvatar) => setFormData(prev => ({ ...prev, liveAvatar }))}
              />
              </PersonaEditorRegion>

              <PersonaEditorRegion section="video">
                {!canManageVideoAvatar ? (
                  <div className="se-empty" data-testid="persona-video-unavailable">
                    <span className="se-empty-title">{t('admin.contentManagement.persona.videoPermissionTitle')}</span>
                    <span>{t('admin.contentManagement.persona.videoPermissionDescription')}</span>
                  </div>
                ) : (formData.avatarMode ?? (formData.videos?.enabled ? 'video' : 'image')) !== 'video' ? (
                  <div className="se-empty" data-testid="persona-video-inactive">
                    <span className="se-empty-title">{t('admin.contentManagement.persona.videoModeTitle')}</span>
                    <span>{t('admin.contentManagement.persona.videoModeDescription')}</span>
                  </div>
                ) : (
                <EditorGroup title={t('admin.contentManagement.persona.videoTitle')} description={t('admin.contentManagement.persona.videoDescription')}>
                {/* Mode is managed above so videos.enabled cannot drift from avatarMode. */}
                <div className="flex flex-col sm:flex-row gap-4 mb-4">
                  <div className="flex-1">
                    <Field label={t('admin.contentManagement.persona.avatarId')} htmlFor="videoAvatarId" hint={t('admin.contentManagement.persona.avatarIdHint')}>
                    <Input
                      id="videoAvatarId"
                      value={formData.videos?.avatarId ?? formData.id}
                      onChange={(e) =>
                        setFormData(prev => ({
                          ...prev,
                          videos: { enabled: prev.videos?.enabled ?? false, avatarId: e.target.value, clips: prev.videos?.clips ?? { male: {}, female: {} }, clipModels: prev.videos?.clipModels },
                        }))
                      }
                      placeholder={t('admin.contentManagement.persona.avatarIdHint')}
                    />
                    </Field>
                  </div>
                </div>

                {/* 성별 탭 토글 */}
                <div className="flex gap-2 mb-4">
                  {(['male', 'female'] as const).map(g => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setVideoGender(g)}
                      className={`px-4 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                        videoGender === g
                          ? 'bg-violet-600 text-white border-violet-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:border-violet-400'
                      }`}
                    >
                      {g === 'male' ? t('admin.personaManager.male') : t('admin.personaManager.female')}
                    </button>
                  ))}
                </div>

                {/* 시드 이미지 안내 */}
                {(() => {
                  const neutralUrl = videoGender === 'male'
                    ? formData.images?.male?.expressions?.['중립']
                    : formData.images?.female?.expressions?.['중립'];
                  if (neutralUrl) {
                    return (
                      <div className="flex items-center gap-3 mb-4 p-2 bg-violet-50 border border-violet-200 rounded-lg">
                        <img
                          src={toMediaUrl(neutralUrl)}
                          alt={t('admin.contentManagement.persona.seedImage')}
                          className="w-12 h-12 rounded object-cover border border-violet-300"
                        />
                        <p className="text-xs text-violet-700">
                          <span className="font-semibold">{t('admin.contentManagement.persona.seedUsing')}</span> — {t('admin.contentManagement.persona.seedDescription', { gender: t(videoGender === 'male' ? 'admin.personaManager.male' : 'admin.personaManager.female') })}
                        </p>
                      </div>
                    );
                  }
                  return (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-4">
                      {t('admin.contentManagement.persona.videoClips.seedRequirement', { gender: t(videoGender === 'male' ? 'admin.personaManager.male' : 'admin.personaManager.female') })}
                    </p>
                  );
                })()}

                {/* 6개 클립 슬롯: 행동(음성 스트림) × 감정(LLM) */}
                <p className="text-xs text-slate-500 mb-2">
                  {t('admin.contentManagement.persona.videoClips.behaviorEmotionDescription')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {VIDEO_CLIP_SLOTS.map(({ behavior, emotion, slot }) => {
                    const clipUrl = formData.videos?.clips?.[videoGender]?.[slot] ?? '';
                    const clipKey = `${videoGender}:${slot}`;
                    const isGenerating = generatingVideoClip.has(clipKey);
                    const clipModel = formData.videos?.clipModels?.[videoGender]?.[slot];
                    const modelLabel = clipModel
                      ? clipModel.includes('lite') ? 'Lite'
                        : clipModel.includes('fast') ? 'Fast'
                        : 'Full'
                      : null;
                    const behaviorLabel = t(behavior === 'listening'
                      ? 'admin.contentManagement.persona.videoClips.behaviors.listening'
                      : 'admin.contentManagement.persona.videoClips.behaviors.speaking');
                    const emotionLabel = t(emotion === 'positive'
                      ? 'admin.contentManagement.persona.videoClips.emotions.positive'
                      : emotion === 'neutral'
                        ? 'admin.contentManagement.persona.videoClips.emotions.neutral'
                        : 'admin.contentManagement.persona.videoClips.emotions.negative');
                    return (
                      <div key={slot} className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-700">
                              {behaviorLabel} · {emotionLabel}
                            </span>
                            {modelLabel && (
                              <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 border-violet-300 text-violet-700 bg-violet-50 font-mono">
                                {modelLabel}
                              </Badge>
                            )}
                          </div>
                          {clipUrl && (
                            <a href={toMediaUrl(clipUrl)} target="_blank" rel="noreferrer" className="text-xs text-blue-500 hover:underline truncate max-w-[80px]">{t('admin.contentManagement.persona.preview')}</a>
                          )}
                        </div>
                        {clipUrl && (
                          <video
                            key={clipUrl}
                            src={toMediaUrl(clipUrl)}
                            controls
                            loop
                            muted
                            className="w-full rounded border border-slate-200 bg-black"
                            style={{ maxHeight: 120 }}
                          />
                        )}
                        {/* 다운로드 / 업로드 버튼 */}
                        <div className="flex gap-1">
                          {clipUrl && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleDownloadVideoClip(
                                toMediaUrl(clipUrl),
                                `${editingPersona?.name ?? 'clip'}-${videoGender}-${slot}.mp4`
                              )}
                              className="h-7 text-xs flex-1 border-slate-300"
                              title={t('admin.contentManagement.persona.preview')}
                            >
                              <Download className="w-3 h-3 mr-1" />{t("admin.contentManagement.persona.download")}
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={uploadingVideoClip.has(clipKey) || !editingPersona}
                            onClick={() => document.getElementById(`upload-clip-${clipKey}`)?.click()}
                            className="h-7 text-xs flex-1 border-slate-300"
                            title={t('admin.contentManagement.persona.upload')}
                          >
                            {uploadingVideoClip.has(clipKey) ? (
                              <><RefreshCw className="w-3 h-3 mr-1 animate-spin" />{t('admin.contentManagement.persona.uploading')}</>
                            ) : (
                              <><Upload className="w-3 h-3 mr-1" />{t('admin.contentManagement.persona.upload')}</>
                            )}
                          </Button>
                          <input
                            id={`upload-clip-${clipKey}`}
                            type="file"
                            accept="video/mp4,video/webm,video/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadVideoClip(behavior, emotion, videoGender, file);
                              e.target.value = '';
                            }}
                          />
                        </div>
                        <Input
                          value={clipUrl}
                          onChange={(e) =>
                            setFormData(prev => {
                              const prevClips = prev.videos?.clips ?? { male: {}, female: {} };
                              const genderClips = prevClips[videoGender] ?? {};
                              return {
                                ...prev,
                                videos: {
                                  enabled: prev.videos?.enabled ?? false,
                                  avatarId: prev.videos?.avatarId ?? prev.id,
                                  clips: { ...prevClips, [videoGender]: { ...genderClips, [slot]: e.target.value } },
                                  clipModels: prev.videos?.clipModels,
                                },
                              };
                            })
                          }
                          placeholder={t("admin.contentManagement.persona.urlPlaceholder")}
                          className="text-xs border-slate-300 bg-white h-7"
                        />
                        <textarea
                          value={clipExtraPrompts[clipKey] ?? ''}
                          onChange={(e) => setClipExtraPrompts(prev => ({ ...prev, [clipKey]: e.target.value }))}
                          placeholder={t('admin.contentManagement.persona.extraPrompt')}
                          rows={2}
                          className="w-full text-xs rounded-md border border-slate-300 bg-white px-2 py-1 resize-none focus:outline-none focus:ring-1 focus:ring-slate-400 placeholder:text-slate-400"
                        />
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={clipUseSeedImage[clipKey] !== false}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setClipUseSeedImage(prev => ({ ...prev, [clipKey]: checked }));
                              // 시드 이미지를 해제하면 이미지 생성에 사용된 스타일 프롬프트를
                              // 추가 프롬프트 란에 자동으로 불러온다 (비어 있을 때만).
                              if (!checked) {
                                const styleHint = formData.images?.style?.trim();
                                if (styleHint) {
                                  setClipExtraPrompts(prev => ({
                                    ...prev,
                                    [clipKey]: prev[clipKey]?.trim() ? prev[clipKey] : styleHint,
                                  }));
                                }
                              }
                            }}
                            className="rounded border-slate-300 text-violet-600 focus:ring-violet-400"
                          />
                          <span className="text-xs text-slate-600">{t('admin.contentManagement.persona.useSeed')}</span>
                        </label>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleGenerateVideoClip(behavior, emotion, videoGender, clipExtraPrompts[clipKey], clipUseSeedImage[clipKey] !== false)}
                          disabled={isGenerating || !editingPersona}
                          className="h-7 text-xs"
                        >
                          {isGenerating ? (
                            <><RefreshCw className="w-3 h-3 mr-1 animate-spin" />{t('admin.contentManagement.persona.generating')}</>
                          ) : (
                            <><Wand2 className="w-3 h-3 mr-1" />{t('admin.contentManagement.persona.generateVeo')}</>
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>

                {!editingPersona && (
                  <p className="text-sm text-slate-500 mt-3">{t('admin.contentManagement.persona.saveFirstForClips')}</p>
                )}
                </EditorGroup>
                )}
              </PersonaEditorRegion>

              <PersonaEditorRegion section="publish">
                <EditorGroup title={t('admin.contentManagement.persona.freeChatTitle')} description={t('admin.contentManagement.persona.freeChatDescription')}>
                  <ToggleRow
                    id="freeChatAvailable"
                    label={t('admin.contentManagement.persona.freeChatEnabled')}
                    description={t(formData.freeChatAvailable ? 'admin.contentManagement.persona.freeChatVisibilityEnabled' : 'admin.contentManagement.persona.freeChatVisibilityDisabled')}
                    checked={formData.freeChatAvailable ?? false}
                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, freeChatAvailable: checked }))}
                  />
                  {formData.freeChatAvailable && (
                    <Field label={t('admin.contentManagement.persona.freeChatLabel')} htmlFor="freeChatDescription">
                      <AutoResizeTextarea
                        id="freeChatDescription"
                        value={formData.freeChatDescription || ''}
                        onChange={(e) => setFormData(prev => ({ ...prev, freeChatDescription: e.target.value }))}
                        placeholder={t('admin.contentManagement.persona.freeChatPlaceholder')}
                      />
                    </Field>
                  )}
                </EditorGroup>
                <EditorGroup title={t('admin.contentManagement.persona.storeTitle')} description={t('admin.contentManagement.persona.storeDescription')}>
                  <ToggleRow
                    id="personaStoreListed"
                    label={t('admin.contentManagement.persona.storeListed')}
                    description={t(formData.storeListed ? 'admin.contentManagement.persona.storeVisibilityEnabled' : 'admin.contentManagement.persona.storeVisibilityDisabled')}
                    checked={formData.storeListed ?? false}
                    onCheckedChange={(checked) => setFormData(prev => ({ ...prev, storeListed: checked }))}
                  />
                  {formData.storeListed && (
                    <FieldGrid>
                      <Field label={t('admin.contentManagement.persona.priceUsd')} htmlFor="personaStorePrice" hint={t('admin.contentManagement.persona.freePriceHint')}>
                        <Input
                          id="personaStorePrice"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          value={formData.storePriceUsd ?? ''}
                          onChange={e => setFormData(prev => ({ ...prev, storePriceUsd: e.target.value ? parseFloat(e.target.value) : null }))}
                        />
                      </Field>
                  <Field label={t('admin.contentManagement.persona.storePackId')} htmlFor="personaStorePackId" optional>
                        <Input
                          id="personaStorePackId"
                          placeholder="Store pack ID"
                          value={formData.storePackId ?? ''}
                          onChange={e => setFormData(prev => ({ ...prev, storePackId: e.target.value || null }))}
                        />
                      </Field>
                    </FieldGrid>
                  )}
                </EditorGroup>
              </PersonaEditorRegion>
            </PersonaEditor>
          )}
          </Dialog>
        </div>
      </div>

      <AdminListFilterBar
        testId="persona-filter-bar"
        search={personaSearch}
        onSearchChange={setPersonaSearch}
        searchPlaceholder={t('admin.contentManagement.persona.listSearch')}
        totalCount={personas.length}
        filteredCount={filteredPersonas.length}
        filters={[
          {
            id: 'mbti',
            label: 'MBTI',
            value: mbtiFilter,
            onChange: setMbtiFilter,
            widthClassName: 'w-[130px]',
            options: [
              { value: 'all', label: t('admin.contentManagement.persona.videoClips.allMbti') },
              ...mbtiOptions.map((m) => ({ value: m, label: m })),
            ],
          },
          {
            id: 'avatar',
            label: t('admin.contentManagement.persona.videoClips.avatarMode'),
            value: avatarModeFilter,
            onChange: setAvatarModeFilter,
            widthClassName: 'w-[145px]',
            options: [
              { value: 'all', label: t('admin.contentManagement.persona.videoClips.allAvatarModes') },
              { value: 'image', label: t('admin.contentManagement.persona.videoClips.image') },
              { value: 'video', label: t('admin.contentManagement.persona.videoClips.videoClip') },
              { value: 'live', label: t('admin.contentManagement.persona.videoClips.liveAvatar') },
            ],
          },
          {
            id: 'image-template',
            label: t('admin.contentManagement.persona.videoClips.cardImageLanguage'),
            value: previewImageTemplate,
            defaultValue: 'default',
            onChange: setPreviewImageTemplate,
            widthClassName: 'w-[165px]',
            options: [
              { value: 'default', label: t('admin.contentManagement.persona.videoClips.defaultKoreanImage') },
              ...BUILTIN_PERSONA_IMAGE_TEMPLATES.filter((tpl) => tpl.key !== 'ko').map((tpl) => ({ value: tpl.key, label: t('admin.contentManagement.persona.videoClips.languageImage', { language: korean ? tpl.labelKo : tpl.labelEn }) })),
            ],
          },
          {
            id: 'usage',
            label: t('admin.contentManagement.persona.videoClips.usageStatus'),
            value: personaUsageFilter,
            onChange: setPersonaUsageFilter,
            widthClassName: 'w-[145px]',
            options: [
              { value: 'all', label: t('admin.contentManagement.persona.videoClips.allStatus') },
              { value: 'used', label: t('admin.contentManagement.persona.videoClips.usedInScenarios') },
              { value: 'unused', label: t('admin.contentManagement.persona.videoClips.unused') },
              { value: 'freeChat', label: t('admin.contentManagement.persona.videoClips.freeChatAllowed') },
              { value: 'store', label: t('admin.contentManagement.persona.videoClips.storeListed') },
              { value: 'agent', label: t('admin.contentManagement.persona.agentAuthored') },
            ],
          },
        ]}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredPersonas.map((persona: MBTIPersona) => {
          const scenarioUsage = getPersonaUsageInScenarios(persona.id);

          const previewVariant = previewImageTemplate === 'default' ? null : persona.images?.variants?.[previewImageTemplate];
          const maleNeutralKey = (previewVariant && extractGenderExpressionsEn(previewVariant, 'male').base)
            || extractGenderExpressionsEn(persona.images, 'male').base;
          const femaleNeutralKey = (previewVariant && extractGenderExpressionsEn(previewVariant, 'female').base)
            || extractGenderExpressionsEn(persona.images, 'female').base;
          const maleNeutralUrl = maleNeutralKey ? toMediaUrl(maleNeutralKey) : null;
          const femaleNeutralUrl = femaleNeutralKey ? toMediaUrl(femaleNeutralKey) : null;

          return (
            <Card key={persona.id} className="overflow-hidden">
              {/* 남/여 이미지 배너 - 풀블리드 */}
              <div className="relative h-40 overflow-hidden bg-gradient-to-br from-slate-800 to-slate-900">
                <div className="absolute inset-0 flex">
                  {/* 남성 */}
                  <div className="w-1/2 h-full relative overflow-hidden">
                    {maleNeutralUrl ? (
                      <img
                        src={maleNeutralUrl}
                        alt={`${persona.id} male`}
                        className="w-full h-full object-cover object-top scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-blue-900/50 to-slate-900">
                        <span className="text-5xl text-blue-300/20 font-bold">♂</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-black/40 pointer-events-none" />
                  </div>
                  {/* 여성 */}
                  <div className="w-1/2 h-full relative overflow-hidden">
                    {femaleNeutralUrl ? (
                      <img
                        src={femaleNeutralUrl}
                        alt={`${persona.id} female`}
                        className="w-full h-full object-cover object-top scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-bl from-pink-900/50 to-slate-900">
                        <span className="text-5xl text-pink-300/20 font-bold">♀</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-l from-transparent via-transparent to-black/40 pointer-events-none" />
                  </div>
                </div>
                {/* 중앙 구분선 */}
                <div className="absolute top-0 bottom-0 left-1/2 -translate-x-px w-px bg-white/15" />
                {/* 하단 페이드 */}
                <div className="absolute bottom-0 inset-x-0 h-10 bg-gradient-to-t from-white to-transparent pointer-events-none" />
              </div>
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <CardTitle className="text-lg mb-2 flex items-center gap-2">
                      <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded text-sm font-bold">
                        {persona.mbti}
                      </span>
                      <span className="text-slate-700">{persona.id}</span>
                      {persona.authoredByAgent && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-amber-300 text-amber-700 bg-amber-50" title={persona.authoredByAgent.agentKeyName}>
                          {t('admin.contentManagement.persona.agentAuthored')}
                        </Badge>
                      )}
                    </CardTitle>
                    <p className="text-sm text-slate-600 mb-2">{persona.communication_style}</p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="bg-green-100 text-green-800">
                        {t('admin.personaManager.usedInScenarios', { count: scenarioUsage.length })}
                      </Badge>
                      {(() => {
                        const configured = personaLiveAvatarSchema.safeParse(persona.liveAvatar).success;
                        const isLiveMode = persona.avatarMode === 'live';
                        return (
                          <Badge
                            variant="outline"
                            data-testid={`badge-live-avatar-${persona.id}`}
                            className={configured
                              ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                              : isLiveMode
                              ? 'border-amber-300 bg-amber-100 text-amber-900'
                              : 'border-slate-300 bg-slate-100 text-slate-600'}
                          >
                            {configured
                              ? t('admin.contentManagement.persona.liveConfigured')
                              : isLiveMode
                              ? t('admin.contentManagement.persona.liveMissing')
                              : t('admin.contentManagement.persona.liveNotConfigured')}
                          </Badge>
                        );
                      })()}
                      <Badge variant="outline" className="border-slate-300 bg-slate-100 text-slate-700">
                        {persona.avatarMode === 'live'
                          ? t('admin.contentManagement.persona.currentDisplay', { mode: persona.videos?.enabled ? t('admin.contentManagement.persona.avatarModeVideo') : t('admin.contentManagement.persona.avatarModeImage') })
                          : (persona.avatarMode ?? (persona.videos?.enabled ? 'video' : 'image')) === 'video' ? t('admin.contentManagement.persona.videoDisplay') : t('admin.contentManagement.persona.imageDisplay')}
                      </Badge>
                      {(() => {
                        const videoBadge = getVideoModelBadge(persona);
                        if (!videoBadge) return null;
                        return (
                          <Badge variant="outline" className={videoBadge.colorClass}>
                            🎬 {videoBadge.label}
                          </Badge>
                        );
                      })()}
                      {(() => {
                        const male = persona.videos?.clips?.male ?? {};
                        const female = persona.videos?.clips?.female ?? {};
                        const count = VIDEO_CLIP_SLOT_KEYS.filter(s => (male as any)[s]).length
                          + VIDEO_CLIP_SLOT_KEYS.filter(s => (female as any)[s]).length;
                        const total = VIDEO_CLIP_SLOT_KEYS.length * 2; // 12
                        if (count === 0) return null;
                        const colorClass = count === total
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-amber-100 text-amber-800 border-amber-300';
                        return (
                          <Badge variant="outline" className={colorClass}>
                            🎞 {t('admin.contentManagement.persona.clipCount', { count, total })}
                          </Badge>
                        );
                      })()}
                    </div>
                    {/* 번역 상태 뱃지 */}
                    {(() => {
                      const translationLocales: Array<{ locale: string; isMachineTranslated: boolean; isReviewed: boolean }> = (persona as any)._translationLocales || [];
                      const targetLangs = activeLanguages.filter(l => !l.isDefault);
                      if (targetLangs.length === 0) return null;
                      return (
                        <div className="flex items-center gap-1 flex-wrap mt-1">
                          <Languages className="w-3 h-3 text-slate-400 shrink-0" />
                          {targetLangs.map(lang => {
                            const entry = translationLocales.find(t => t.locale === lang.code);
                            let icon: string;
                            let colorClass: string;
                            let tooltip: string;
                            if (!entry) {
                              icon = '–';
                              colorClass = 'text-slate-400 bg-slate-50 border-slate-200';
                              tooltip = t('admin.contentManagement.persona.translationNoTranslation', { language: lang.name });
                            } else if (entry.isMachineTranslated && !entry.isReviewed) {
                              icon = '⚠';
                              colorClass = 'text-amber-600 bg-amber-50 border-amber-200';
                              tooltip = t('admin.contentManagement.persona.translationMachinePending', { language: lang.name });
                            } else {
                              icon = '✓';
                              colorClass = 'text-green-600 bg-green-50 border-green-200';
                              tooltip = t(entry.isReviewed ? 'admin.contentManagement.persona.translationReviewed' : 'admin.contentManagement.persona.translationComplete', { language: lang.name });
                            }
                            return (
                              <TooltipProvider key={lang.code}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className={`inline-flex items-center gap-0.5 text-xs font-mono border rounded px-1 py-0 leading-5 cursor-default select-none ${colorClass}`}>
                                      {lang.code.toUpperCase()} {icon}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent side="bottom">{tooltip}</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex items-center justify-center w-8 h-8 p-0"
                        data-testid={`button-persona-menu-${persona.id}`}
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => setViewingPersonaDetails(persona)}
                        data-testid={`button-details-persona-${persona.id}`}
                      >
                        <Eye className="mr-2 h-4 w-4" />
                        {t('admin.personaManager.viewDetails')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => handleEdit(persona)}
                        data-testid={`button-edit-persona-${persona.id}`}
                      >
                        <i className="fas fa-edit mr-2 w-4 h-4 text-center"></i>
                        {t('admin.common.edit')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setTranslatingPersona(persona)}
                        data-testid={`button-translate-persona-${persona.id}`}
                      >
                        <Languages className="mr-2 w-4 h-4" />
                        {t('admin.common.manageTranslation')}
                      </DropdownMenuItem>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <DropdownMenuItem
                            onSelect={(e) => e.preventDefault()}
                            onClick={() => setDeletingPersona(persona)}
                            data-testid={`button-delete-persona-${persona.id}`}
                            className="text-red-600 focus:text-red-600 focus:bg-red-50"
                          >
                            <i className="fas fa-trash mr-2 w-4 h-4 text-center"></i>
                            {t('admin.common.delete')}
                          </DropdownMenuItem>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t('admin.personaManager.deletePersona')}</AlertDialogTitle>
                            <AlertDialogDescription>
                              {t('admin.personaManager.deleteConfirm')}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel onClick={() => setDeletingPersona(null)}>{t('common.cancel')}</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => {
                                if (deletingPersona) {
                                  deleteMutation.mutate(deletingPersona.id);
                                }
                              }}
                              className="bg-red-600 hover:bg-red-700"
                            >
                              {t('admin.personaManager.deleteButton')}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div>
                    <h4 className="font-medium text-slate-700 mb-1">{t('admin.personaManager.card.personalityTraits')}</h4>
                    <div className="flex flex-wrap gap-1">
                      {(persona.personality_traits || []).slice(0, 3).map((trait, index) => (
                        <Badge key={index} variant="secondary" className="text-xs">
                          {trait}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h4 className="font-medium text-slate-700 mb-1">{t('admin.personaManager.card.motivation')}</h4>
                    <p className="text-sm text-slate-600">{persona.motivation}</p>
                  </div>

                  {scenarioUsage.length > 0 && (
                    <div>
                      <h4 className="font-medium text-slate-700 mb-1">{t('admin.personaManager.card.usageStatus')}</h4>
                      <div className="space-y-1">
                        {scenarioUsage.slice(0, 2).map((usage, index) => (
                          <div key={index} className="text-xs text-slate-600 bg-slate-50 p-2 rounded">
                            <div className="font-medium">{usage.scenarioTitle}</div>
                            <div>{usage.name} - {usage.position}</div>
                          </div>
                        ))}
                        {scenarioUsage.length > 2 && (
                          <p className="text-xs text-slate-500">{t('admin.personaManager.moreScenarios', { count: scenarioUsage.length - 2 })}</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {personas?.length > 0 && filteredPersonas.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center">
          <p className="text-sm font-medium text-slate-700">{t('admin.contentManagement.persona.noFilterMatches')}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => {
              setPersonaSearch('');
              setMbtiFilter('all');
              setAvatarModeFilter('all');
              setPersonaUsageFilter('all');
            }}
          >
            {t('admin.contentManagement.persona.resetFilters')}
          </Button>
        </div>
      )}

      {personas?.length === 0 && (
        <div className="text-center py-12">
          <div className="text-6xl mb-4">🧠</div>
          <h3 className="text-xl font-medium text-slate-600 mb-2">{t('admin.personaManager.noPersonas')}</h3>
          <p className="text-slate-500 mb-4">{t('admin.personaManager.description')}</p>
          <Button
            onClick={() => {
              resetForm();
              setEditingPersona(null);
              setIsCreateOpen(true);
            }}
            className="bg-corporate-600 hover:bg-corporate-700"
          >
            {t('admin.personaManager.createFirstPersona')}
          </Button>
        </div>
      )}

      <BulkPersonaImageDialog
        open={isBulkImageOpen}
        onOpenChange={setIsBulkImageOpen}
      />

      <PersonaDetailsDialog
        persona={viewingPersonaDetails}
        onOpenChange={(open) => {
          if (!open) setViewingPersonaDetails(null);
        }}
      />

      {/* 이미지 원본 보기 모달 */}
      {viewingImage && (
      <Dialog open={!!viewingImage} onOpenChange={() => setViewingImage(null)}>
          <DialogContent className="max-w-4xl">
            <DialogHeader>
              <DialogTitle>{t(`admin.personaManager.emotions.${emotionKeyMap[viewingImage.emotion] || viewingImage.emotion}`)} {t('admin.personaManager.image.expressionTitle')}</DialogTitle>
            </DialogHeader>
            <div className="flex items-center justify-center p-4 bg-slate-50 rounded-lg">
              {(() => {
                const mediaSrc = toMediaUrl(viewingImage.url);
                return <img 
                  src={`${mediaSrc}${mediaSrc.includes('?') ? '&' : '?'}v=${imageCacheBuster}`} 
                  alt={t(`admin.personaManager.emotions.${emotionKeyMap[viewingImage.emotion] || viewingImage.emotion}`)}
                  className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-lg"
                />;
              })()}
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setViewingImage(null)}>{t('common.close')}</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* 기본 이미지 재생성 확인 다이얼로그 */}
      <AlertDialog open={showBaseImageConfirm} onOpenChange={setShowBaseImageConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('admin.common.regenerate')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('admin.personaManager.deleteConfirm')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowBaseImageConfirm(false);
                generateBaseImage();
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              {t('admin.common.regenerate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 번역 관리 모달 */}
      <Dialog open={!!translatingPersona} onOpenChange={(open) => !open && setTranslatingPersona(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto" data-testid="persona-translation-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Languages className="h-5 w-5" />
              {t('admin.personaManager.translationManage', { mbti: translatingPersona?.mbti })}
            </DialogTitle>
          </DialogHeader>
          {translatingPersona && (
            <PersonaTranslationEditor
              personaId={translatingPersona.id}
              personaMbti={translatingPersona.mbti}
              personaTraits={translatingPersona.personality_traits || []}
              sourceData={{
                name: translatingPersona.mbti,
                mbti: translatingPersona.mbti,
                personality: {
                  traits: translatingPersona.personality_traits || [],
                  communicationStyle: translatingPersona.communication_style || '',
                  motivation: translatingPersona.motivation || '',
                  fears: translatingPersona.fears || [],
                },
                background: {
                  education: translatingPersona.background?.social?.preference || '',
                  previousExperience: translatingPersona.background?.social?.behavior || '',
                  majorProjects: translatingPersona.background?.hobbies || [],
                  expertise: translatingPersona.background?.personal_values || [],
                },
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
