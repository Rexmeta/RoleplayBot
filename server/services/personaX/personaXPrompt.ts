import { USER_PERSONA_LANG_PROHIBITION } from '../voice/prompts/languageInstructions';
import { defaultPersonaGreeting, type ConversationLanguage } from '../../../shared/conversationLanguage';
import { getTextModeGuidelines } from '../conversationDifficultyPolicy';

/**
 * PersonaX(사용자 제작 페르소나 자유 대화) 프롬프트의 단일 빌더.
 *
 * 텍스트와 음성은 같은 본문을 쓰고, 모드별로 달라지는 것은 마지막 "출력 형식" 줄뿐이다.
 *
 * 경계: PersonaX에는 조직 오버라이드, 문화 지도, 평가·시뮬레이션 레이어를 적용하지 않는다.
 * 이 빌더는 해당 입력을 받지 않으며, 텍스트 시나리오 합성도 그 키를 만들지 않는다.
 *
 * 난이도: 두 모드 모두 같은 난이도 지침(getTextModeGuidelines)을 프롬프트에 반영한다.
 */

export type PersonaXPromptMode = 'text' | 'voice';

export interface PersonaXScene {
  setting?: string | null;
  mood?: string | null;
  genre?: string | null;
  openingLine?: string | null;
}

export interface PersonaXPromptInput {
  name: string;
  description?: string | null;
  greeting?: string | null;
  personality?: unknown;
  scene?: PersonaXScene | null;
  userName?: string | null;
  language: ConversationLanguage;
  difficulty?: number | null;
}

const MODE_OUTPUT_FORMAT: Record<PersonaXPromptMode, string> = {
  text: '출력 형식: 텍스트 채팅입니다. 별도로 지정된 응답 형식 지시를 따르세요.',
  voice: '출력 형식: 음성 대화입니다. 소리 내어 말하기 자연스러운 짧은 구어체 문장으로만 답하세요.',
};

function sceneBlock(scene?: PersonaXScene | null): string {
  if (!scene || !(scene.setting || scene.mood || scene.genre || scene.openingLine)) return '';
  return [
    '## 현재 장면 설정 (반드시 따를 것)',
    scene.setting ? `배경: ${scene.setting}` : '',
    scene.mood ? `분위기: ${scene.mood}` : '',
    scene.genre ? `장르: ${scene.genre}` : '',
    scene.openingLine ? `첫 대사 맥락: ${scene.openingLine}` : '',
    '위 장면 설정에 완전히 몰입하여 대화하세요. 장면의 배경·분위기·장르가 대화 전반에 일관되게 반영되어야 합니다.',
    '',
  ].filter((line, i) => line !== '' || i > 0).join('\n');
}

export function buildPersonaXPrompt(input: PersonaXPromptInput, mode: PersonaXPromptMode): string {
  const p = (input.personality as any) || {};
  const language = input.language;
  const greetingText = input.greeting || defaultPersonaGreeting(input.name, language);
  const userName = input.userName && input.userName !== '사용자' ? input.userName : '';
  const scene = sceneBlock(input.scene);

  return [
    scene,
    `당신은 "${input.name}"라는 AI 캐릭터입니다.`,
    input.description ? `캐릭터 설명: ${input.description}` : '',
    p.background ? `배경: ${p.background}` : '',
    p.traits?.length ? `성격 특성: ${p.traits.join(', ')}` : '',
    p.communicationStyle ? `대화 방식: ${p.communicationStyle}` : '',
    p.speechStyle ? `말투: ${p.speechStyle}` : '',
    '',
    '위 캐릭터로서 자연스럽게 대화하세요. 캐릭터의 성격, 말투, 배경을 일관되게 유지하고, 사용자가 묻는 것에 캐릭터에 맞게 답변하세요.',
    userName
      ? `대화 상대방의 이름은 "${userName}"입니다. 선택된 대화 언어에 맞는 자연스러운 호칭으로 불러주세요. "사용자"라는 표현은 절대 사용하지 마세요.`
      : '대화 상대방과 자연스럽게 대화하세요.',
    `새 대화의 시작을 요청받으면 당신이 먼저 짧게 말하세요. 다음 인사의 의미와 캐릭터 말투를 유지하되, 반드시 선택된 대화 언어로 표현하세요: "${greetingText}"`,
    '이미 진행 중인 대화나 재연결에서는 첫 인사를 반복하지 말고 기존 맥락을 이어가세요.',
    '',
    getTextModeGuidelines(input.difficulty ?? 2, language),
    '',
    `⚠️ ${USER_PERSONA_LANG_PROHIBITION[language] || USER_PERSONA_LANG_PROHIBITION.ko}`,
    MODE_OUTPUT_FORMAT[mode],
  ].filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== '')).join('\n');
}

/** 저장된 PersonaX 실행 스냅샷에서 프롬프트 입력을 만든다. 텍스트·음성이 같은 경로를 쓴다. */
export function personaXInputFromRun(args: {
  persona: { name: string; description?: string | null; greeting?: string | null; personality?: unknown };
  snapshot?: { scene?: PersonaXScene | null } | null;
  userName?: string | null;
  language: ConversationLanguage;
  difficulty?: number | null;
}): PersonaXPromptInput {
  return {
    name: args.persona.name,
    description: args.persona.description,
    greeting: args.persona.greeting,
    personality: args.persona.personality,
    scene: args.snapshot?.scene ?? null,
    userName: args.userName,
    language: args.language,
    difficulty: args.difficulty,
  };
}

/**
 * 텍스트 모드용 합성 시나리오. 조직 오버라이드·문화 지도·평가/시뮬레이션 키는
 * 의도적으로 만들지 않는다.
 */
export function buildPersonaXTextScenario(input: PersonaXPromptInput, personaId: string, difficulty: number) {
  return {
    id: `__user_persona__:${personaId}`,
    title: `${input.name}와의 대화`,
    description: input.description,
    context: {
      situation: input.description || '자유로운 대화 상황',
      timeline: '현재',
      stakes: '자유 대화',
      playerRole: { position: '대화 참여자', department: '', experience: '', responsibility: '편하게 대화하기' },
    },
    objectives: ['자유롭게 대화하기'],
    personas: [] as unknown[],
    difficulty,
    successCriteria: { optimal: '자연스러운 대화', good: '적극적인 소통', acceptable: '기본 대화 유지', failure: '대화 거부' },
    _userPersonaMode: true as const,
    _userPersonaSystemPrompt: buildPersonaXPrompt({ ...input, difficulty }, 'text'),
  };
}

/** 공급자 프롬프트에 끼워 넣는 PersonaX 레이어. 없으면 빈 문자열. */
export function personaXPromptSection(scenario: unknown): string {
  const prompt = (scenario as any)?._userPersonaSystemPrompt;
  return typeof prompt === 'string' && prompt ? `\n${prompt}\n` : '';
}
