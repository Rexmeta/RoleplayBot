import { describe, it, expect } from "vitest";
import { parseQuickFeedback } from "../../server/services/quickFeedback";

describe("parseQuickFeedback", () => {
  it("점수는 0~100 정수로 보정하고 코멘트를 돌려준다", () => {
    expect(parseQuickFeedback('```json\n{"overallScore": 87.6, "summary": "좋았습니다."}\n```'))
      .toEqual({ overallScore: 88, summary: "좋았습니다." });
    expect(parseQuickFeedback('{"overallScore": 140, "summary": "a"}').overallScore).toBe(100);
  });
  it("형식이 틀리면 조용히 넘기지 않고 실패한다", () => {
    expect(() => parseQuickFeedback("no json")).toThrow("quick_feedback_unparseable");
    expect(() => parseQuickFeedback('{"overallScore": "x", "summary": ""}')).toThrow("quick_feedback_invalid");
  });
});
