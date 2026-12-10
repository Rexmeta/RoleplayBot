export const GUEST_MESSAGE_MAX_LENGTH = 1000;

export interface GuestScenario {
  id: string;
  title: string;
  description: string;
  situation: string;
  partner: { name: string; role: string };
  /** 라이브 아바타를 쓸 수 있는 시나리오인지(시나리오 정책 허용 + 배역 아바타 설정). 음성은 모든 체험 시나리오에서 가능하다. */
  liveAvatar?: boolean;
}

export interface GuestProfile {
  name: string;
  organization: string;
  contact: string;
  consent: true;
}

/** 방문자 전용 대화. 토큰은 이 대화 하나에만 쓸 수 있다. */
export interface GuestTrialView {
  scenarioId: string;
  personaId: string;
  personaRunId: string;
  token: string;
  ended: boolean;
}

export const GUEST_PROFILE_LIMITS = { name: 40, organization: 60, contact: 100 } as const;

export interface GuestMessage {
  sender: "user" | "ai";
  message: string;
  timestamp: string;
}

export interface GuestProgress {
  scenario: GuestScenario;
  messages: GuestMessage[];
  turns: number;
  turnLimit: number;
}

export interface GuestDemoView {
  scenarios: GuestScenario[];
  progress: GuestProgress | null;
  trial?: GuestTrialView | null;
}
