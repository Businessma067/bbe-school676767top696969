import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { getCurrentAuthState, peekAuthState, type AuthState } from "@/lib/auth-ui";
import { supabase } from "@/integrations/supabase/client";
import {
  COURSE_CATALOG,
  computeStreak,
  fetchEnrollments,
  fetchMockAttempts,
  fetchTaskAttempts,
  highestBbeTier,
  ownsProductSlug,
  summarizeTaskAttempts,
  WISO_FULL_COURSE_SLUG,
  type CourseSlug,
  type Enrollment,
  type MockAttempt,
  type SubjectStats,
  type TaskAttempt,
} from "@/lib/user-progress";
import { storeExamTrack, type ExamTrack } from "@/lib/exam-track";
import { syncMyPaidEnrollments } from "@/lib/payments.functions";
import { fetchAllCustomMockSummaries } from "@/lib/custom-mock-builder/client";
import type { CustomMockSummary } from "@/lib/custom-mock-builder/types";
import { displayTitleForCustomMock, isCustomExamId } from "@/config/custom-mock-builder";
import { WISO_CUSTOM_MOCK_SUBJECTS, wisoSubjectFromDb } from "@/config/wiso-custom-mock-builder";
import { SCORING_CONFIG, SUBJECT_META, type SubjectKey } from "@/config/scoring-config";
import { fetchSessionAnswerStats, type SessionAnswerStat } from "@/lib/study-progress";
import { StudyProgressSection } from "@/components/StudyProgressSection";
import { RequireFullCourse } from "@/components/RequireFullCourse";
import { LockedFeaturePanel, LockedToolCard } from "@/components/CourseLockedView";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Flame,
  Target,
  TrendingUp,
  Trophy,
  Sparkles,
  AlertTriangle,
  GraduationCap,
  Wand2,
  Layers,
  Lock,
} from "lucide-react";
import { BookCallTab, prefetchBookCallTab } from "@/components/BookCallTab";
import { useLocalizedNavigate } from "@/hooks/use-localized-navigate";

const MockScoreTrend = lazy(() =>
  import("@/components/mock-exam/MockScoreTrend").then((m) => ({ default: m.MockScoreTrend })),
);
import { hreflangLinks } from "@/lib/i18n/locale-path";
import {
  accessOwnsWisoFull,
  peekAccessState,
  tierAtLeast,
  type AccessState,
} from "@/lib/entitlements";
import { WISO_DASHBOARD_STUDY } from "@/lib/wiso-study-ui";

/** Mode art is decorative — keep it out of the initial dashboard JS parse. */
const FlashcardsModeArt = lazy(() =>
  import("@/components/study-modes/ModeArt").then((m) => ({ default: m.FlashcardsModeArt })),
);
const MatchingModeArt = lazy(() =>
  import("@/components/study-modes/ModeArt").then((m) => ({ default: m.MatchingModeArt })),
);
const TutorModeArt = lazy(() =>
  import("@/components/study-modes/ModeArt").then((m) => ({ default: m.TutorModeArt })),
);

/** Study-tool unlock flags from the shared entitlements cache (warm after header load). */
function studyToolAccessFromState(
  access: AccessState | null,
  isAdmin: boolean,
): { hasWisoFull: boolean; hasBbePaid: boolean } {
  if (isAdmin) return { hasWisoFull: true, hasBbePaid: true };
  if (!access) return { hasWisoFull: false, hasBbePaid: false };
  return {
    hasWisoFull: accessOwnsWisoFull(access),
    hasBbePaid: tierAtLeast(access.tier, "lite"),
  };
}

export type DashboardTab = "courses" | "mocks" | "custom" | "games" | "book";

function parseDashboardTab(raw: unknown): DashboardTab {
  if (raw === "mocks" || raw === "custom" || raw === "games" || raw === "book") return raw;
  if (raw === "modes") return "games";
  return "courses";
}

export const Route = createFileRoute("/dashboard")({
  ssr: false,
  component: DashboardRoutePage,
  validateSearch: (search: Record<string, unknown>): { tab?: DashboardTab } => {
    if (search.tab == null || search.tab === "") return {};
    return { tab: parseDashboardTab(search.tab) };
  },
  head: () => ({
    links: [
      ...hreflangLinks("/dashboard"),
      { rel: "canonical", href: "https://bbe-school.com/dashboard" },
    ],
    meta: [
      { title: "Dashboard · BBE School" },
      { name: "description", content: "Your BBE School practice dashboard." },
      { name: "robots", content: "noindex" },
    ],
  }),
});

export function DashboardRoutePage() {
  return (
    <RequireFullCourse minTier="none">
      <DashboardPage />
    </RequireFullCourse>
  );
}

const SUBJECT_COLORS: Record<string, string> = {
  economics: "#c8763a",
  math: "#10b981",
  english: "#0ea5e9",
  german: "#6366f1",
};

const SUBJECT_LABEL: Record<string, string> = {
  economics: "Economics",
  math: "Math",
  english: "English",
  german: "Deutsch",
};

function DashboardPage() {
  const navigateHome = useLocalizedNavigate();
  // NEVER use Route.useSearch() here. /de|/uk/dashboard is rendered via the
  // /$lang/$ splat (DashboardRoutePage), so file-route useSearch throws and
  // the page never opens. Read ?tab= from the location instead (#398/#406).
  const searchTab = useRouterState({
    select: (s): DashboardTab | undefined => {
      const raw = (s.location.search as { tab?: unknown }).tab;
      if (raw == null || raw === "") return undefined;
      return parseDashboardTab(raw);
    },
  });
  // Keep the last explicit tab while TanStack briefly clears search during
  // outbound navigations (Open flashcards / matching / tutor), so the main
  // Courses dashboard does not flash before the tool page mounts.
  const stickyTabRef = useRef<DashboardTab>(searchTab ?? "courses");
  if (searchTab) stickyTabRef.current = searchTab;
  const tab = searchTab ?? stickyTabRef.current;
  // Reuse header auth cache so /dashboard?tab=games does not wait on profiles/roles.
  const [auth, setAuth] = useState<AuthState | null | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    const peeked = peekAuthState();
    return peeked.ready ? peeked.auth : undefined;
  });

  const setTab = (next: DashboardTab) => {
    void navigateHome({ to: "/dashboard", search: { tab: next }, replace: true });
  };
  const [enrollments, setEnrollments] = useState<Enrollment[] | null>(null);
  const [tasks, setTasks] = useState<TaskAttempt[] | null>(null);
  const [mocks, setMocks] = useState<MockAttempt[] | null>(null);
  const [customMocks, setCustomMocks] = useState<CustomMockSummary[] | null>(null);
  const [sessionAnswers, setSessionAnswers] = useState<SessionAnswerStat[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = await getCurrentAuthState();
      if (cancelled) return;
      if (!next) {
        navigateHome({ to: "/login" });
        return;
      }
      setAuth(next);

      // Repair paid purchases in the background — never block the first paint.
      void syncMyPaidEnrollments()
        .then(async (synced) => {
          if (cancelled || synced.granted.length === 0) return;
          const { clearAccessStateCache } = await import("@/lib/entitlements");
          clearAccessStateCache();
          const e = await fetchEnrollments();
          if (!cancelled) setEnrollments(e);
        })
        .catch((err) => {
          console.error("dashboard: syncMyPaidEnrollments", err);
        });

      // Each dataset paints as soon as it arrives; tabs only wait on what they need.
      // Custom mocks use a summary-only select (no embedded question banks).
      const settle = <T,>(p: Promise<T>, apply: (v: T) => void, fallback: T) =>
        p
          .then((v) => {
            if (!cancelled) apply(v);
          })
          .catch((err) => {
            console.error("dashboard: progress fetch", err);
            if (!cancelled) apply(fallback);
          });

      void settle(fetchEnrollments(), setEnrollments, []);
      void settle(fetchTaskAttempts(), setTasks, []);
      void settle(fetchMockAttempts(), setMocks, []);
      void settle(fetchSessionAnswerStats(), setSessionAnswers, []);
      void settle(fetchAllCustomMockSummaries(), setCustomMocks, []);
      // Warm Calendly + call allowance so the Book tab paints quickly.
      prefetchBookCallTab();
    })();
    return () => {
      cancelled = true;
    };
  }, [navigateHome]);

  if (auth === undefined || auth === null) {
    return (
      <Shell>
        <p className="px-6 py-10 text-sm text-muted-foreground">Loading…</p>
      </Shell>
    );
  }

  const initial = auth.name.charAt(0).toUpperCase();
  // Per-tab gates: Courses must not wait on custom mocks; Study tools paints
  // from the entitlements cache without any progress fetch.
  const coursesLoading =
    enrollments === null || tasks === null || mocks === null || sessionAnswers === null;
  const mocksLoading = mocks === null;
  const customLoading = customMocks === null || mocks === null;

  const isAdmin = auth.role === "admin";
  const cachedTools = studyToolAccessFromState(peekAccessState(), isAdmin);
  const hasWisoFull = enrollments
    ? isAdmin || ownsProductSlug(enrollments, WISO_FULL_COURSE_SLUG)
    : cachedTools.hasWisoFull;
  const bbeTier = enrollments ? highestBbeTier(enrollments) : "none";
  const hasBbePaid = enrollments
    ? isAdmin || tierAtLeast(bbeTier === "none" ? "demo" : bbeTier, "lite")
    : cachedTools.hasBbePaid;
  // Mock Exams / Custom Mocks are BBE-paid tools today.
  const paidToolsLocked = !isAdmin && !hasBbePaid;

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigateHome({ to: "/" });
  };

  return (
    <Shell>
      <div className="flex min-h-[calc(100vh-57px)]">
        <aside className="hidden w-56 shrink-0 border-r border-border/60 bg-card/40 py-6 sm:block">
          <nav className="flex flex-col gap-1 px-3">
            <SideItem
              icon={<BookOpen className="h-4 w-4" />}
              label="Courses"
              active={tab === "courses"}
              onClick={() => setTab("courses")}
            />
            <SideItem
              icon={<ClipboardCheck className="h-4 w-4" />}
              label="Mock Exams"
              active={tab === "mocks"}
              locked={paidToolsLocked}
              onClick={() => setTab("mocks")}
            />
            <SideItem
              icon={<Wand2 className="h-4 w-4" />}
              label="Custom Mocks"
              active={tab === "custom"}
              locked={paidToolsLocked}
              onClick={() => setTab("custom")}
            />
            <SideItem
              icon={<Layers className="h-4 w-4" />}
              label="Study tools"
              active={tab === "games"}
              onClick={() => setTab("games")}
            />
            <SideItem
              icon={<CalendarDays className="h-4 w-4" />}
              label="Book a call"
              active={tab === "book"}
              onClick={() => setTab("book")}
            />
          </nav>
        </aside>

        <main className="min-w-0 flex-1 px-6 py-8 lg:px-10">
          <div className="flex items-center gap-4">
            <div className="grid h-12 w-12 place-items-center rounded-full bg-primary text-lg font-bold text-primary-foreground shadow-sm">
              {initial}
            </div>
            <div className="flex-1">
              <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                Welcome back, {auth.name}
              </h1>
            </div>
            <Link
              to="/account"
              className="hidden shrink-0 items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground transition-all hover:bg-secondary sm:inline-flex"
            >
              ⚙ Account settings
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="hidden shrink-0 items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground transition-all hover:bg-secondary sm:inline-flex"
            >
              Log out
            </button>
          </div>
          <div className="mt-4 flex gap-2 sm:hidden">
            <Link
              to="/account"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground transition-all hover:bg-secondary"
            >
              ⚙ Account settings
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground transition-all hover:bg-secondary"
            >
              Log out
            </button>
          </div>

          <div className="mt-6 flex flex-wrap gap-2 sm:hidden">
            <MobileTab active={tab === "courses"} onClick={() => setTab("courses")}>
              Courses
            </MobileTab>
            <MobileTab
              active={tab === "mocks"}
              locked={paidToolsLocked}
              onClick={() => setTab("mocks")}
            >
              Mock Exams
            </MobileTab>
            <MobileTab
              active={tab === "custom"}
              locked={paidToolsLocked}
              onClick={() => setTab("custom")}
            >
              Custom
            </MobileTab>
            <MobileTab active={tab === "games"} onClick={() => setTab("games")}>
              Study tools
            </MobileTab>
            <MobileTab active={tab === "book"} onClick={() => setTab("book")}>
              Book a call
            </MobileTab>
          </div>

          <div className="mt-8">
            {tab === "book" ? (
              <BookCallTab
                prefill={{
                  name: auth.name,
                  ...(auth.email ? { email: auth.email } : {}),
                }}
              />
            ) : tab === "games" ? (
              <GamesTab hasWisoFull={hasWisoFull} hasBbePaid={hasBbePaid} />
            ) : tab === "courses" ? (
              coursesLoading ? (
                <p className="text-sm text-muted-foreground">Loading your progress…</p>
              ) : (
                <CoursesTab
                  enrollments={enrollments!}
                  tasks={tasks!}
                  mocks={mocks!}
                  sessionAnswers={sessionAnswers!}
                  hasWisoFull={hasWisoFull}
                  hasBbePaid={hasBbePaid}
                />
              )
            ) : tab === "mocks" ? (
              paidToolsLocked ? (
                <LockedFeaturePanel feature="mock-exams" />
              ) : mocksLoading ? (
                <p className="text-sm text-muted-foreground">Loading your progress…</p>
              ) : (
                <MocksTab
                  mocks={mocks!.filter((m) => !isCustomExamId(m.exam_id))}
                  preferWiso={hasWisoFull && !hasBbePaid}
                />
              )
            ) : paidToolsLocked ? (
              <LockedFeaturePanel feature="mock-builder" />
            ) : customLoading ? (
              <p className="text-sm text-muted-foreground">Loading your progress…</p>
            ) : (
              <CustomMocksTab
                customMocks={customMocks!}
                attempts={mocks!.filter((m) => isCustomExamId(m.exam_id))}
                preferWiso={hasWisoFull && !hasBbePaid}
              />
            )}
          </div>
        </main>
      </div>
    </Shell>
  );
}

/* -------------------- COURSES TAB -------------------- */

function CoursesTab({
  enrollments,
  tasks,
  mocks,
  sessionAnswers,
  hasWisoFull,
  hasBbePaid,
}: {
  enrollments: Enrollment[];
  tasks: TaskAttempt[];
  mocks: MockAttempt[];
  sessionAnswers: SessionAnswerStat[];
  hasWisoFull: boolean;
  hasBbePaid: boolean;
}) {
  const stats: SubjectStats[] = useMemo(() => summarizeTaskAttempts(tasks), [tasks]);
  const streak = useMemo(
    () => computeStreak([...tasks.map((t) => t.created_at), ...mocks.map((m) => m.completed_at)]),
    [tasks, mocks],
  );
  const totalPassed = stats.reduce((a, s) => a + s.passed, 0);
  const totalAttempted = stats.reduce((a, s) => a + s.attempted, 0);
  const overallAccuracy = totalAttempted ? Math.round((totalPassed / totalAttempted) * 100) : 0;

  const enrolledSlugs = new Set(enrollments.map((e) => e.product_slug));
  const available = (Object.keys(COURSE_CATALOG) as CourseSlug[]).filter(
    (s) => !enrolledSlugs.has(s),
  );

  return (
    <div className="space-y-8">
      <StudyProgressSection tasks={tasks} mocks={mocks} sessionAnswers={sessionAnswers} />

      {/* My courses */}
      <section>
        <h2 className="mb-3 font-display text-xl font-bold tracking-tight">My courses</h2>
        {enrollments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center">
            <GraduationCap className="mx-auto mb-3 h-6 w-6 text-taupe" />
            <p className="text-sm text-muted-foreground">
              You are not enrolled in any course yet. Pick one below to get started.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {enrollments.map((e) => {
              const isWiso = e.product_slug === WISO_FULL_COURSE_SLUG;
              const isHybrid = e.product_slug === "hybrid-full-course";
              const continueHref =
                COURSE_CATALOG[e.product_slug as CourseSlug]?.href ??
                (isWiso ? "/wiso/products/full-course-subjects" : "/products");
              return (
                <div key={e.id} className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <p className="text-xs text-muted-foreground">
                    {e.tier} access{isWiso ? " · WiSo" : isHybrid ? " · Hybrid" : ""}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold">{e.product_name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Enrolled {new Date(e.created_at).toLocaleDateString()}
                  </p>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full bg-caramel-deep"
                        style={{
                          width: `${overallAccuracy && totalAttempted ? Math.min(100, Math.round((totalPassed / Math.max(totalAttempted, 1)) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                      {totalPassed} tasks passed
                    </span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      to={continueHref}
                      className="inline-flex rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                    >
                      Continue
                    </Link>
                    {isWiso && hasWisoFull ? (
                      <Link
                        to="/wiso/flashcards"
                        onClick={() => storeExamTrack("wiso")}
                        className="inline-flex rounded-md border border-indigo-700/30 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-200 dark:hover:bg-indigo-950/70"
                      >
                        {WISO_DASHBOARD_STUDY.flashcardsCta}
                      </Link>
                    ) : null}
                    {!isWiso && !isHybrid && hasBbePaid && e.product_slug !== "demo-practice" ? (
                      <Link
                        to="/flashcards"
                        onClick={() => storeExamTrack("bbe")}
                        className="inline-flex rounded-md border border-border bg-secondary px-4 py-2 text-xs font-semibold text-foreground hover:bg-secondary/80"
                      >
                        Open flashcards →
                      </Link>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {available.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-xl font-bold tracking-tight">Available courses</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {available.map((slug) => (
              <Link
                key={slug}
                to={
                  slug === "demo-practice"
                    ? "/products/demo-practice"
                    : slug === "wiso-full-course"
                      ? "/wiso/products/full-course"
                      : slug === "hybrid-full-course"
                        ? "/products/hybrid-course"
                        : "/products/full-course"
                }
                className="rounded-2xl border border-border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <p className="text-xs text-muted-foreground">{COURSE_CATALOG[slug].tier} access</p>
                <h3 className="mt-1 font-display text-base font-bold">
                  {COURSE_CATALOG[slug].name}
                </h3>
                <p className="mt-2 text-xs font-semibold text-caramel-deep">View course →</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Summary */}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatPill
          icon={<Target className="h-4 w-4 text-caramel-deep" />}
          label="Tasks attempted"
          value={`${totalAttempted}`}
          sub={`${totalPassed} passed`}
        />
        <StatPill
          icon={<TrendingUp className="h-4 w-4 text-caramel-deep" />}
          label="Accuracy"
          value={`${overallAccuracy}%`}
          sub="across all subjects"
        />
        <StatPill
          icon={<Flame className="h-4 w-4 text-caramel-deep" />}
          label="Current streak"
          value={`${streak} ${streak === 1 ? "day" : "days"}`}
          sub="days with activity"
        />
      </div>

      {stats.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <p className="text-sm text-muted-foreground">
            No practice recorded yet. Your progress is 0%. Start a chapter and your statistics will
            appear here automatically.
          </p>
        </div>
      ) : (
        stats.map((s) => <SubjectSection key={s.subject} stats={s} />)
      )}
    </div>
  );
}

function StatPill({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
      <div className="grid h-9 w-9 place-items-center rounded-lg bg-secondary">{icon}</div>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        <p className="font-display text-xl font-bold leading-tight">{value}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

function SubjectSection({ stats }: { stats: SubjectStats }) {
  const color = SUBJECT_COLORS[stats.subject] ?? "#c8763a";
  const pct = stats.attempted ? Math.round((stats.passed / stats.attempted) * 100) : 0;

  return (
    <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-6">
        <ProgressRing pct={pct} stroke={color} />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-2xl font-bold tracking-tight">
            {SUBJECT_LABEL[stats.subject] ?? stats.subject}
          </h2>
          <p className="text-sm text-muted-foreground">
            {stats.passed} of {stats.attempted} attempted tasks passed
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          <MiniStat label="Attempted" value={stats.attempted} />
          <MiniStat label="Passed" value={stats.passed} />
          <MiniStat label="Accuracy" value={`${stats.accuracy}%`} />
        </div>
      </div>

      <ul className="mt-6 divide-y divide-border/60">
        {stats.chapters.map((c) => {
          const cpct = c.attempted ? Math.round((c.passed / c.attempted) * 100) : 0;
          const needsReview = c.accuracy < 60;
          return (
            <li key={c.chapter} className="flex flex-wrap items-center gap-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold">{c.chapter}</p>
                  {needsReview && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-orange-400/40 bg-orange-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-300">
                      <AlertTriangle className="h-3 w-3" />
                      Needs review
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-3">
                  <div className="h-1.5 w-full max-w-[280px] overflow-hidden rounded-full bg-secondary">
                    <div className="h-full" style={{ width: cpct + "%", backgroundColor: color }} />
                  </div>
                  <span className="shrink-0 text-xs font-medium text-muted-foreground">
                    {c.passed}/{c.attempted} passed · {c.accuracy}% acc
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ProgressRing({ pct, stroke }: { pct: number; stroke: string }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;
  return (
    <div className="relative h-20 w-20 shrink-0">
      <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90">
        <circle
          cx="40"
          cy="40"
          r={r}
          stroke="currentColor"
          className="text-secondary"
          strokeWidth="8"
          fill="none"
        />
        <circle
          cx="40"
          cy="40"
          r={r}
          stroke={stroke}
          strokeWidth="8"
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: "stroke-dashoffset 800ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="font-display text-lg font-bold">{pct}%</span>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="min-w-[88px]">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="font-display text-lg font-bold">{value}</p>
    </div>
  );
}

/* -------------------- STUDY MODES TAB -------------------- */

type StudyToolCard = {
  feature: "flashcards" | "matching" | "tutor-exam";
  to:
    | "/flashcards"
    | "/matching"
    | "/tutor-exam"
    | "/wiso/flashcards"
    | "/wiso/matching"
    | "/wiso/tutor-exam";
  title: string;
  blurb: string;
  cta: string;
  art: React.ReactNode;
};

function wisoToolCards(): StudyToolCard[] {
  return [
    {
      feature: "flashcards",
      to: "/wiso/flashcards",
      title: WISO_DASHBOARD_STUDY.flashcardsTitle,
      blurb: WISO_DASHBOARD_STUDY.flashcardsBlurb,
      cta: WISO_DASHBOARD_STUDY.flashcardsCta,
      art: <FlashcardsModeArt locale="de" />,
    },
    {
      feature: "matching",
      to: "/wiso/matching",
      title: WISO_DASHBOARD_STUDY.matchingTitle,
      blurb: WISO_DASHBOARD_STUDY.matchingBlurb,
      cta: WISO_DASHBOARD_STUDY.matchingCta,
      art: <MatchingModeArt locale="de" />,
    },
    {
      feature: "tutor-exam",
      to: "/wiso/tutor-exam",
      title: WISO_DASHBOARD_STUDY.tutorTitle,
      blurb: WISO_DASHBOARD_STUDY.tutorBlurb,
      cta: WISO_DASHBOARD_STUDY.tutorCta,
      art: <TutorModeArt locale="de" />,
    },
  ];
}

function bbeToolCards(): StudyToolCard[] {
  return [
    {
      feature: "flashcards",
      to: "/flashcards",
      title: "Flashcards",
      blurb: "Drill Economics terms, Math formulas, and English vocabulary with flip cards.",
      cta: "Open BBE flashcards →",
      art: <FlashcardsModeArt />,
    },
    {
      feature: "matching",
      to: "/matching",
      title: "Matching",
      blurb: "Connect each concept to the right definition. Same decks, different interaction.",
      cta: "Open BBE matching →",
      art: <MatchingModeArt />,
    },
    {
      feature: "tutor-exam",
      to: "/tutor-exam",
      title: "Tutor Exam",
      blurb: "A tutor robot runs a random theoretical quiz. New questions every time.",
      cta: "Open BBE tutor exam →",
      art: <TutorModeArt />,
    },
  ];
}

function StudyToolSection({
  track,
  title,
  blurb,
  cards,
  locked,
}: {
  track: ExamTrack;
  title: string;
  blurb: string;
  cards: StudyToolCard[];
  locked: boolean;
}) {
  const navigate = useLocalizedNavigate();
  const isWiso = track === "wiso";

  const openTool = (to: StudyToolCard["to"]) => {
    if (locked) return;
    storeExamTrack(track);
    void navigate({ to, search: {} });
  };

  return (
    <section className="space-y-4">
      <div>
        <p
          className={
            "text-xs font-semibold uppercase tracking-wider " +
            (isWiso ? "text-indigo-700 dark:text-indigo-300" : "text-caramel-deep")
          }
        >
          {isWiso ? WISO_DASHBOARD_STUDY.sectionEyebrow : "BBE course"}
        </p>
        <h2 className="font-display text-xl font-bold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{blurb}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const body = (
            <>
              <div className="h-32 w-full overflow-hidden bg-secondary">
                <Suspense fallback={<div className="h-full w-full bg-secondary" aria-hidden />}>
                  {card.art}
                </Suspense>
              </div>
              <div className="p-5">
                <h3 className="font-display text-lg font-bold">{card.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{card.blurb}</p>
                <p
                  className={
                    "mt-4 text-xs font-semibold " +
                    (isWiso ? "text-indigo-800 dark:text-indigo-300" : "text-caramel-deep")
                  }
                >
                  {card.cta}
                </p>
              </div>
            </>
          );

          if (locked) {
            return (
              <LockedToolCard
                key={`${track}-${card.feature}`}
                feature={card.feature}
                productSlug={isWiso ? "wiso-full-course" : undefined}
              >
                {body}
              </LockedToolCard>
            );
          }

          return (
            <button
              key={`${track}-${card.feature}`}
              type="button"
              onClick={() => openTool(card.to)}
              className="overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
            >
              {body}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function GamesTab({ hasWisoFull, hasBbePaid }: { hasWisoFull: boolean; hasBbePaid: boolean }) {
  const showWiso = hasWisoFull;
  const showBbe = hasBbePaid;
  const showBoth = showWiso && showBbe;

  if (!showWiso && !showBbe) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight">Study tools</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Unlock a course to open flashcards, matching, and tutor exam.
          </p>
        </div>
        <StudyToolSection
          track="wiso"
          title="WiSo-Lernwerkzeuge"
          blurb="Wirtschaft, Mathematik und Deutsch für die WiSo-Aufnahmeprüfung."
          cards={wisoToolCards()}
          locked
        />
        <StudyToolSection
          track="bbe"
          title="BBE study tools"
          blurb="Economics, Math, and English for the BBE entrance exam."
          cards={bbeToolCards()}
          locked
        />
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div>
        <h2 className="font-display text-xl font-bold tracking-tight">
          {showWiso && !showBbe ? WISO_DASHBOARD_STUDY.studyToolsHeading : "Study tools"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {showBoth
            ? WISO_DASHBOARD_STUDY.introBoth
            : showWiso
              ? WISO_DASHBOARD_STUDY.introWisoOnly
              : "Practice tools for your BBE course: Economics, Math, and English."}
        </p>
      </div>

      {showWiso ? (
        <StudyToolSection
          track="wiso"
          title={
            showBoth ? WISO_DASHBOARD_STUDY.sectionTitle : WISO_DASHBOARD_STUDY.sectionTitleSolo
          }
          blurb={WISO_DASHBOARD_STUDY.sectionBlurb}
          cards={wisoToolCards()}
          locked={false}
        />
      ) : null}

      {showBbe ? (
        <StudyToolSection
          track="bbe"
          title={showBoth ? "BBE study tools" : "Study tools"}
          blurb="Open BBE flashcards, matching, and tutor exam for Economics, Math, and English."
          cards={bbeToolCards()}
          locked={false}
        />
      ) : null}
    </div>
  );
}

/* -------------------- MOCKS TAB -------------------- */

function CustomMocksTab({
  customMocks,
  attempts,
  preferWiso = false,
}: {
  customMocks: CustomMockSummary[];
  attempts: MockAttempt[];
  preferWiso?: boolean;
}) {
  const builderHref = preferWiso ? "/wiso/mock-builder" : "/products/custom-mock-builder";
  const attemptsByExam = useMemo(() => {
    const map = new Map<string, MockAttempt[]>();
    for (const a of attempts) {
      const list = map.get(a.exam_id) ?? [];
      list.push(a);
      map.set(a.exam_id, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => b.completed_at.localeCompare(a.completed_at));
    }
    return map;
  }, [attempts]);

  const sortedAttempts = useMemo(
    () => [...attempts].sort((a, b) => b.completed_at.localeCompare(a.completed_at)),
    [attempts],
  );

  if (customMocks.length === 0 && attempts.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
        <Wand2 className="mx-auto mb-3 h-6 w-6 text-taupe" />
        <p className="text-sm text-muted-foreground">
          No custom mocks yet. Generate Economics, Math, or English mocks from Full Course material
          by topic. They appear here with scores after you finish.
        </p>
        <Link
          to={builderHref}
          className="mt-4 inline-flex rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
        >
          Open Custom Mock Builder
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight">Custom Mock Builder</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Generated mocks and your practice history.
          </p>
        </div>
        <Link
          to={builderHref}
          className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-xs font-semibold hover:bg-secondary"
        >
          <Wand2 className="h-3.5 w-3.5" />
          Build new mock
        </Link>
      </div>

      {sortedAttempts.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <HighlightCard
            icon={<Trophy className="h-5 w-5 text-caramel-deep" />}
            label="Best custom score"
            value={`${Math.round(
              Math.max(
                ...sortedAttempts.map((a) => a.points_earned / Math.max(1, a.points_total)),
              ) * 100,
            )}%`}
            sub={`${sortedAttempts.length} completed attempt${sortedAttempts.length > 1 ? "s" : ""}`}
          />
          <HighlightCard
            icon={<Sparkles className="h-5 w-5 text-caramel-deep" />}
            label="Most recent"
            value={`${Math.round(
              (sortedAttempts[0].points_earned / Math.max(1, sortedAttempts[0].points_total)) * 100,
            )}%`}
            sub={`${sortedAttempts[0].exam_title} · ${formatDate(sortedAttempts[0].completed_at)}`}
          />
        </div>
      )}

      {sortedAttempts.length > 0 && (
        <Suspense fallback={null}>
          <MockScoreTrend attempts={sortedAttempts} />
        </Suspense>
      )}

      <section className="rounded-2xl border border-border bg-card p-2 shadow-sm sm:p-4">
        <h3 className="mb-3 px-3 pt-2 font-display text-lg font-bold tracking-tight">
          Built mocks
        </h3>
        {customMocks.length === 0 ? (
          <p className="px-3 pb-3 text-sm text-muted-foreground">
            No saved blueprints yet. Generate one in the builder.
          </p>
        ) : (
          <div className="-mx-1 overflow-x-auto overscroll-x-contain rounded-xl sm:mx-0">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2">Mock</th>
                  <th className="px-3 py-2">Created</th>
                  <th className="px-3 py-2">Best result</th>
                  <th className="px-3 py-2">Attempts</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {customMocks.map((mock) => {
                  const examAttempts = attemptsByExam.get(mock.examId) ?? [];
                  const best = examAttempts[0]
                    ? examAttempts.reduce((a, b) => (a.points_earned >= b.points_earned ? a : b))
                    : null;
                  const wisoId = wisoSubjectFromDb(mock.subject);
                  const badge = wisoId
                    ? {
                        label: WISO_CUSTOM_MOCK_SUBJECTS[wisoId].label,
                        badgeClass: SUBJECT_META[wisoId].badgeClass,
                      }
                    : mock.subject === "wiso-german"
                      ? {
                          label: "Deutsch",
                          badgeClass: SUBJECT_META.german.badgeClass,
                        }
                      : SUBJECT_META[mock.subject as SubjectKey]
                        ? SUBJECT_META[mock.subject as SubjectKey]
                        : null;
                  return (
                    <tr key={mock.id} className="border-t border-border/60">
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {badge ? (
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                          ) : null}
                          <p className="font-medium">{displayTitleForCustomMock(mock)}</p>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Topics {mock.chapters.join(", ")} · {mock.questionCount}Q ·{" "}
                          {mock.durationMinutes} min
                        </p>
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">
                        {formatDate(mock.createdAt)}
                      </td>
                      <td className="px-3 py-3">
                        {best ? (
                          <>
                            <span className="font-display text-lg font-bold">
                              {Math.round((best.points_earned / best.points_total) * 100)}%
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">Not taken yet</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">{examAttempts.length}</td>
                      <td className="px-3 py-3 text-right">
                        {examAttempts.length > 0 ? (
                          <Link
                            to="/mock-exams/$examId/review"
                            params={{ examId: mock.examId }}
                            className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
                          >
                            Open
                          </Link>
                        ) : (
                          <Link
                            to="/mock-exams/$examId/take"
                            params={{ examId: mock.examId }}
                            search={{ timed: false, answerSheet: true }}
                            className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
                          >
                            Open
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {sortedAttempts.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-2 shadow-sm sm:p-4">
          <h3 className="mb-3 px-3 pt-2 font-display text-lg font-bold tracking-tight">
            Attempt history
          </h3>
          <div className="-mx-1 overflow-x-auto overscroll-x-contain rounded-xl sm:mx-0">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2">Exam</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Score</th>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {sortedAttempts.map((m) => (
                  <tr key={m.id} className="border-t border-border/60">
                    <td className="px-3 py-3 font-medium">{m.exam_title}</td>
                    <td className="px-3 py-3 text-muted-foreground">
                      {formatDate(m.completed_at)}
                    </td>
                    <td className="px-3 py-3">
                      <span className="font-display text-lg font-bold">
                        {Math.round((m.points_earned / m.points_total) * 100)}%
                      </span>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">
                      {m.seconds_taken != null ? `${Math.round(m.seconds_taken / 60)} min` : "—"}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <Link
                        to="/mock-exams/$examId/review"
                        params={{ examId: m.exam_id }}
                        className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function MocksTab({
  mocks,
  preferWiso = false,
}: {
  mocks: MockAttempt[];
  preferWiso?: boolean;
}) {
  const sorted = useMemo(
    () => [...mocks].sort((a, b) => b.completed_at.localeCompare(a.completed_at)),
    [mocks],
  );
  const chronological = useMemo(
    () => [...mocks].sort((a, b) => a.completed_at.localeCompare(b.completed_at)),
    [mocks],
  );
  const mocksHref = preferWiso ? "/wiso/mock-exams" : "/mock-exams";

  if (mocks.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
        <Trophy className="mx-auto mb-3 h-6 w-6 text-taupe" />
        <p className="text-sm text-muted-foreground">
          No mock exams completed yet. Your scores appear here as soon as you finish one.
        </p>
        <Link
          to={mocksHref}
          className="mt-4 inline-flex rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
        >
          Browse mock exams
        </Link>
      </div>
    );
  }

  const best = [...mocks].sort((a, b) => b.points_earned - a.points_earned)[0];
  const latest = sorted[0];
  const avg = (key: string) => {
    const vals = mocks.map((m) => Number(m.per_subject?.[key] ?? 0));
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <HighlightCard
          icon={<Trophy className="h-5 w-5 text-caramel-deep" />}
          label="Best score"
          value={`${Math.round((best.points_earned / best.points_total) * 100)}%`}
          sub={`${best.exam_title} · ${best.points_earned.toFixed(1)}/${best.points_total}`}
        />
        <HighlightCard
          icon={<Sparkles className="h-5 w-5 text-caramel-deep" />}
          label="Most recent"
          value={`${Math.round((latest.points_earned / latest.points_total) * 100)}%`}
          sub={`${latest.exam_title} · ${formatDate(latest.completed_at)}`}
        />
      </div>

      <Suspense fallback={null}>
        <MockScoreTrend attempts={chronological} />
      </Suspense>

      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <h3 className="font-display text-lg font-bold tracking-tight">
          Average points per subject
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Across {mocks.length} completed mock{mocks.length > 1 ? "s" : ""}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <SubjectAvg
            name="Economics"
            points={avg("economics")}
            max={SCORING_CONFIG.economics.totalPoints}
            color={SUBJECT_COLORS.economics}
          />
          <SubjectAvg
            name="Math"
            points={avg("math")}
            max={SCORING_CONFIG.math.totalPoints}
            color={SUBJECT_COLORS.math}
          />
          {mocks.some((m) => m.per_subject?.german != null) &&
          !mocks.some((m) => m.per_subject?.english != null) ? (
            <SubjectAvg
              name="Deutsch"
              points={avg("german")}
              max={SCORING_CONFIG.german.totalPoints}
              color={SUBJECT_COLORS.german}
            />
          ) : (
            <SubjectAvg
              name="English"
              points={avg("english")}
              max={SCORING_CONFIG.english.totalPoints}
              color={SUBJECT_COLORS.english}
            />
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-2 shadow-sm sm:p-4">
        <div className="-mx-1 overflow-x-auto overscroll-x-contain rounded-xl sm:mx-0">
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2">Exam</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Score</th>
                <th className="px-3 py-2">Time</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((m) => (
                <tr key={m.id} className="border-t border-border/60">
                  <td className="px-3 py-3 font-medium">{m.exam_title}</td>
                  <td className="px-3 py-3 text-muted-foreground">{formatDate(m.completed_at)}</td>
                  <td className="px-3 py-3">
                    <span className="font-display text-lg font-bold">
                      {Math.round((m.points_earned / m.points_total) * 100)}%
                    </span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {m.points_earned.toFixed(1)}/{m.points_total}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">
                    {m.seconds_taken != null ? `${Math.round(m.seconds_taken / 60)} min` : "—"}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Link
                      to="/mock-exams/$examId/review"
                      params={{ examId: m.exam_id }}
                      className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function HighlightCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-2xl border border-caramel-deep/30 bg-gradient-to-br from-caramel-deep/10 to-transparent p-5 shadow-sm">
      <div className="flex items-center gap-2">
        {icon}
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
      </div>
      <p className="mt-2 font-display text-4xl font-bold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function SubjectAvg({
  name,
  points,
  max,
  color,
}: {
  name: string;
  points: number;
  max: number;
  color: string;
}) {
  const pct = Math.round((points / max) * 100);
  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-semibold">{name}</p>
        <p className="font-display text-xl font-bold">
          {points}/{max}
        </p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full"
          style={{ width: Math.min(100, pct) + "%", backgroundColor: color }}
        />
      </div>
    </div>
  );
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/* -------------------- SHELL -------------------- */

function SideItem({
  icon,
  label,
  active,
  locked = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  locked?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors " +
        (active
          ? "bg-primary text-primary-foreground shadow-sm"
          : "text-foreground hover:bg-secondary")
      }
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {locked ? <Lock className="h-3.5 w-3.5 shrink-0 opacity-80" aria-label="Locked" /> : null}
    </button>
  );
}

function MobileTab({
  active,
  locked = false,
  onClick,
  children,
}: {
  active: boolean;
  locked?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "inline-flex min-w-[calc(50%-0.25rem)] flex-1 items-center justify-center gap-1 rounded-md border px-3 py-2 text-sm font-semibold transition-colors " +
        (active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary")
      }
    >
      {children}
      {locked ? <Lock className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" /> : null}
    </button>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background font-sans text-foreground antialiased">
      <SiteHeader compact maxWidthClassName="max-w-7xl" />
      <div className="mx-auto max-w-7xl">{children}</div>
    </div>
  );
}
