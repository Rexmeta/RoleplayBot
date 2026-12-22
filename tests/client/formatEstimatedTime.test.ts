import { describe, expect, it } from "vitest";
import { formatEstimatedTime } from "../../client/src/lib/formatEstimatedTime";

describe("formatEstimatedTime", () => {
  it("formats Korean minute ranges in English", () => {
    expect(formatEstimatedTime("8분", "en")).toBe("8 min");
    expect(formatEstimatedTime("10~15분", "en")).toBe("10–15 min");
  });

  it("preserves the duration for non-English languages", () => {
    expect(formatEstimatedTime("8분", "ko")).toBe("8분");
    expect(formatEstimatedTime("8분", "ja")).toBe("8분");
  });

  it("uses the localized fallback when the duration is empty", () => {
    expect(formatEstimatedTime(undefined, "en", "15–20 min")).toBe("15–20 min");
  });
});
