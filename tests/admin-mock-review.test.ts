import { describe, expect, test } from "bun:test";
import { enrichMockAnswersForReview, mapAdminMockRow, matchesAdminMockKind } from "../src/lib/admin-mock-review";
import { buildExamAnalytics, handoffFromStoredMockAnswers } from "../src/lib/mock-exam-analytics";
import type { ExamQuestion } from "../src/lib/mock-exams";

const question: ExamQuestion = {
  id: "q1", index: 1, subject: "math", stem: "Saved paper", maxPoints: 2,
  statements: [true, false, true, false, false].map((isTrue, i) => ({
    id: `s${i}`, text: `Statement ${i}`, isTrue, explanation: "Saved explanation",
  })),
};
const marks = { q1: [true, false, true, false, false] };

describe("admin detailed student analysis", () => {
  test("mock and builder filters include both tracks and all attempts", () => {
    expect(matchesAdminMockKind("mock-1", "mock")).toBe(true);
    expect(matchesAdminMockKind("wiso-mock-7", "mock")).toBe(true);
    expect(matchesAdminMockKind("custom-123", "builder")).toBe(true);
    expect(matchesAdminMockKind("custom-123", "mock")).toBe(false);
    expect(matchesAdminMockKind("mock-1", "builder")).toBe(false);
    expect(matchesAdminMockKind("custom-123", "all")).toBe(true);
  });

  test("admin has the same scores, answers, question times and flags as the student", () => {
    const row = mapAdminMockRow({ id: "attempt", user_id: "student", exam_id: "custom-123",
      exam_title: "Custom paper", status: "submitted", points_earned: 2, points_total: 2,
      seconds_taken: 45, timed: true, answers: { marks, questions: [question], track: "bbe" },
      progress: { timeByQuestion: { q1: 45 } }, flags: { q1: true },
    });
    const admin = buildExamAnalytics([question], handoffFromStoredMockAnswers(row.answers, { timed: row.timed, secondsTaken: row.secondsTaken }));
    const student = buildExamAnalytics([question], { answers: marks, timed: true, secondsTaken: 45, timeByQuestion: { q1: 45 }, flagged: ["q1"] });
    expect(admin).toEqual(student);
    expect(admin.pct).toBe(100);
    expect(admin.tasks[0]?.seconds).toBe(45);
    expect(admin.tasks[0]?.flagged).toBe(true);
    expect(row.hasReview).toBe(true);
    expect((row.answers as { questions: unknown }).questions).toEqual([question]);
  });

  test("saved timing takes priority over progress backups", () => {
    const answers = enrichMockAnswersForReview({ answers: { marks, timeByQuestion: { q1: 70 }, flagged: [] }, progress: { timeByQuestion: { q1: 10 } }, flags: { q1: true } });
    const handoff = handoffFromStoredMockAnswers(answers, { timed: false, secondsTaken: 70 });
    expect(handoff?.timeByQuestion?.['q1']).toBe(70);
    expect(handoff?.flagged).toEqual([]);
  });

  test("historical score-only attempts do not invent student answers", () => {
    const row = mapAdminMockRow({ id: "old", exam_id: "mock-1", answers: { correct_count: 4, statement_count: 5 }, points_earned: 1, points_total: 2 });
    expect(row.hasReview).toBe(false);
    expect(row.scorePct).toBe(50);
  });
});