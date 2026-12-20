import { isConversationLanguage } from "@shared/conversationLanguage";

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
    language: isConversationLanguage(language) ? language : "ko",
    ...(scene !== undefined ? { scene } : {}),
    ...(sceneId !== undefined ? { sceneId } : {}),
  };
}
