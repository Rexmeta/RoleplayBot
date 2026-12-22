import { describe, expect, it } from "vitest";
import { formatEstimatedTime } from "../../client/src/lib/formatEstimatedTime";

describe("formatEstimatedTime", () => {
  it("formats Korean minute ranges in English", () => {
    expect(formatEstimatedTime("8분", "en")).toBe("8 min");
    expect(formatEstimatedTime("10~15분", "en")).toBe("10–15 min");
  });

  it("formats Korean durations for ko, ja, and zh", () => {
    expect(formatEstimatedTime("8분", "ko")).toBe("8분");
    expect(formatEstimatedTime("8분", "ja")).toBe("8分");
    expect(formatEstimatedTime("1시간", "ja")).toBe("1時間");
    expect(formatEstimatedTime("8분", "zh")).toBe("8分钟");
    expect(formatEstimatedTime("1시간", "zh")).toBe("1小时");
  });

  it("uses the localized fallback when the duration is empty", () => {
    expect(formatEstimatedTime(undefined, "en", "15–20 min")).toBe("15–20 min");
  });
});
