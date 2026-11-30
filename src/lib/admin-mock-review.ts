import type { AdminJsonValue, AdminMockRow } from "@/lib/admin-types";
import { handoffFromStoredMockAnswers } from "@/lib/mock-exam-analytics";
import { isCustomExamId } from "@/config/custom-mock-builder";

export type AdminMockKind = "all" | "mock" | "builder";

export function matchesAdminMockKind(examId: string, kind: AdminMockKind): boolean {
  return kind === "all" || (isCustomExamId(examId) ? kind === "builder" : kind === "mock");
}

export function enrichMockAnswersForReview(row: Record<string, unknown>): AdminJsonValue | null {
  const raw = row['answers'];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const answers = { ...(raw as Record<string, unknown>) };
  const progress = row['progress'];
  if ((!answers['timeByQuestion'] || typeof answers['timeByQuestion'] !== "object") &&
      progress && typeof progress === "object" && !Array.isArray(progress)) {
    const times = (progress as Record<string, unknown>)['timeByQuestion'];
    if (times && typeof times === "object" && !Array.isArray(times)) answers['timeByQuestion'] = times;
  }
  if (!answers['flagged'] && row['flags'] && typeof row['flags'] === "object") {
    answers['flagged'] = row['flags'];
  }
  return answers as AdminJsonValue;
}

export function mapAdminMockRow(row: Record<string, unknown>): AdminMockRow {
  const pointsEarned = Number(row['points_earned'] ?? 0);
  const pointsTotal = Number(row['points_total'] ?? 0);
  const secondsTaken = row['seconds_taken'] != null ? Number(row['seconds_taken']) : null;
  const timed = Boolean(row['timed']);
  const answers = enrichMockAnswersForReview(row);
  return {
    id: String(row['id']), examId: String(row['exam_id']), examTitle: String(row['exam_title']),
    status: String(row['status'] ?? "submitted"), pointsEarned, pointsTotal,
    perSubject: (row['per_subject'] ?? {}) as Record<string, number>, secondsTaken, timed,
    startedAt: row['started_at'] != null ? String(row['started_at']) : null,
    completedAt: row['completed_at'] != null ? String(row['completed_at']) : null,
    scorePct: pointsTotal > 0 ? Math.round(pointsEarned / pointsTotal * 1000) / 10 : null,
    hasReview: Boolean(handoffFromStoredMockAnswers(answers, { timed, secondsTaken })), answers,
  };
}