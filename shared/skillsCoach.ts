export type Skill = {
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
