/**
 * 대화 난이도 정책 관리
 * 
 * 4단계 대화 난이도에 따른 AI 프롬프트 지침 생성
 * - Level 1: 매우 쉬움/튜토리얼
 * - Level 2: 기본 난이도
 * - Level 3: 도전형
 * - Level 4: 고난도/실전형 (기본값)
 * 
 * DB에서 언어별 설정을 읽어오며, 캐시를 통해 성능 최적화
 * 저장 키: level_{N}_{lang}. 접미사 없는 level_{N}은 기존 한국어 설정 폴백.
 */

import { CONTENT_LOCALES, toContentLocale, type ContentLocale } from "../../shared/contentLocale";
import { DEFAULT_DIFFICULTY_SETTINGS } from "../data/difficultyDefaults";

export interface DifficultyGuidelines {
  level: number;
  name: string;
  description: string;
  responseLength: string;
  tone: string;
  pressure: string;
  feedback: string;
  constraints: string[];
}

type LevelSettings = Record<number, DifficultyGuidelines>;
type LocalizedSettings = Record<ContentLocale, LevelSettings>;

const CACHE_TTL_MS = 5 * 60 * 1000; // 5분 캐시
let difficultyCache: LocalizedSettings | null = null;
let cacheTimestamp = 0;
let loadGeneration = 0;

export const DIFFICULTY_CATEGORY = 'difficulty';
export const difficultySettingKey = (level: number, language: ContentLocale) => `level_${level}_${language}`;

/** 미등록 언어는 앱 기본 언어(한국어)로 폴백 */
function resolveLanguage(language: string | undefined): ContentLocale {
  return toContentLocale(language) ?? 'ko';
}

export function getDefaultDifficultySettings(language: ContentLocale = 'ko'): LevelSettings {
  return structuredClone(DEFAULT_DIFFICULTY_SETTINGS[language]);
}

/** 저장된 행을 언어별 설정으로 해석한다. 우선순위: 언어별 키 > (ko) 기존 키 > 내장 기본값 */
export function resolveDifficultySettings(
  rows: Array<{ key: string; value: string }>,
  language: ContentLocale,
): LevelSettings {
  const values = new Map(rows.map((row) => [row.key, row.value]));
  const result = getDefaultDifficultySettings(language);
  for (let level = 1; level <= 4; level++) {
    const keys = [difficultySettingKey(level, language), ...(language === 'ko' ? [`level_${level}`] : [])];
    for (const key of keys) {
      const value = values.get(key);
      if (!value) continue;
      try {
        const parsed = JSON.parse(value);
        if (parsed && typeof parsed === 'object') {
          result[level] = parsed as DifficultyGuidelines;
          break;
        }
      } catch (e) {
        console.warn(`Failed to parse difficulty setting ${key}:`, e);
      }
    }
  }
  return result;
}

/** DB에서 모든 언어의 설정을 다시 읽어 캐시를 교체한다. */
export async function refreshDifficultySettings(): Promise<void> {
  const generation = ++loadGeneration;
  try {
    // 동적 import로 순환 참조 방지
    const { storage } = await import('../storage');
    const rows = await storage.getSystemSettingsByCategory(DIFFICULTY_CATEGORY);
    if (generation !== loadGeneration) return;
    difficultyCache = Object.fromEntries(
      CONTENT_LOCALES.map((language) => [language, resolveDifficultySettings(rows, language)]),
    ) as LocalizedSettings;
    cacheTimestamp = Date.now();
  } catch (error) {
    console.error('Failed to load difficulty settings from DB:', error);
  }
}

/** 캐시 무효화 */
export function invalidateDifficultyCache(): void {
  loadGeneration++;
  difficultyCache = null;
  cacheTimestamp = 0;
}

/**
 * 난이도 레벨에 따른 대화 지침 반환 (동기: 만료 시 백그라운드 갱신, 캐시가 없으면 기본값)
 */
export function getDifficultyGuidelines(level: number = 4, language: string = 'ko'): DifficultyGuidelines {
  const locale = resolveLanguage(language);
  if (!difficultyCache || Date.now() - cacheTimestamp >= CACHE_TTL_MS) void refreshDifficultySettings();
  const settings = difficultyCache?.[locale] ?? getDefaultDifficultySettings(locale);
  return settings[level] || settings[4];
}

/**
 * 실시간 음성용 상세 지침 생성 (realtimeVoiceService에서 사용)
 */
export function getRealtimeVoiceGuidelines(level: number = 4, userLanguage: ContentLocale = 'ko'): string {
  const guide = getDifficultyGuidelines(level, userLanguage);

  const labels: Record<'ko' | 'en' | 'ja' | 'zh', {
    header: (lvl: number, name: string) => string;
    overview: string;
    conversationStyle: string;
    responseLength: string;
    tone: string;
    pressure: string;
    feedbackStyle: string;
    constraints: string;
  }> = {
    ko: {
      header: (lvl, name) => `# 🎭 대화 난이도 설정: Level ${lvl} - ${name}`,
      overview: '## 📊 난이도 개요',
      conversationStyle: '## 💬 대화 방식',
      responseLength: '응답 길이',
      tone: '말투/톤',
      pressure: '압박감',
      feedbackStyle: '## 🎯 피드백 방식',
      constraints: '## ⚠️ 필수 제약사항',
    },
    en: {
      header: (lvl, name) => `# 🎭 Conversation Difficulty: Level ${lvl} - ${name}`,
      overview: '## 📊 Difficulty Overview',
      conversationStyle: '## 💬 Conversation Style',
      responseLength: 'Response length',
      tone: 'Tone/manner',
      pressure: 'Pressure level',
      feedbackStyle: '## 🎯 Feedback Style',
      constraints: '## ⚠️ Required Constraints',
    },
    ja: {
      header: (lvl, name) => `# 🎭 会話難易度設定: Level ${lvl} - ${name}`,
      overview: '## 📊 難易度概要',
      conversationStyle: '## 💬 会話スタイル',
      responseLength: '応答の長さ',
      tone: '口調/トーン',
      pressure: 'プレッシャー',
      feedbackStyle: '## 🎯 フィードバックスタイル',
      constraints: '## ⚠️ 必須制約事項',
    },
    zh: {
      header: (lvl, name) => `# 🎭 对话难度设置：Level ${lvl} - ${name}`,
      overview: '## 📊 难度概要',
      conversationStyle: '## 💬 对话方式',
      responseLength: '回复长度',
      tone: '语气/口吻',
      pressure: '压力感',
      feedbackStyle: '## 🎯 反馈方式',
      constraints: '## ⚠️ 必须约束事项',
    },
  };

  const L = labels[userLanguage];

  const sections = [
    L.header(guide.level, guide.name),
    ``,
    L.overview,
    guide.description,
    ``,
    L.conversationStyle,
    `- **${L.responseLength}**: ${guide.responseLength}`,
    `- **${L.tone}**: ${guide.tone}`,
    `- **${L.pressure}**: ${guide.pressure}`,
    ``,
    L.feedbackStyle,
    guide.feedback,
    ``,
    L.constraints,
    ...guide.constraints.map(c => `- ${c}`),
    ``
  ];

  return sections.join('\n');
}

const TEXT_MODE_LABELS: Record<ContentLocale, { title: string; length: string; tone: string; pressure: string; constraints: string }> = {
  ko: { title: '대화 난이도', length: '응답 길이', tone: '말투', pressure: '압박감', constraints: '제약사항' },
  en: { title: 'Conversation difficulty', length: 'Response length', tone: 'Tone', pressure: 'Pressure', constraints: 'Constraints' },
  ja: { title: '会話難易度', length: '応答の長さ', tone: '口調', pressure: 'プレッシャー', constraints: '制約事項' },
  zh: { title: '对话难度', length: '回复长度', tone: '语气', pressure: '压力感', constraints: '约束事项' },
};

/**
 * 텍스트/TTS용 간결한 지침 생성 (optimizedGeminiProvider에서 사용)
 */
export function getTextModeGuidelines(level: number = 4, language: string = 'ko'): string {
  const guide = getDifficultyGuidelines(level, language);
  const L = TEXT_MODE_LABELS[resolveLanguage(language)];

  const sections = [
    `[${L.title}: Level ${guide.level} - ${guide.name}]`,
    `${L.length}: ${guide.responseLength}`,
    `${L.tone}: ${guide.tone}`,
    `${L.pressure}: ${guide.pressure}`,
    `${L.constraints}: ${guide.constraints.slice(0, 3).join(', ')}`
  ];

  return sections.join('\n');
}

/**
 * 소프트 마감 유도 메시지 반환
 * 현재 턴 수가 목표 턴 수의 80%에 도달하면 AI에게 대화 마무리 유도 지시를 반환
 *
 * @param currentUserTurns 현재까지의 사용자 발화 턴 수
 * @param targetTurns 목표 턴 수
 * @param language 대화 언어
 * @returns 마무리 유도 지시 문자열, 또는 null (아직 마감 시점 아님)
 */
export function getSoftClosingInstruction(
  currentUserTurns: number,
  targetTurns: number,
  language: string = 'ko'
): string | null {
  const threshold = Math.ceil(targetTurns * 0.8);
  if (currentUserTurns < threshold) return null;

  const instructions: Record<string, string> = {
    ko: '대화가 마무리 단계에 접어들었습니다. 자연스럽게 대화를 마무리하는 방향으로 이끌어 주세요. 예: 핵심 합의사항을 정리하거나, 마지막 의견을 정중히 구하는 방식으로 대화를 마무리하세요.',
    en: 'The conversation is approaching its conclusion. Naturally guide the conversation toward a close. For example, summarize the key agreements or politely ask for a final opinion to wrap up.',
    ja: '会話がまとめの段階に入りました。自然に会話を締めくくる方向に導いてください。例：主要な合意事項を整理したり、最後の意見を丁寧に求めたりして会話をまとめてください。',
    zh: '对话已进入收尾阶段。请自然地引导对话走向结束。例如：整理核心达成的共识，或礼貌地征求最后意见，以结束对话。',
  };

  return instructions[language] || instructions['ko'];
}

/**
 * 난이도 레벨 검증 (1-4 범위)
 * 기본값: 4 (최고 난이도) - 사용자가 난이도를 선택하지 않은 경우 적용
 */
export function validateDifficultyLevel(level: number | undefined): number {
  if (level === undefined || level === null) {
    return 4; // 기본값: 최고 난이도
  }
  
  const numLevel = Number(level);
  if (isNaN(numLevel) || numLevel < 1 || numLevel > 4) {
    console.warn(`Invalid difficulty level: ${level}, using default 4`);
    return 4;
  }
  
  return Math.floor(numLevel);
}
