import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { AdminMockAttemptReview } from "@/components/admin/AdminMockAttemptReview";
import { DataTable, fmtDate, fmtDuration, StatCard } from "@/components/admin/AdminLayout";
import { UserProgressCharts } from "@/components/admin/UserProgressCharts";
import { HEATMAP_LEVEL_COLORS, accuracyToLevel } from "@/lib/study-progress";
import type { AdminMockRow, AdminUserDetail } from "@/lib/admin-types";
import { formatAmountMinor } from "@/lib/payment-display";
import { whatsAppHref } from "@/lib/phone-country";
import { Button } from "@/components/ui/button";
import { matchesAdminMockKind, type AdminMockKind } from "@/lib/admin-mock-review";

const TABS = [
  "Overview",
  "Payments",
  "Courses",
  "Tasks",
  "Mocks",
  "Practice",
  "Flashcards",
  "Theory",
  "Time",
  "Activity",
] as const;

type Tab = (typeof TABS)[number];

export function UserDetailView({ detail }: { detail: AdminUserDetail }) {
  const [tab, setTab] = useState<Tab>("Overview");
  const p = detail.profile;
  const whatsApp = whatsAppHref(p.phone);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="break-all font-mono text-xl font-bold tracking-tight sm:text-2xl">
          {p.email || "—"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{p.displayName}</p>
        {p.phone ? (
          <p className="mt-1 text-sm text-foreground">
            <span className="text-muted-foreground">Phone · </span>
            {whatsApp ? (
              <a
                href={whatsApp}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-primary hover:underline"
              >
                {p.phone}
              </a>
            ) : (
              <span className="font-mono">{p.phone}</span>
            )}
          </p>
        ) : null}
        <p className="mt-1 text-sm text-foreground">
          <span className="text-muted-foreground">Country · </span>
          <span>{p.country ?? "Unknown"}</span>
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {detail.enrollments.map((e) => (
            <span
              key={e.productSlug}
              className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold capitalize text-primary"
            >
              {e.tier}
            </span>
          ))}
          {p.roles.map((r) => (
            <span
              key={r}
              className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold capitalize"
            >
              {r}
            </span>
          ))}
          <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold">
            Streak {detail.studyProgress.currentStreak}d
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Registered {fmtDate(p.registeredAt)}</span>
          <span>Last seen {fmtDate(p.lastSeenAt)}</span>
          {p.lastPath ? <span className="font-mono">{p.lastPath}</span> : null}
        </div>
      </section>

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
              tab === t
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-foreground hover:bg-secondary"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Overview" && <OverviewTab detail={detail} />}
      {tab === "Payments" && <PaymentsTab detail={detail} />}
      {tab === "Courses" && <CoursesTab detail={detail} />}
      {tab === "Tasks" && <TasksTab detail={detail} />}
      {tab === "Mocks" && <MocksTab detail={detail} />}
      {tab === "Practice" && <PracticeTab detail={detail} />}
      {tab === "Flashcards" && <FlashcardsTab detail={detail} />}
      {tab === "Theory" && <TheoryTab detail={detail} />}
      {tab === "Time" && <TimeTab detail={detail} />}
      {tab === "Activity" && <ActivityTab detail={detail} />}
    </div>
  );
}

function OverviewTab({ detail }: { detail: AdminUserDetail }) {
  const sp = detail.studyProgress;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Tasks passed" value={detail.taskAttempts.filter((t) => t.isPassed).length} />
        <StatCard label="Task attempts" value={detail.taskAttempts.length} />
        <StatCard
          label="Avg accuracy"
          value={sp.averageAccuracy != null ? `${Math.round(sp.averageAccuracy)}%` : "—"}
        />
        <StatCard label="Study time" value={fmtDuration(detail.totals.totalStudyTimeSeconds)} />
        <StatCard label="Mock attempts" value={detail.mocks.filter((m) => m.status === "submitted").length} />
        <StatCard label="Practice sessions" value={detail.totals.practiceSessionsCount} />
        <StatCard label="Flashcards rated" value={detail.totals.flashcardsRated} />
        <StatCard label="Longest streak" value={`${sp.longestStreak}d`} />
      </div>

      <UserProgressCharts detail={detail} />

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Enrollments</h3>
        <DataTable
          columns={[
            { key: "product", label: "Product" },
            { key: "tier", label: "Tier" },
            { key: "date", label: "Enrolled" },
          ]}
          rows={detail.enrollments.map((e) => ({
            product: e.productName,
            tier: e.tier,
            date: fmtDate(e.createdAt),
          }))}
          empty="No enrollments."
        />
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Latest payment</h3>
        {detail.payments[0] ? (
          <PaymentFacts payment={detail.payments[0]} />
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No payments recorded.</p>
        )}
      </section>
    </div>
  );
}

function PaymentsTab({ detail }: { detail: AdminUserDetail }) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Plan</h3>
        <DataTable
          columns={[
            { key: "product", label: "Product" },
            { key: "tier", label: "Tier" },
            { key: "date", label: "Enrolled" },
          ]}
          rows={detail.enrollments.map((e) => ({
            product: e.productName,
            tier: e.tier,
            date: fmtDate(e.createdAt),
          }))}
          empty="No enrollments."
        />
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="mb-3 font-semibold">Payments</h3>
        {detail.payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No card payments recorded
            {detail.enrollments.length > 0 ? " (plan may be promo / grant)." : "."}
          </p>
        ) : (
          <div className="space-y-3">
            {detail.payments.map((p) => (
              <div key={p.id} className="rounded-lg border border-border p-3">
                <PaymentFacts payment={p} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function PaymentFacts({
  payment,
}: {
  payment: AdminUserDetail["payments"][number];
}) {
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <Fact label="Plan" value={`${payment.productName} · ${payment.tier}`} />
      <Fact
        label="Country"
        value={
          payment.payerCountryName
            ? `${payment.payerCountryName}${payment.payerCountryCode ? ` (${payment.payerCountryCode})` : ""}`
            : (payment.payerCountryCode ?? "—")
        }
      />
      <Fact
        label="Method"
        value={
          [
            payment.paymentMethodLabel ?? "—",
            payment.maskedPan,
            payment.promoCode ? `promo ${payment.promoCode}` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        }
      />
      <Fact
        label="When"
        value={fmtDate(payment.paidAt ?? (payment.status === "success" ? payment.createdAt : null))}
      />
      <Fact
        label="Amount"
        value={formatAmountMinor(payment.amountMinor, payment.currencyCode)}
      />
      <Fact label="Status" value={payment.status} />
    </dl>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-0.5">{value || "—"}</dd>
    </div>
  );
}

function CoursesTab({ detail }: { detail: AdminUserDetail }) {
  return (
    <DataTable
      columns={[
        { key: "subject", label: "Subject" },
        { key: "chapter", label: "Chapter" },
        { key: "attempted", label: "Attempted" },
        { key: "passed", label: "Passed" },
        { key: "accuracy", label: "Accuracy" },
      ]}
      rows={detail.subjectStats.flatMap((s) =>
        s.chapters.map((c) => ({
          subject: s.subject,
          chapter: c.chapter,
          attempted: c.attempted,
          passed: c.passed,
          accuracy: `${c.accuracy}%`,
        })),
      )}
      empty="No course progress recorded."
    />
  );
}

function TasksTab({ detail }: { detail: AdminUserDetail }) {
  return (
    <DataTable
      columns={[
        { key: "date", label: "Date" },
        { key: "subject", label: "Subject" },
        { key: "chapter", label: "Chapter" },
        { key: "task", label: "Task" },
        { key: "score", label: "Score" },
        { key: "attempt", label: "#" },
        { key: "time", label: "Time" },
        { key: "passed", label: "Passed" },
        { key: "source", label: "Source" },
      ]}
      rows={[...detail.taskAttempts].reverse().map((t) => ({
        date: fmtDate(t.createdAt),
        subject: t.subject,
        chapter: t.chapter,
        task: t.taskTitle || t.taskKey,
        score: `${t.correctCount}/${t.statementCount}`,
        attempt: t.attemptNumber ?? "—",
        time: fmtDuration(t.durationSeconds),
        passed: t.isPassed ? "Yes" : "No",
        source: t.source,
      }))}
      empty="No task attempts."
    />
  );
}

function MocksTab({ detail }: { detail: AdminUserDetail }) {
  const [reviewMock, setReviewMock] = useState<AdminMockRow | null>(null);
  const [kind, setKind] = useState<AdminMockKind>("all");
  const withAnswers = detail.mocks.filter((m) => m.hasReview).length;

  if (reviewMock) {
    return (
      <AdminMockAttemptReview
        mock={reviewMock}
        userId={detail.profile.userId}
        onBack={() => setReviewMock(null)}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Exam type">
        {([['all', 'All attempts'], ['mock', 'Mock exams'], ['builder', 'Mock Builder']] as const).map(([value, label]) => (
          <Button key={value} size="sm" variant={kind === value ? "default" : "outline"} aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {withAnswers > 0
          ? `${withAnswers} of ${detail.mocks.length} attempt(s) have saved answers — open View answers for the full student review.`
          : detail.mocks.length > 0
            ? "Score totals are shown below. Full answer review needs attempts submitted after answer-saving was enabled (new submits keep marks)."
            : null}
      </p>
      <DataTable
        columns={[
          { key: "date", label: "Date" },
          { key: "exam", label: "Exam" },
          { key: "status", label: "Status" },
          { key: "score", label: "Score" },
          { key: "points", label: "Points" },
          { key: "time", label: "Time" },
          { key: "timed", label: "Timed" },
          { key: "review", label: "Review" },
        ]}
        rows={detail.mocks.filter((m) => matchesAdminMockKind(m.examId, kind)).map((m) => ({
          date: fmtDate(m.completedAt ?? m.startedAt),
          exam: m.examTitle,
          status: m.status,
          score: m.scorePct != null ? `${m.scorePct}%` : "—",
          points: `${m.pointsEarned}/${m.pointsTotal}`,
          time: fmtDuration(m.secondsTaken),
          timed: m.timed ? "Yes" : "No",
          review: m.hasReview ? (
            <Button variant="outline" size="sm"
              type="button"
              onClick={() => setReviewMock(m)}
              className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-sm font-semibold text-primary hover:bg-primary/15"
            >
              Detailed analysis
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground" title="Statement marks were not stored for this attempt">
              Score only
            </span>
          ),
        }))}
        empty="No mock exam data."
      />
    </div>
  );
}

function PracticeTab({ detail }: { detail: AdminUserDetail }) {
  return (
    <DataTable
      columns={[
        { key: "date", label: "Started" },
        { key: "mode", label: "Mode" },
        { key: "subject", label: "Subject" },
        { key: "topic", label: "Topic" },
        { key: "score", label: "Score" },
        { key: "duration", label: "Duration" },
      ]}
      rows={detail.practiceSessions.map((s) => ({
        date: fmtDate(s.startedAt),
        mode: s.mode,
        subject: s.subjectId,
        topic: s.topicId,
        score:
          s.accuracyPct != null
            ? `${s.correctAnswers}/${s.totalQuestions} (${s.accuracyPct}%)`
            : `${s.correctAnswers}/${s.totalQuestions}`,
        duration: fmtDuration(s.durationSeconds),
      }))}
      empty="No practice sessions."
    />
  );
}

function FlashcardsTab({ detail }: { detail: AdminUserDetail }) {
  return (
    <DataTable
      columns={[
        { key: "deck", label: "Deck" },
        { key: "known", label: "Known" },
        { key: "unknown", label: "Unknown" },
        { key: "new", label: "New" },
        { key: "mastery", label: "Mastery" },
        { key: "updated", label: "Last activity" },
      ]}
      rows={detail.flashcards.map((f) => ({
        deck: f.subjectId,
        known: f.known,
        unknown: f.unknown,
        new: f.unset,
        mastery: f.masteryPct != null ? `${f.masteryPct}%` : "—",
        updated: fmtDate(f.lastUpdated),
      }))}
      empty="No flashcard progress synced."
    />
  );
}

function TheoryTab({ detail }: { detail: AdminUserDetail }) {
  return (
    <DataTable
      columns={[
        { key: "subject", label: "Subject" },
        { key: "chapter", label: "Chapter" },
        { key: "section", label: "Section" },
        { key: "time", label: "Time" },
        { key: "scroll", label: "Scroll %" },
        { key: "done", label: "Completed" },
        { key: "updated", label: "Updated" },
      ]}
      rows={detail.theory.map((t) => ({
        subject: t.subject,
        chapter: t.chapterId,
        section: t.sectionId || "—",
        time: fmtDuration(t.timeSeconds),
        scroll: `${t.scrollPct}%`,
        done: t.completed ? "Yes" : "No",
        updated: fmtDate(t.updatedAt),
      }))}
      empty="No theory reading tracked yet."
    />
  );
}

function TimeTab({ detail }: { detail: AdminUserDetail }) {
  const sp = detail.studyProgress;
  const activeDays = sp.days.filter((d) => !d.isFuture && d.statementsAnswered > 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total study time" value={fmtDuration(detail.totals.totalStudyTimeSeconds)} />
        <StatCard label="On tasks" value={fmtDuration(detail.totals.taskDurationSeconds)} />
        <StatCard label="On mocks" value={fmtDuration(detail.totals.mockDurationSeconds)} />
        <StatCard label="On theory" value={fmtDuration(detail.totals.theoryTimeSeconds)} />
      </div>

      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="mb-3 font-semibold">Activity heatmap (last 12 months)</h3>
        <div className="flex flex-wrap gap-1">
          {activeDays.slice(-120).map((d) => {
            const level = accuracyToLevel(d.accuracy);
            return (
              <div
                key={d.date}
                title={`${d.date}: ${d.statementsAnswered} statements, ${d.accuracy != null ? Math.round(d.accuracy) : 0}%`}
                className="h-3 w-3 rounded-sm"
                style={{ backgroundColor: HEATMAP_LEVEL_COLORS[level] }}
              />
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {sp.statementsThisMonth} statements this month · {sp.tasksThisMonth} tasks/questions this month
        </p>
      </section>
    </div>
  );
}

function ActivityTab({ detail }: { detail: AdminUserDetail }) {
  return (
    <DataTable
      columns={[
        { key: "date", label: "When" },
        { key: "type", label: "Event" },
        { key: "subject", label: "Subject" },
        { key: "entity", label: "Entity" },
        { key: "duration", label: "Duration" },
      ]}
      rows={detail.recentActivity.map((e) => ({
        date: fmtDate(e.createdAt),
        type: e.eventType,
        subject: e.subject ?? "—",
        entity: e.entityId ? `${e.entityType ?? ""}:${e.entityId}` : "—",
        duration: e.durationMs != null ? `${Math.round(e.durationMs / 1000)}s` : "—",
      }))}
      empty="No activity events yet."
    />
  );
}

export function UserListRowLink({
  userId,
  children,
  className,
}: {
  userId: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      to="/admin/users/$userId"
      params={{ userId }}
      className={className ?? "font-semibold text-primary hover:underline"}
    >
      {children}
    </Link>
  );
}
