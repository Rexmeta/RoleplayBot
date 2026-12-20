import { isConversationLanguage, type ConversationLanguage } from "@shared/conversationLanguage";

export function resolvePersonaChatLanguage(language: unknown): ConversationLanguage {
  const baseLanguage = typeof language === "string" ? language.split(/[-_]/)[0] : language;
  return isConversationLanguage(baseLanguage) ? baseLanguage : "ko";
}

type PersonaChatStartOptions = {
  mode: string;
  difficulty: number;
  language: unknown;
  scene?: unknown;
  sceneId?: string;
};

export function buildPersonaChatStartPayload({
  mode,
  difficulty,
  language,
  scene,
  sceneId,
}: PersonaChatStartOptions) {
  return {
    mode,
    difficulty,
    language: resolvePersonaChatLanguage(language),
    ...(scene !== undefined ? { scene } : {}),
    ...(sceneId !== undefined ? { sceneId } : {}),
  };
}
