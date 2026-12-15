import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

const ReportRequest = z
  .object({
    report: z.literal("daily-signups"),
    since: z.string().datetime().optional(),
  })
  .strict();

export const Route = createFileRoute("/api/public/jobs/daily-signup-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;

        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Invalid JSON body" }, { status: 400 });
        }
        const parsed = ReportRequest.safeParse(body);
        if (!parsed.success) {
          return Response.json({ error: "Invalid report request" }, { status: 400 });
        }

        const now = new Date();
        const since = parsed.data.since ? new Date(parsed.data.since) : undefined;
        if (since && since.getTime() > now.getTime()) {
          return Response.json({ error: "The report start must be in the past" }, { status: 400 });
        }

        const { sendDailySignupReport } = await import("@/lib/daily-signup-report.server");
        const result = await sendDailySignupReport(now, since);
        console.log("[daily-signup-report] completed", {
          count: result.count,
          windowEnd: result.windowEnd,
          sent: result.sent,
        });

        // Never return recipient or signup PII from this public route.
        return Response.json(result);
      },
    },
  },
});
