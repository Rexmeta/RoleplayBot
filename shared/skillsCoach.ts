export type Skill = {
  job?: string;
  grade?: string;
  competency?: string;
  frameworkVersion?: number;
  practice?: string;
  key: string;
  name: string;
  goal: string;
  example: string;
  target: number;
  weight: number;
};
export type Observation = Skill & {
  score: number;
  max: number;
  advice: string;
  scene?: { index: number; cue: string; original: string; quote: string };
};
export type CoachCardData = {
  revision: string;
  skills: Observation[];
  history: { key: string; answer: string; reply: string; hinted: boolean }[];
};
export type SkillHistory = Skill & {
  title: string;
  version: number | null;
  observations: { runId: string; date: string; score: number; max: number }[];
};

export type TaskKind = "review" | "transfer";
export type CoachVerdict = {
  status: "met" | "practice" | "uncertain";
  quote: string;
  feedback: string;
};
export type TaskSummary = {
  id: string;
  kind: TaskKind;
  dueAt: string;
  state: "scheduled" | "ready" | "pending" | "complete" | "retry";
};
export type TaskDetail = TaskSummary & {
  cue: string;
  hint?: string;
  answer?: string;
  result?: CoachVerdict;
  reflection?: TransferReflection;
};

// Only returned to the owner after the independent transfer answer is locked and graded.
export type TransferReflection = {
  name: string;
  goal: string;
  cue: string;
  original: string;
  quote: string;
  rehearsal: string;
  hinted: boolean;
};
