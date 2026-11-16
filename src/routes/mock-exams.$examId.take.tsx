import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileSpreadsheet,
  Flag,
  StickyNote,
  PenLine,
  Timer,
  X,
  Calculator,
  Check,
} from "lucide-react";
import { SUBJECT_META, subjectLabel } from "@/config/scoring-config";
import type { ExamQuestion, MockExamSummary } from "@/lib/mock-exams";
import { isHybridMockExamId } from "@/config/hybrid-mock-builder";
import { resolveExam } from "@/lib/custom-mock-builder/resolve-exam";
import { storeExamTrack } from "@/lib/exam-track";
import { isCustomExamId, isWisoCuratedMockId } from "@/lib/mock-exams";
import {
  answersStorageKey,
  clearSession,
  createFreshSession,
  formatExamTime,
  formatQuestionTime,
  isQuestionAnswered,
  loadSession,
  saveSession,
  sessionUsesAnswerSheet,
  type AnnotationStroke,
  type MockExamSession,
} from "@/lib/mock-exam-session";
import { fetchInProgressMockSession, upsertMockExamProgress } from "@/lib/user-progress";
import { ExamAnswerSheet } from "@/components/mock-exam/ExamAnswerSheet";
import { ExamNotesPanel } from "@/components/mock-exam/ExamNotesPanel";
import { ExamReviewScreen } from "@/components/mock-exam/ExamReviewScreen";
import { QuestionPalette } from "@/components/mock-exam/QuestionPalette";
import {
  seedFiredTimerWarnings,
  TimerWarningPlaque,
} from "@/components/mock-exam/TimerWarningPlaque";
import { PRACTICE_BODY, PRACTICE_HEADER_INNER, PRACTICE_PAGE } from "@/lib/practice-layout";
import { AuthNav } from "@/components/AuthNav";
import { CourseLockedView } from "@/components/CourseLockedView";
import { LocalizedLink } from "@/components/LocalizedLink";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ExamQuestionBody, ExamStatementText } from "@/components/mock-exam/ExamQuestionContent";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { AccessTier } from "@/lib/entitlements";
import { cn } from "@/lib/utils";

const AnnotationLayer = lazy(() =>
  import("@/components/mock-exam/AnnotationLayer").then((m) => ({ default: m.AnnotationLayer })),
);
const Ti30MathPrint = lazy(() =>
  import("@/components/calculator/Ti30MathPrint").then((m) => ({ default: m.Ti30MathPrint })),
);

export const Route = createFileRoute("/mock-exams/$examId/take")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    timed: search.timed === true || search.timed === "true",
    answerSheet: search.answerSheet !== false && search.answerSheet !== "false",
  }),
  head: ({ params }) => ({
    links: [{ rel: "canonical", href: `https://bbe-school.com/mock-exams/${params.examId}/take` }],
    meta: [
      { title: "Mock Exam — In Progress — BBE School" },
      { name: "description", content: "Take a full-length WU BBE mock exam." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TakeExamPage,
});

/** @deprecated use answersStorageKey from mock-exam-session — kept for review import compat */
export { answersStorageKey };

type Phase = "exam" | "review";
type RightPanel = "sheet" | "notes" | "calc" | null;

function mergeSessions(
  local: MockExamSession | null,
  remote: MockExamSession | null,
  fresh: MockExamSession,
): MockExamSession {
  const candidates = [local, remote].filter(Boolean) as MockExamSession[];
  if (candidates.length === 0) return fresh;
  return candidates.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

function TakeExamPage() {
  const { examId } = Route.useParams();
  const { timed, answerSheet } = Route.useSearch();
  const navigate = useNavigate();

  const [exam, setExam] = useState<MockExamSummary | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [examSeconds, setExamSeconds] = useState(2 * 60 * 60);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [contentReady, setContentReady] = useState(false);
  const [lockMinTier, setLockMinTier] = useState<AccessTier | null>(null);
  const [lockProductSlug, setLockProductSlug] = useState<string | undefined>(undefined);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [examTrack, setExamTrack] = useState<"bbe" | "wiso">("bbe");

  const questionIds = useMemo(() => questions.map((q) => q.id), [questions]);
  const examSecondsRef = useRef(examSeconds);
  examSecondsRef.current = examSeconds;

  const [session, setSession] = useState<MockExamSession | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [phase, setPhase] = useState<Phase>("exam");
  const [annotationMode, setAnnotationMode] = useState(false);
  const [rightPanel, setRightPanel] = useState<RightPanel>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const submitted = useRef(false);
  const remoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const firedWarningsRef = useRef<Set<number>>(new Set());
  const warningsSeeded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setContentReady(false);
    setHydrated(false);
    setSession(null);
    setLoadError(null);
    setLockMinTier(null);
    setLockProductSlug(undefined);
    setNeedsAuth(false);
    setExamTrack("bbe");
    warningsSeeded.current = false;
    submitted.current = false;
    (async () => {
      let resolved;
      try {
        resolved = await resolveExam(examId);
      } catch (err) {
        console.error("[mock-exams/take] resolveExam failed", examId, err);
        if (cancelled) return;
        setLoadError("This exam could not be loaded. Please try again.");
        setContentReady(true);
        return;
      }
      if (cancelled) return;
      if (!resolved) {
        setLoadError("This exam could not be loaded. It may have been deleted.");
        setContentReady(true);
        return;
      }
      if (resolved.summary.tier === "demo") {
        // Free diagnostic — any signed-in account, no purchase required.
        const { fetchAccessState } = await import("@/lib/entitlements");
        const access = await fetchAccessState();
        if (cancelled) return;
        if (!access.signedIn) {
          setExamTrack(resolved.track);
          storeExamTrack(resolved.track);
          setNeedsAuth(true);
          setContentReady(true);
          return;
        }
      } else if (resolved.summary.tier === "full") {
        const { userOwnsFullTier, userOwnsWisoFullCourse } =
          await import("@/lib/full-course-access");
        const ownsFull =
          resolved.track === "wiso" ? await userOwnsWisoFullCourse() : await userOwnsFullTier();
        if (cancelled) return;
        if (!ownsFull) {
          setLockMinTier("full");
          setLockProductSlug(resolved.track === "wiso" ? "wiso-full-course" : undefined);
          setContentReady(true);
          return;
        }
      } else if (resolved.summary.tier === "lite") {
        const { userOwnsPaidCourse } = await import("@/lib/full-course-access");
        const ownsPaid = await userOwnsPaidCourse();
        if (cancelled) return;
        if (!ownsPaid) {
          setLockMinTier("lite");
          setContentReady(true);
          return;
        }
      }
      setExamTrack(resolved.track);
      storeExamTrack(resolved.track);
      setExam(resolved.summary);
      setQuestions(resolved.questions);
      setExamSeconds(resolved.durationSeconds);
      setContentReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [examId]);

  useEffect(() => {
    if (!contentReady || questions.length === 0 || loadError) return;
    let cancelled = false;
    (async () => {
      const fresh = createFreshSession(examId, timed, questionIds, examSeconds, answerSheet);
      const local = loadSession(examId);
      const localOk =
        local && local.timed === timed && sessionUsesAnswerSheet(local) === answerSheet
          ? local
          : null;
      let remote: MockExamSession | null = null;
      try {
        remote = await fetchInProgressMockSession(examId);
        if (remote && (remote.timed !== timed || sessionUsesAnswerSheet(remote) !== answerSheet)) {
          remote = null;
        }
        if (remote) {
          remote = {
            ...remote,
            answers: {
              ...fresh.answers,
              ...remote.answers,
            },
          };
        }
      } catch {
        /* offline */
      }
      if (cancelled) return;
      const merged = mergeSessions(localOk, remote, fresh);
      merged.answers = { ...fresh.answers, ...merged.answers };
      merged.answerSheet = answerSheet;
      merged.timeByQuestion = { ...fresh.timeByQuestion, ...(merged.timeByQuestion ?? {}) };
      if (!merged.visited.includes(questions[merged.currentIndex]?.id ?? "")) {
        const id = questions[merged.currentIndex]?.id;
        if (id) merged.visited = [...new Set([...merged.visited, id])];
      }
      setSession(merged);
      setHydrated(true);
      if (merged.timed && merged.secondsLeft != null) {
        firedWarningsRef.current = seedFiredTimerWarnings(merged.secondsLeft);
        warningsSeeded.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contentReady, examId, timed, answerSheet, questionIds, questions, examSeconds, loadError]);

  // If a fresh timed session starts at full duration, allow all thresholds later.
  useEffect(() => {
    if (!hydrated || !session?.timed || warningsSeeded.current) return;
    if (session.secondsLeft != null) {
      firedWarningsRef.current = seedFiredTimerWarnings(session.secondsLeft);
      warningsSeeded.current = true;
    }
  }, [hydrated, session?.timed, session?.secondsLeft]);

  useEffect(() => {
    if (!hydrated || !session) return;
    saveSession(session);
  }, [session, hydrated]);

  useEffect(() => {
    if (!hydrated || !session || submitted.current) return;
    if (remoteTimer.current) clearTimeout(remoteTimer.current);
    remoteTimer.current = setTimeout(() => {
      void upsertMockExamProgress({
        examId,
        examTitle: exam?.title ?? examId,
        session,
        pointsTotal: exam?.pointsTotal,
      })
        .then(() => setSaveError(null))
        .catch(() => {
          setSaveError("Could not sync progress: your work is still saved on this device.");
        });
    }, 1200);
    return () => {
      if (remoteTimer.current) clearTimeout(remoteTimer.current);
    };
  }, [session, hydrated, examId, exam?.title]);

  useEffect(() => {
    if (!hydrated || phase !== "exam") return;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      setSession((prev) => {
        if (!prev) return prev;
        const qid = questions[prev.currentIndex]?.id;
        const timeByQuestion = qid
          ? {
              ...(prev.timeByQuestion ?? {}),
              [qid]: (prev.timeByQuestion?.[qid] ?? 0) + 1,
            }
          : (prev.timeByQuestion ?? {});
        if (prev.timed && prev.secondsLeft != null) {
          if (prev.secondsLeft <= 1) {
            return { ...prev, secondsLeft: 0, timeByQuestion };
          }
          return { ...prev, secondsLeft: prev.secondsLeft - 1, timeByQuestion };
        }
        return { ...prev, timeByQuestion };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [hydrated, phase, questions]);

  const submit = useCallback(
    (elapsed?: number) => {
      if (submitted.current || !sessionRef.current) return;
      submitted.current = true;
      if (remoteTimer.current) clearTimeout(remoteTimer.current);
      const s = sessionRef.current;
      const totalSeconds = examSecondsRef.current;
      const secondsTaken =
        elapsed ?? (s.timed && s.secondsLeft != null ? totalSeconds - s.secondsLeft : null);
      try {
        sessionStorage.setItem(
          answersStorageKey(examId),
          JSON.stringify({
            answers: s.answers,
            timed: s.timed,
            secondsTaken,
            timeByQuestion: s.timeByQuestion ?? {},
            flagged: s.flagged,
          }),
        );
      } catch {
        /* review falls back */
      }
      // Final backup of marks before review converts the row to submitted.
      void upsertMockExamProgress({
        examId,
        examTitle: exam?.title ?? examId,
        session: s,
        pointsTotal: exam?.pointsTotal,
      }).catch(() => undefined);
      clearSession(examId);
      navigate({ to: "/mock-exams/$examId/review", params: { examId } });
    },
    [examId, navigate, exam?.title, exam?.pointsTotal],
  );

  useEffect(() => {
    if (!session?.timed || session.secondsLeft !== 0 || submitted.current) return;
    submit(examSecondsRef.current);
  }, [session?.secondsLeft, session?.timed, submit]);

  const patch = useCallback((updater: (prev: MockExamSession) => MockExamSession) => {
    setSession((prev) => (prev ? updater(prev) : prev));
  }, []);

  const goTo = useCallback(
    (index: number) => {
      patch((prev) => {
        const id = questions[index]?.id;
        const visited = id && !prev.visited.includes(id) ? [...prev.visited, id] : prev.visited;
        return { ...prev, currentIndex: index, visited };
      });
      setPhase("exam");
      setAnnotationMode(false);
    },
    [patch, questions],
  );

  const toggleMark = useCallback(
    (questionNumber: number, statementIndex: number) => {
      const qItem = questions[questionNumber - 1];
      if (!qItem) return;
      patch((prev) => {
        const marks = [...(prev.answers[qItem.id] ?? [false, false, false, false, false])];
        marks[statementIndex] = !marks[statementIndex];
        const visited = prev.visited.includes(qItem.id)
          ? prev.visited
          : [...prev.visited, qItem.id];
        return {
          ...prev,
          answers: { ...prev.answers, [qItem.id]: marks },
          visited,
        };
      });
    },
    [patch, questions],
  );

  const toggleFlag = useCallback(() => {
    if (!session) return;
    const id = questions[session.currentIndex]?.id;
    if (!id) return;
    patch((prev) => {
      const has = prev.flagged.includes(id);
      return {
        ...prev,
        flagged: has ? prev.flagged.filter((x) => x !== id) : [...prev.flagged, id],
      };
    });
  }, [patch, questions, session]);

  const setNotes = useCallback(
    (value: string) => {
      if (!session) return;
      const id = questions[session.currentIndex]?.id;
      if (!id) return;
      patch((prev) => ({
        ...prev,
        notes: { ...prev.notes, [id]: value },
      }));
    },
    [patch, questions, session],
  );

  const setAnnotations = useCallback(
    (strokes: AnnotationStroke[]) => {
      if (!session) return;
      const id = questions[session.currentIndex]?.id;
      if (!id) return;
      patch((prev) => ({
        ...prev,
        annotations: { ...prev.annotations, [id]: strokes },
      }));
    },
    [patch, questions, session],
  );

  const openPanel = useCallback((panel: Exclude<RightPanel, null>) => {
    setAnnotationMode(false);
    setRightPanel(panel);
  }, []);

  const toggleDraw = useCallback(() => {
    setRightPanel(null);
    setAnnotationMode((v) => !v);
  }, []);

  useEffect(() => {
    if (phase !== "exam" || !session) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT" || (e.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        goTo(Math.min(questions.length - 1, session.currentIndex + 1));
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        goTo(Math.max(0, session.currentIndex - 1));
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFlag();
      } else if (e.key === "Escape" && annotationMode) {
        e.preventDefault();
        setAnnotationMode(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, session, questions.length, goTo, toggleFlag, annotationMode]);

  const flaggedSet = useMemo(() => new Set(session?.flagged ?? []), [session?.flagged]);
  const visitedSet = useMemo(() => new Set(session?.visited ?? []), [session?.visited]);

  const marksByNumber = useMemo(() => {
    const map: Record<number, boolean[]> = {};
    if (!session) return map;
    for (const item of questions) {
      map[item.index] = session.answers[item.id] ?? [false, false, false, false, false];
    }
    return map;
  }, [questions, session]);

  const flaggedNumbers = useMemo(() => {
    const set = new Set<number>();
    for (const item of questions) {
      if (flaggedSet.has(item.id)) set.add(item.index);
    }
    return set;
  }, [questions, flaggedSet]);

  if (needsAuth) {
    const wisoAuth = examTrack === "wiso" || isWisoCuratedMockId(examId);
    const returnTo = wisoAuth ? "/wiso/demo-mock" : "/demo-mock";
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6 font-sans text-foreground">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-semibold tracking-tight">Sign in to take the demo mock</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The free demo course stays open without an account. The full timed demo mock needs a
            free registration first so we can save your attempt.
          </p>
          <div className="mt-6 flex flex-col items-stretch gap-2 sm:flex-row sm:justify-center">
            <LocalizedLink
              to="/signup"
              search={{ returnTo }}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
            >
              Create a free account
            </LocalizedLink>
            <LocalizedLink
              to="/login"
              search={{ returnTo }}
              className="inline-flex items-center justify-center rounded-md border border-border bg-card px-4 py-2.5 text-sm font-semibold hover:bg-secondary"
            >
              Sign in
            </LocalizedLink>
          </div>
          <LocalizedLink
            to={wisoAuth ? "/wiso/demo-practice" : "/demo-practice"}
            className="mt-5 inline-block text-sm font-medium text-muted-foreground underline-offset-4 hover:underline"
          >
            Or try the demo course without registering →
          </LocalizedLink>
        </div>
      </div>
    );
  }

  if (lockMinTier) {
    return (
      <CourseLockedView feature="mock-exams" minTier={lockMinTier} productSlug={lockProductSlug} />
    );
  }

  if (loadError) {
    const wisoLoad = examTrack === "wiso" || isWisoCuratedMockId(examId);
    const custom = isCustomExamId(examId);
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 font-sans text-foreground">
        <p className="text-sm text-muted-foreground">{loadError}</p>
        <Link
          to={
            isHybridMockExamId(examId)
              ? "/hybrid/mock-builder"
              : custom
                ? wisoLoad
                  ? "/wiso/mock-builder"
                  : "/products/custom-mock-builder"
                : wisoLoad
                  ? "/wiso/mock-exams"
                  : "/mock-exams"
          }
          className="rounded-md border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-secondary"
        >
          ←{" "}
          {isHybridMockExamId(examId)
            ? "Hybrid paper"
            : custom
              ? wisoLoad
                ? "WiSo Mock Builder"
                : "Custom Mock Builder"
              : wisoLoad
                ? "WiSo Mock Exams"
                : "Mock Exams"}
        </Link>
      </div>
    );
  }

  if (!hydrated || !session || questions.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background font-sans text-muted-foreground">
        {examTrack === "wiso" ? "Prüfung wird geladen…" : "Loading exam…"}
      </div>
    );
  }

  if (phase === "review") {
    return (
      <div className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <ExamReviewScreen
          questions={questions}
          answers={session.answers}
          flagged={flaggedSet}
          usesAnswerSheet={sessionUsesAnswerSheet(session)}
          onJump={goTo}
          onBack={() => setPhase("exam")}
          onSubmit={() => submit()}
          locale={examTrack === "wiso" ? "de" : "en"}
        />
      </div>
    );
  }

  const q = questions[session.currentIndex];
  const meta = SUBJECT_META[q.subject];
  const subjectName = subjectLabel(q.subject, examTrack === "wiso" ? "de" : "en");
  const isLast = session.currentIndex === questions.length - 1;
  const isFlagged = flaggedSet.has(q.id);
  const secondsLeft = session.secondsLeft ?? examSeconds;
  const timerWarn =
    session.timed && secondsLeft < 5 * 60
      ? "critical"
      : session.timed && secondsLeft < 15 * 60
        ? "warn"
        : null;
  const hasNotes = Boolean(session.notes[q.id]?.trim());
  const hasInk = (session.annotations[q.id]?.length ?? 0) > 0;
  const answered = isQuestionAnswered(session.answers[q.id]);
  const usesAnswerSheet = sessionUsesAnswerSheet(session);
  const currentMarks = session.answers[q.id] ?? [false, false, false, false, false];
  const questionSeconds = session.timeByQuestion?.[q.id] ?? 0;

  return (
    <div className={`flex flex-col ${PRACTICE_PAGE}`}>
      {session.timed && (
        <TimerWarningPlaque
          timed={session.timed}
          secondsLeft={session.secondsLeft}
          firedRef={firedWarningsRef}
        />
      )}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/95 backdrop-blur">
        <div className={PRACTICE_HEADER_INNER}>
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="truncate font-display text-base font-bold">
              {exam?.title ?? (examTrack === "wiso" ? "Probeprüfung" : "Mock Exam")}
            </h1>
            <span
              className={`hidden rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest sm:inline ${meta.badgeClass}`}
            >
              {subjectName}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="text-sm text-muted-foreground tabular-nums">
              {examTrack === "wiso" ? "Aufgabe" : "Question"} {session.currentIndex + 1} /{" "}
              {questions.length}
            </span>
            {session.timed && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-mono text-sm font-semibold tabular-nums",
                  timerWarn === "critical" &&
                    "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400",
                  timerWarn === "warn" &&
                    "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                  !timerWarn && "border-border bg-card",
                )}
                role="timer"
                aria-live={timerWarn === "critical" ? "assertive" : "polite"}
                aria-label={`Time remaining ${formatExamTime(secondsLeft)}`}
              >
                <Timer className="h-3.5 w-3.5 shrink-0" />
                {formatExamTime(secondsLeft)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setPhase("review")}
              className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
            >
              {usesAnswerSheet
                ? examTrack === "wiso"
                  ? "Prüfen"
                  : "Review"
                : examTrack === "wiso"
                  ? "Prüfung beenden"
                  : "Finish exam"}
            </button>
            <ThemeToggle />
            <AuthNav />
          </div>
        </div>
        {saveError && (
          <div className="border-t border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-900 dark:text-amber-200">
            {saveError}
          </div>
        )}
        {annotationMode && (
          <div className="flex items-center justify-center gap-3 border-t border-caramel-deep/30 bg-caramel-deep/10 px-4 py-1.5 text-xs font-medium text-caramel-deep">
            Draw mode on: drag to annotate. Esc or Draw again to exit.
            <button
              type="button"
              onClick={() => setAnnotationMode(false)}
              className="inline-flex items-center gap-1 rounded border border-caramel-deep/40 px-2 py-0.5 font-semibold hover:bg-caramel-deep/15"
            >
              <X className="h-3 w-3" /> {examTrack === "wiso" ? "Beenden" : "Exit"}
            </button>
          </div>
        )}
      </header>

      <div className={cn(PRACTICE_BODY, "pb-24 lg:pb-4")}>
        <aside className="hidden w-72 shrink-0 space-y-4 lg:sticky lg:top-[4.5rem] lg:block 2xl:w-80">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <p className="font-display text-2xl font-semibold tabular-nums tracking-tight">
              {q.index}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{subjectName}</p>
            <p className="mt-3 text-xs tabular-nums text-muted-foreground">
              {examTrack === "wiso" ? "Diese Aufgabe" : "This question"} ·{" "}
              {formatQuestionTime(questionSeconds)}
            </p>
            <button
              type="button"
              onClick={toggleFlag}
              aria-pressed={isFlagged}
              className={cn(
                "mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition-colors",
                isFlagged
                  ? "border-red-600/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
                  : "border-border bg-background hover:bg-secondary",
              )}
            >
              <Flag
                className={cn(
                  "h-3.5 w-3.5",
                  isFlagged
                    ? "fill-red-600 text-red-700 dark:fill-red-400 dark:text-red-300"
                    : "text-taupe",
                )}
              />
              {isFlagged ? "Flagged" : "Flag for review"}
            </button>
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="mb-3 font-display text-sm font-semibold">Questions</h2>
            <QuestionPalette
              questions={questions}
              currentIndex={session.currentIndex}
              answers={session.answers}
              flagged={flaggedSet}
              visited={visitedSet}
              onNavigate={goTo}
              compact
            />
          </div>
        </aside>

        <main className="relative min-w-0 flex-1">
          <div className="mb-4 rounded-2xl border border-border bg-card p-3 shadow-sm lg:hidden">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-muted-foreground">
                {examTrack === "wiso" ? "A" : "Q"}
                {q.index} · {subjectName} · {formatQuestionTime(questionSeconds)}
              </span>
              <button
                type="button"
                onClick={toggleFlag}
                aria-pressed={isFlagged}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold",
                  isFlagged
                    ? "border-red-600/40 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
                    : "border-border bg-background hover:bg-secondary",
                )}
              >
                <Flag
                  className={cn(
                    "h-3 w-3",
                    isFlagged
                      ? "fill-red-600 text-red-700 dark:fill-red-400 dark:text-red-300"
                      : "text-taupe",
                  )}
                />
                Flag
              </button>
            </div>
            <QuestionPalette
              questions={questions}
              currentIndex={session.currentIndex}
              answers={session.answers}
              flagged={flaggedSet}
              visited={visitedSet}
              onNavigate={goTo}
              compact
            />
          </div>

          <div
            className={cn(
              "relative overflow-x-auto overflow-y-visible rounded-2xl border border-border bg-card shadow-sm",
              annotationMode && "select-none ring-2 ring-caramel-deep/40",
            )}
          >
            <div className="relative isolate z-0 min-w-0 p-5 sm:p-8 lg:p-10">
              <ExamQuestionBody q={q} emphasized />

              <ol className="mt-6 divide-y divide-border overflow-visible rounded-xl border border-border bg-background">
                {q.statements.map((s, i) => {
                  const marked = currentMarks[i] === true;
                  return (
                    <li key={s.id} className="px-3 py-3.5 sm:px-4 sm:py-4">
                      <div className="flex items-start gap-2 sm:gap-3">
                        <span className="mt-1 w-6 shrink-0 text-center text-xs font-bold text-muted-foreground">
                          {String.fromCharCode(65 + i)}.
                        </span>
                        <p className="min-w-0 flex-1 text-sm leading-relaxed text-foreground [overflow-wrap:anywhere] sm:text-[15px]">
                          <ExamStatementText q={q} text={s.text} />
                        </p>
                        <div className="flex w-11 shrink-0 justify-center pt-0.5 lg:w-14">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={marked}
                            aria-label={`Mark statement ${String.fromCharCode(65 + i)} as true`}
                            onClick={() => toggleMark(q.index, i)}
                            className={cn(
                              "grid h-11 w-11 place-items-center rounded-lg border-2 transition-all lg:h-6 lg:w-6 lg:rounded",
                              marked
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background hover:border-primary/60",
                            )}
                          >
                            {marked && <Check className="h-5 w-5 lg:h-4 lg:w-4" strokeWidth={3} />}
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <Suspense fallback={null}>
              <AnnotationLayer
                key={q.id}
                enabled={annotationMode}
                strokes={session.annotations[q.id] ?? []}
                onChange={setAnnotations}
              />
            </Suspense>
          </div>

          <nav className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={session.currentIndex === 0}
              onClick={() => goTo(session.currentIndex - 1)}
              className="rounded-md border border-border bg-card px-5 py-2.5 text-sm font-semibold transition-all hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
            >
              {examTrack === "wiso" ? "Zurück" : "Previous"}
            </button>
            {isLast ? (
              <button
                type="button"
                onClick={() => setPhase("review")}
                className="rounded-md bg-caramel-deep px-5 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-110"
              >
                {examTrack === "wiso" ? "Prüfung beenden" : "Finish exam"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => goTo(session.currentIndex + 1)}
                className="rounded-md bg-foreground px-5 py-2.5 text-sm font-semibold text-background transition-all hover:opacity-90"
              >
                {examTrack === "wiso" ? "Weiter" : "Next"}
              </button>
            )}
          </nav>
        </main>

        <aside className="fixed inset-x-0 bottom-0 z-30 flex flex-row items-stretch justify-around gap-1 border-t border-border bg-background/95 px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur sm:gap-2 lg:sticky lg:top-[4.5rem] lg:inset-auto lg:bottom-auto lg:h-fit lg:w-16 lg:shrink-0 lg:flex-col lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          {usesAnswerSheet && (
            <ToolRailButton
              label={examTrack === "wiso" ? "Antwortbogen" : "Answer Sheet"}
              short={examTrack === "wiso" ? "Bogen" : "Sheet"}
              active={rightPanel === "sheet"}
              badge={answered}
              onClick={() => (rightPanel === "sheet" ? setRightPanel(null) : openPanel("sheet"))}
            >
              <FileSpreadsheet className="h-5 w-5" />
            </ToolRailButton>
          )}
          <ToolRailButton
            label="Calculator"
            short="Calc"
            active={rightPanel === "calc"}
            onClick={() => (rightPanel === "calc" ? setRightPanel(null) : openPanel("calc"))}
          >
            <Calculator className="h-5 w-5" />
          </ToolRailButton>
          <ToolRailButton
            label="Notes"
            short="Notes"
            active={rightPanel === "notes"}
            badge={hasNotes}
            onClick={() => (rightPanel === "notes" ? setRightPanel(null) : openPanel("notes"))}
          >
            <StickyNote className="h-5 w-5" />
          </ToolRailButton>
          <ToolRailButton
            label="Draw"
            short="Draw"
            active={annotationMode}
            badge={hasInk}
            onClick={toggleDraw}
          >
            <PenLine className="h-5 w-5" />
          </ToolRailButton>
        </aside>
      </div>

      {usesAnswerSheet && (
        <Sheet
          open={rightPanel === "sheet"}
          onOpenChange={(o) => setRightPanel(o ? "sheet" : null)}
        >
          <SheetContent side="right" className="flex w-full flex-col overflow-y-auto sm:max-w-md">
            <SheetHeader className="pr-8 text-left">
              <SheetTitle className="font-display">
                {examTrack === "wiso" ? "Antwortbogen" : "Answer Sheet"}
              </SheetTitle>
              <SheetDescription>
                {examTrack === "wiso"
                  ? "✕ für richtig markieren. Dieselben Markierungen wie bei den Aussagen der Aufgabe."
                  : "Mark ✕ for True. Same marks as the True checkboxes on the question."}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 flex min-h-0 flex-1 flex-col pb-6">
              <ExamAnswerSheet
                marksByNumber={marksByNumber}
                questionCount={questions.length}
                currentQuestion={q.index}
                flaggedNumbers={flaggedNumbers}
                onToggle={toggleMark}
                onNavigate={(n) => {
                  goTo(n - 1);
                }}
                variant={examTrack === "wiso" ? "wiso" : "bbe"}
              />
              <button
                type="button"
                onClick={() => {
                  setRightPanel(null);
                  setPhase("review");
                }}
                className="mt-4 inline-flex w-full items-center justify-center rounded-md bg-caramel-deep px-4 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-110"
              >
                {examTrack === "wiso" ? "Prüfung beenden" : "Finish exam"}
              </button>
            </div>
          </SheetContent>
        </Sheet>
      )}

      <Sheet open={rightPanel === "calc"} onOpenChange={(o) => setRightPanel(o ? "calc" : null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader className="pr-8 text-left">
            <SheetTitle className="font-display">Calculator</SheetTitle>
            <SheetDescription>
              MathPrint-style scientific calculator for timed exam practice (TI-30XS feature set).
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 flex justify-center pb-8">
            <Suspense fallback={<div className="min-h-[20rem]" aria-hidden />}>
              <Ti30MathPrint className="w-full" />
            </Suspense>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={rightPanel === "notes"} onOpenChange={(o) => setRightPanel(o ? "notes" : null)}>
        <SheetContent side="right" className="flex w-full flex-col sm:max-w-md">
          <SheetHeader className="pr-8 text-left">
            <SheetTitle className="font-display">Notes</SheetTitle>
            <SheetDescription>
              Typed notes for question {q.index}. Independent from drawings.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 flex min-h-0 flex-1 flex-col pb-6">
            <ExamNotesPanel
              value={session.notes[q.id] ?? ""}
              onChange={setNotes}
              questionLabel={`Question ${q.index}`}
              className="min-h-[280px] flex-1"
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ToolRailButton({
  children,
  label,
  short,
  active,
  badge,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  short: string;
  active?: boolean;
  badge?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "relative flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[10px] font-semibold transition-colors lg:min-h-0 lg:flex-none lg:px-1.5 lg:py-2.5",
        active
          ? "border-caramel-deep bg-caramel-deep text-white shadow-sm"
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      {children}
      <span className="leading-none">{short}</span>
      {badge && (
        <span
          className={cn(
            "absolute right-1 top-1 h-1.5 w-1.5 rounded-full",
            active ? "bg-white" : "bg-caramel-deep",
          )}
          aria-hidden
        />
      )}
    </button>
  );
}
