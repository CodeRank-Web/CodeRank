import { describe, expect, it } from "vitest";
import { getQuestionDifficultyPoints } from "@/lib/questionPoints";
import { deriveRankTitle } from "@/lib/points";
import { calculateTaskPoints } from "@/lib/tasks";

describe("getQuestionDifficultyPoints", () => {
  it("maps Easy=5, Medium=10, Hard=15 case-insensitively", () => {
    expect(getQuestionDifficultyPoints("easy")).toBe(5);
    expect(getQuestionDifficultyPoints("EASY")).toBe(5);
    expect(getQuestionDifficultyPoints("medium")).toBe(10);
    expect(getQuestionDifficultyPoints("Hard")).toBe(15);
  });

  it("defaults unknown or missing difficulty to 10", () => {
    expect(getQuestionDifficultyPoints(undefined)).toBe(10);
    expect(getQuestionDifficultyPoints(null)).toBe(10);
    expect(getQuestionDifficultyPoints("custom")).toBe(10);
  });
});

describe("deriveRankTitle", () => {
  it("enforces both points and completed item thresholds across all 5 tiers", () => {
    expect(deriveRankTitle(0, 0)).toBe("Beginner");
    expect(deriveRankTitle(40, 1)).toBe("Beginner");
    expect(deriveRankTitle(40, 2)).toBe("Apprentice");
    expect(deriveRankTitle(100, 4)).toBe("Apprentice");
    expect(deriveRankTitle(100, 5)).toBe("Specialist");
    expect(deriveRankTitle(200, 9)).toBe("Specialist");
    expect(deriveRankTitle(200, 10)).toBe("Expert");
    expect(deriveRankTitle(300, 14)).toBe("Expert");
    expect(deriveRankTitle(300, 15)).toBe("Grandmaster");
  });
});

describe("late penalty calculation (calculateTaskPoints)", () => {
  it("awards full points with 0 penalty when submitted on or before due_at", () => {
    const due = "2026-12-22T12:00:00.000Z";
    const onTime = calculateTaskPoints(100, due, new Date("2026-12-22T12:00:00.000Z"));
    expect(onTime.delayMinutes).toBe(0);
    expect(onTime.penaltyPoints).toBe(0);
    expect(onTime.awardedPoints).toBe(100);

    const early = calculateTaskPoints(100, due, new Date("2026-12-22T11:30:00.000Z"));
    expect(early.penaltyPoints).toBe(0);
    expect(early.awardedPoints).toBe(100);
  });

  it("deducts 1 point per full 15 minutes late and floors at 0", () => {
    const due = "2026-12-22T12:00:00.000Z";
    expect(calculateTaskPoints(50, due, new Date("2026-12-22T12:14:00.000Z")).penaltyPoints).toBe(0);
    expect(calculateTaskPoints(50, due, new Date("2026-12-22T12:15:00.000Z")).penaltyPoints).toBe(1);

    const late45 = calculateTaskPoints(50, due, new Date("2026-12-22T12:45:00.000Z"));
    expect(late45.penaltyPoints).toBe(3);
    expect(late45.awardedPoints).toBe(47);

    const veryLate = calculateTaskPoints(10, due, new Date("2026-12-23T12:00:00.000Z"));
    expect(veryLate.awardedPoints).toBe(0);
  });
});
