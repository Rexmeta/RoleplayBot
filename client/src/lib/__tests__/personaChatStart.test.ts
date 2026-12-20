import { describe, expect, it } from "vitest";
import { buildPersonaChatStartPayload } from "../personaChatStart";

describe("buildPersonaChatStartPayload", () => {
  it("sends the selected page language with a dialog-started chat", () => {
    expect(buildPersonaChatStartPayload({
      mode: "text",
      difficulty: 2,
      language: "ja",
      scene: null,
    })).toEqual({
      mode: "text",
      difficulty: 2,
      language: "ja",
      scene: null,
    });
  });

  it("includes the selected page language for scene-link auto-starts", () => {
    expect(buildPersonaChatStartPayload({
      mode: "realtime_voice",
      difficulty: 3,
      language: "en",
      sceneId: "scene-1",
    })).toEqual({
      mode: "realtime_voice",
      difficulty: 3,
      language: "en",
      sceneId: "scene-1",
    });
  });

  it("falls back to Korean for an unsupported page language", () => {
    expect(buildPersonaChatStartPayload({
      mode: "text",
      difficulty: 2,
      language: "en-US",
    }).language).toBe("ko");
  });
});
