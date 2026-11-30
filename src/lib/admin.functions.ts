import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { csvEscape } from "@/lib/csv";
import { requireAdmin } from "@/lib/require-admin.server";
import {
  attachPaymentsToRows,
  buildAdminUserRow,
  fetchPaymentsByUserIds,
  fetchUserBundle,
  isAtRisk,
} from "@/lib/admin-stats.server";
import { resolveAdminCountry } from "@/lib/countries";
import type {
  AdminCohortStats,
  AdminJsonValue,
  AdminListUsersResult,
  AdminTimelineResult,
  AdminUserDetail,
} from "@/lib/admin-types";
import { DEMO_PRACTICE_ENROLLMENT, demoEnrollmentInsert, usersMissingDemoEnrollment } from "@/lib/demo-enrollment";

const ListUsersInput = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(50),
  search: z.string().optional(),
  sortBy: z
    .enum(["registered", "lastSeen", "name", "tasksPassed", "mockBest"])
    .default("registered"),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
});

const UserIdInput = z.object({
  userId: z.string().uuid(),
});

const AdminCustomMockInput = z.object({
  userId: z.string().uuid(),
  examId: z.string().min(1),
});

const AdminMockAttemptInput = z.object({
  userId: z.string().uuid(),
  attemptId: z.string().uuid(),
});

const TimelineInput = z.object({
  userId: z.string().uuid(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(200).default(50),
  eventType: z.string().optional(),
});

type AdminDb = Awaited<
  typeof import("@/integrations/supabase/client.server")
>["supabaseAdmin"];

type AuthUserMeta = { id: string; email: string; created_at: string; phone?: string | null };

/**
 * Every account gets the Demo Practice Package at registration.
 * Repairs people who signed up while the trigger only granted it after a task.
 */
async function ensureDemoEnrollmentOnSignup(
  db: AdminDb,
  users: { userId: string; createdAt: string }[],
): Promise<void> {
  if (users.length === 0) return;
  const enrolled: string[] = [];
  for (let i = 0; i < users.length; i += 200) {
    const ids = users.slice(i, i + 200).map((user) => user.userId);
    const { data, error } = await db
      .from("enrollments")
      .select("user_id")
      .eq("product_slug", DEMO_PRACTICE_ENROLLMENT.product_slug)
      .in("user_id", ids);
    if (error) {
      console.error("ensureDemoEnrollmentOnSignup", error);
      return;
    }
    for (const row of data ?? []) enrolled.push(row.user_id);
  }

  const missing = usersMissingDemoEnrollment(users, enrolled);
  if (missing.length === 0) return;

  for (let i = 0; i < missing.length; i += 200) {
    const batch = missing.slice(i, i + 200);
    const { error } = await db.from("enrollments").upsert(
      batch.map((user) => demoEnrollmentInsert(user.userId, user.createdAt)),
      { onConflict: "user_id,product_slug", ignoreDuplicates: true },
    );
    if (error) console.error("ensureDemoEnrollmentOnSignup", error);
  }
}

const RPC_MISSING_HINT =
  "В Supabase нет функции admin_list_users. Выполните SQL из supabase/migrations/20260825010000_admin_emails_and_list_users.sql в SQL Editor, либо добавьте SUPABASE_SERVICE_ROLE_KEY в Lovable Cloud / .env.";

async function listAllAuthUsers(db: AdminDb, useServiceRole: boolean): Promise<AuthUserMeta[]> {
  if (useServiceRole) {
    const users: AuthUserMeta[] = [];
    let page = 1;
    const perPage = 200;
    for (;;) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage });
      if (error) throw error;
      for (const u of data.users) {
        if (!u.email) continue;
        const meta = u.user_metadata ?? {};
        const phone =
          typeof meta.phone === "string" && meta.phone.trim() ? meta.phone.trim() : null;
        users.push({ id: u.id, email: u.email, created_at: u.created_at, phone });
      }
      if (data.users.length < perPage) break;
      page += 1;
      if (page > 50) break;
    }
    return users;
  }

  const { data, error } = await db.rpc("admin_list_users");
  if (error) {
    const message = error.message ?? "admin_list_users failed";
    if (
      !/permission denied/i.test(message) &&
      /could not find|schema cache|does not exist/i.test(message)
    ) {
      throw new Error(RPC_MISSING_HINT);
    }
    throw new Error(message);
  }

  return (data ?? [])
    .filter((u): u is typeof u & { email: string } => Boolean(u.email))
    .map((u) => ({
      id: u.user_id,
      email: u.email,
      created_at: u.registered_at,
      phone: null,
    }));
}

async function resolveAuthUser(
  db: AdminDb,
  userId: string,
  useServiceRole: boolean,
): Promise<AuthUserMeta> {
  if (useServiceRole) {
    const { data: authUser, error } = await db.auth.admin.getUserById(userId);
    if (error || !authUser.user?.email) throw new Error("User not found");
    const meta = authUser.user.user_metadata ?? {};
    const phone =
      typeof meta.phone === "string" && meta.phone.trim() ? meta.phone.trim() : null;
    return {
      id: authUser.user.id,
      email: authUser.user.email,
      created_at: authUser.user.created_at,
      phone,
    };
  }

  const users = await listAllAuthUsers(db, false);
  const match = users.find((u) => u.id === userId);
  if (!match) throw new Error("User not found");
  return match;
}

export const adminGetCohortStats = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async ({ context }): Promise<AdminCohortStats> => {
    const db = context.supabaseAdmin;
    const authUsers = await listAllAuthUsers(db, Boolean(context.adminUsesServiceRole));

    const now = Date.now();
    const day = 86_400_000;
    const presenceRes = await db.from("user_presence").select("user_id, last_seen_at");
    const presenceMap = new Map(
      (presenceRes.error ? [] : (presenceRes.data ?? [])).map((p) => [p.user_id, p.last_seen_at]),
    );

    let dau = 0;
    let wau = 0;
    let mau = 0;
    for (const u of authUsers) {
      const seen = presenceMap.get(u.id);
      if (!seen) continue;
      const t = new Date(seen).getTime();
      if (now - t <= day) dau += 1;
      if (now - t <= 7 * day) wau += 1;
      if (now - t <= 30 * day) mau += 1;
    }

    const enrollRes = await db.from("enrollments").select("tier");
    const enrollmentsByTier: Record<string, number> = {};
    for (const e of enrollRes.data ?? []) {
      enrollmentsByTier[e.tier] = (enrollmentsByTier[e.tier] ?? 0) + 1;
    }

    const taskCountRes = await db.from("task_attempts").select("id", { count: "exact", head: true });
    const mockRes = await db
      .from("mock_attempts")
      .select("points_earned, points_total, status")
      .or("status.eq.submitted,status.is.null");

    let scoreSum = 0;
    let scoreCount = 0;
    for (const m of mockRes.data ?? []) {
      const total = Number(m.points_total);
      if (total <= 0) continue;
      scoreSum += (Number(m.points_earned) / total) * 100;
      scoreCount += 1;
    }

    const profilesRes = await db.from("profiles").select("user_id, display_name, signup_country");
    const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.user_id, p]));

    const userRows = await Promise.all(
      authUsers.map((u) =>
        buildAdminUserRow(
          db,
          u.id,
          u.email,
          u.created_at,
          profileMap.get(u.id)?.display_name ?? null,
          profileMap.get(u.id)?.signup_country ?? null,
          u.phone ?? null,
        ),
      ),
    );

    return {
      totalUsers: authUsers.length,
      dau,
      wau,
      mau,
      enrollmentsByTier,
      totalTaskAttempts: taskCountRes.count ?? 0,
      totalMockSubmissions: mockRes.data?.length ?? 0,
      averageMockScorePct: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
      atRiskUsers: userRows.filter(isAtRisk).slice(0, 20),
    };
  });

export const adminListUsers = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d: unknown) => ListUsersInput.parse(d))
  .handler(async ({ context, data }): Promise<AdminListUsersResult> => {
    const db = context.supabaseAdmin;
    let authUsers: AuthUserMeta[];
    try {
      authUsers = await listAllAuthUsers(db, Boolean(context.adminUsesServiceRole));
    } catch (err) {
      const hint = err instanceof Error ? err.message : String(err);
      return {
        users: [],
        total: 0,
        page: data.page,
        pageSize: data.pageSize,
        source: "empty",
        hint,
      };
    }

    if (context.adminUsesServiceRole) {
      await ensureDemoEnrollmentOnSignup(
        db,
        authUsers.map((u) => ({ userId: u.id, createdAt: u.created_at })),
      );
    }

    const profilesRes = await db.from("profiles").select("user_id, display_name, signup_country");
    const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.user_id, p]));

    let rows = await Promise.all(
      authUsers.map((u) =>
        buildAdminUserRow(
          db,
          u.id,
          u.email,
          u.created_at,
          profileMap.get(u.id)?.display_name ?? null,
          profileMap.get(u.id)?.signup_country ?? null,
          u.phone ?? null,
        ),
      ),
    );

    const q = data.search?.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (r) =>
          r.email.toLowerCase().includes(q) ||
          r.displayName.toLowerCase().includes(q) ||
          r.userId.includes(q),
      );
    }

    const dir = data.sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      switch (data.sortBy) {
        case "name":
          return a.displayName.localeCompare(b.displayName) * dir;
        case "lastSeen":
          return (
            ((a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0) -
              (b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0)) *
            dir
          );
        case "tasksPassed":
          return (a.tasksPassed - b.tasksPassed) * dir;
        case "mockBest":
          return ((a.mockBestPct ?? -1) - (b.mockBestPct ?? -1)) * dir;
        default:
          return (
            (new Date(a.registeredAt).getTime() - new Date(b.registeredAt).getTime()) * dir
          );
      }
    });

    const total = rows.length;
    const start = (data.page - 1) * data.pageSize;
    const pageRows = rows.slice(start, start + data.pageSize);
    const paymentsByUser = await fetchPaymentsByUserIds(
      db,
      pageRows.map((u) => u.userId),
    );
    const users = attachPaymentsToRows(pageRows, paymentsByUser).map((row) => ({
      ...row,
      country:
        row.country ??
        resolveAdminCountry({
          payerCountryName:
            row.payments.find((p) => p.status === "success" && p.payerCountryName)
              ?.payerCountryName ?? null,
        }),
    }));

    return {
      users,
      total,
      page: data.page,
      pageSize: data.pageSize,
      source: total > 0 ? "supabase_live" : "empty",
      hint:
        total === 0 && !context.adminUsesServiceRole
          ? "Нет аккаунтов (или нет доступа к admin_list_users). Проверьте миграцию admin_emails_and_list_users.sql."
          : undefined,
    };
  });

export const adminGetUserDetail = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d: unknown) => UserIdInput.parse(d))
  .handler(async ({ context, data }): Promise<AdminUserDetail> => {
    const db = context.supabaseAdmin;
    const authUser = await resolveAuthUser(db, data.userId, Boolean(context.adminUsesServiceRole));
    if (context.adminUsesServiceRole) {
      await ensureDemoEnrollmentOnSignup(db, [
        { userId: authUser.id, createdAt: authUser.created_at },
      ]);
    }
    return fetchUserBundle(
      db,
      data.userId,
      authUser.email,
      authUser.created_at,
      authUser.phone ?? null,
    );
  });

/** Load another user's Custom Mock Builder paper for admin answer review. */
export const adminGetMockAttempt = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d: unknown) => AdminMockAttemptInput.parse(d))
  .handler(async ({ context, data }) => {
    const { mapAdminMockRow } = await import("@/lib/admin-mock-review");
    const { data: row, error } = await context.supabaseAdmin
      .from("mock_attempts").select("*")
      .eq("id", data.attemptId).eq("user_id", data.userId).maybeSingle();
    if (error) throw new Error("Could not load this student's exam attempt.");
    if (!row) throw new Error("This exam attempt is no longer available.");
    return mapAdminMockRow(row as Record<string, unknown>);
  });

/** Load another user's Custom Mock Builder paper for admin answer review. */
export const adminGetCustomMockPaper = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d: unknown) => AdminCustomMockInput.parse(d))
  .handler(async ({ context, data }) => {
    const { parseCustomMockId } = await import("@/config/custom-mock-builder");
    const { isWisoCustomMockDbSubject } = await import("@/config/wiso-custom-mock-builder");
    const { summaryFromCustomMock } = await import("@/lib/mock-exams");
    const id = parseCustomMockId(data.examId);
    if (!id) return null;

    const { data: row, error } = await context.supabaseAdmin
      .from("custom_mocks")
      .select(
        "id, user_id, subject, title, chapters, question_count, duration_minutes, points_total, questions, created_at",
      )
      .eq("id", id)
      .eq("user_id", data.userId)
      .maybeSingle();

    if (error) {
      console.error("adminGetCustomMockPaper", error);
      return null;
    }
    if (!row || !Array.isArray(row.questions) || row.questions.length === 0) return null;

    const customRow = {
      id: row.id,
      user_id: row.user_id,
      subject: row.subject,
      title: row.title,
      chapters: row.chapters ?? [],
      question_count: row.question_count,
      duration_minutes: row.duration_minutes,
      points_total: Number(row.points_total),
      questions: row.questions as unknown as import("@/lib/mock-exams").ExamQuestion[],
      created_at: row.created_at,
    };
    const summary = summaryFromCustomMock(customRow);
    return {
      summary,
      questions: customRow.questions,
      pointsTotal: customRow.points_total,
      track: (isWisoCustomMockDbSubject(customRow.subject) ? "wiso" : "bbe") as "bbe" | "wiso",
    };
  });

export const adminGetUserTimeline = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d: unknown) => TimelineInput.parse(d))
  .handler(async ({ context, data }): Promise<AdminTimelineResult> => {
    const db = context.supabaseAdmin;
    let query = db
      .from("activity_events")
      .select("id, event_type, subject, entity_type, entity_id, metadata, duration_ms, created_at", {
        count: "exact",
      })
      .eq("user_id", data.userId)
      .order("created_at", { ascending: false });

    if (data.eventType) {
      query = query.eq("event_type", data.eventType as never);
    }

    const from = (data.page - 1) * data.pageSize;
    const to = from + data.pageSize - 1;
    const { data: rows, count, error } = await query.range(from, to);
    if (error) {
      // Table may not exist yet if analytics migration was not applied.
      console.warn("[admin] activity_events query failed:", error.message);
      return { events: [], total: 0, page: data.page, pageSize: data.pageSize };
    }

    return {
      events: (rows ?? []).map((row) => ({
        id: row.id,
        eventType: row.event_type,
        subject: row.subject,
        entityType: row.entity_type,
        entityId: row.entity_id,
        metadata: (row.metadata ?? {}) as Record<string, AdminJsonValue>,
        durationMs: row.duration_ms,
        createdAt: row.created_at,
      })),
      total: count ?? 0,
      page: data.page,
      pageSize: data.pageSize,
    };
  });

export const adminExportUsersCsv = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ context, data }): Promise<{ csv: string }> => {
    const db = context.supabaseAdmin;
    const useServiceRole = Boolean(context.adminUsesServiceRole);

    if (data.userId) {
      const authUser = await resolveAuthUser(db, data.userId, useServiceRole);
      const detail = await fetchUserBundle(
        db,
        data.userId,
        authUser.email,
        authUser.created_at,
        authUser.phone ?? null,
      );

      const lines = [
        "section,field,value",
        `profile,email,${csvEscape(detail.profile.email)}`,
        `profile,name,${csvEscape(detail.profile.displayName)}`,
        `profile,phone,${csvEscape(detail.profile.phone ?? "")}`,
        `profile,registered,${detail.profile.registeredAt}`,
        `profile,last_seen,${detail.profile.lastSeenAt ?? ""}`,
        `totals,study_time_seconds,${detail.totals.totalStudyTimeSeconds}`,
        `totals,tasks_passed,${detail.taskAttempts.filter((t) => t.isPassed).length}`,
        ...detail.taskAttempts.map(
          (t) =>
            `task,${t.createdAt},${csvEscape(`${t.subject}/${t.chapter}/${t.taskKey} ${t.correctCount}/${t.statementCount}`)}`,
        ),
      ];
      return { csv: lines.join("\n") };
    }

    const authUsers = await listAllAuthUsers(db, useServiceRole);
    const profilesRes = await db.from("profiles").select("user_id, display_name, signup_country");
    const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.user_id, p]));

    const rows = await Promise.all(
      authUsers.map((u) =>
        buildAdminUserRow(
          db,
          u.id,
          u.email,
          u.created_at,
          profileMap.get(u.id)?.display_name ?? null,
          profileMap.get(u.id)?.signup_country ?? null,
          u.phone ?? null,
        ),
      ),
    );

    const header =
      "user_id,email,name,tier,country,registered,last_seen,tasks_passed,tasks_attempted,mock_best_pct,mock_attempts,streak,accuracy";
    const lines = [header];
    for (const u of rows) {
      lines.push(
        [
          u.userId,
          csvEscape(u.email),
          csvEscape(u.displayName),
          u.tier,
          csvEscape(u.country ?? ""),
          u.registeredAt,
          u.lastSeenAt ?? "",
          u.tasksPassed,
          u.tasksAttempted,
          u.mockBestPct ?? "",
          u.mockAttempts,
          u.currentStreak,
          u.averageAccuracy ?? "",
        ].join(","),
      );
    }
    return { csv: lines.join("\n") };
  });

/** Whole-platform mock exam statistics: score distribution, per-question stats, every answer. */
export const adminGetMockExamStats = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async ({ context }) => {
    const db = context.supabaseAdmin;
    const [{ buildAdminMockExamStats }, mockExams, { extractMarksFromAnswers }] = await Promise.all([
      import("@/lib/admin-mock-stats"),
      import("@/lib/mock-exams"),
      import("@/lib/mock-exam-analytics"),
    ]);
    const authUsers = await listAllAuthUsers(db, Boolean(context.adminUsesServiceRole));
    const emailById = new Map(authUsers.map((u) => [u.id, u.email]));

    const rows: {
      id: string; user_id: string; exam_id: string; exam_title: string;
      points_earned: number; points_total: number; seconds_taken: number | null;
      completed_at: string | null; answers: unknown; timed: boolean;
    }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from("mock_attempts")
        .select("id, user_id, exam_id, exam_title, points_earned, points_total, seconds_taken, completed_at, answers, timed, progress, flags")
        .or("status.eq.submitted,status.is.null")
        .order("completed_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      const { enrichMockAnswersForReview } = await import("@/lib/admin-mock-review");
      rows.push(...(data ?? []).map((row) => ({ ...row, answers: enrichMockAnswersForReview(row as Record<string, unknown>) })));
      if (!data || data.length < 1000) break;
    }

    const byExam = new Map<string, typeof rows>();
    for (const r of rows) {
      const list = byExam.get(r.exam_id) ?? [];
      list.push(r);
      byExam.set(r.exam_id, list);
    }

    const exams = [];
    for (const [examId, list] of byExam) {
      let questions: import("@/lib/mock-exams").ExamQuestion[] = [];
      let title = list[0]?.exam_title ?? examId;
      const custom = mockExams.parseCustomMockId(examId);
      if (custom) {
        const { data, error } = await db.from("custom_mocks").select("title, questions").eq("id", custom).eq("user_id", list[0].user_id).maybeSingle();
        if (error) throw new Error("Could not load custom exam papers.");
        if (data) {
          title = data.title;
          questions = Array.isArray(data.questions) ? (data.questions as unknown as typeof questions) : [];
        }
      } else {
        const summary = mockExams.getExamById(examId);
        if (summary) title = summary.title;
        try {
          questions = await mockExams.loadExamQuestions(examId);
        } catch {
          questions = [];
        }
      }
      const snapshot = list.find((r) => r.answers && typeof r.answers === "object" &&
        Array.isArray((r.answers as Record<string, unknown>).questions));
      if (snapshot) {
        questions = (snapshot.answers as { questions: typeof questions }).questions;
      }
      exams.push(
        buildAdminMockExamStats(
          examId,
          title,
          questions,
          list.map((r) => ({
            id: r.id,
            userId: r.user_id,
            email: emailById.get(r.user_id) ?? r.user_id,
            completedAt: r.completed_at,
            pointsEarned: Number(r.points_earned),
            pointsTotal: Number(r.points_total),
            secondsTaken: r.seconds_taken,
            marks: extractMarksFromAnswers(r.answers),
            timed: r.timed,
            storedAnswers: r.answers && typeof r.answers === "object" && !Array.isArray(r.answers)
              ? r.answers as AdminJsonValue : null,
          })),
        ),
      );
    }
    exams.sort((a, b) => b.attemptCount - a.attemptCount);
    return { exams };
  });
