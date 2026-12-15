import { resolveAdminCountry } from "@/lib/countries";
import { sendTemplateEmail } from "@/lib/email-templates/send-email";

const REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;
const AUTH_PAGE_SIZE = 200;
const MAX_AUTH_PAGES = 50;

export interface DailyReportAuthUser {
  id: string;
  email?: string | null;
  created_at: string;
  phone?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export interface DailyReportProfile {
  user_id: string;
  display_name: string | null;
  signup_country: string | null;
}

export interface DailySignupRow {
  name?: string;
  email?: string;
  phone?: string;
  country?: string;
  signedUpAt?: string;
}

function cleanString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function formatUtc(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function buildDailySignupRows(
  users: DailyReportAuthUser[],
  profiles: DailyReportProfile[],
  now: Date,
  since?: Date,
): DailySignupRow[] {
  const endMs = now.getTime();
  const startMs = since?.getTime() ?? endMs - REPORT_WINDOW_MS;
  const profileMap = new Map(profiles.map((profile) => [profile.user_id, profile]));

  return users
    .filter((user) => {
      const createdMs = Date.parse(user.created_at);
      return Number.isFinite(createdMs) && createdMs >= startMs && createdMs < endMs;
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .map((user) => {
      const profile = profileMap.get(user.id);
      const metadata = user.user_metadata ?? {};
      const phone = cleanString(metadata["phone"]) ?? cleanString(user.phone);
      const name =
        cleanString(profile?.display_name) ??
        cleanString(metadata["full_name"]) ??
        cleanString(metadata["name"]);
      const email = cleanString(user.email);
      const country = resolveAdminCountry({
        signupCountry: profile?.signup_country ?? null,
        phone: phone ?? null,
      });

      return {
        ...(name ? { name } : {}),
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
        ...(country ? { country } : {}),
        signedUpAt: formatUtc(user.created_at),
      };
    });
}

async function listRecentAuthUsers(now: Date, since?: Date): Promise<DailyReportAuthUser[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const startMs = since?.getTime() ?? now.getTime() - REPORT_WINDOW_MS;
  const recent: DailyReportAuthUser[] = [];

  for (let page = 1; page <= MAX_AUTH_PAGES; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: AUTH_PAGE_SIZE,
    });
    if (error) throw error;

    const users = data.users as DailyReportAuthUser[];
    for (const user of users) {
      const createdMs = Date.parse(user.created_at);
      if (Number.isFinite(createdMs) && createdMs >= startMs && createdMs < now.getTime()) {
        recent.push(user);
      }
    }
    if (users.length < AUTH_PAGE_SIZE) break;
  }

  return recent;
}

export async function collectDailySignupRows(now: Date, since?: Date): Promise<DailySignupRow[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const users = await listRecentAuthUsers(now, since);
  if (users.length === 0) return [];

  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("user_id, display_name, signup_country")
    .in("user_id", users.map((user) => user.id));
  if (error) throw error;

  return buildDailySignupRows(users, data ?? [], now, since);
}

export async function sendDailySignupReport(now = new Date(), since?: Date) {
  const signups = await collectDailySignupRows(now, since);
  const date = now.toISOString().slice(0, 10);
  const result = await sendTemplateEmail("daily-signup-report", "info@bbe-school.com", {
    templateData: {
      date,
      ...(since
        ? { periodStart: formatUtc(since.toISOString()), periodEnd: formatUtc(now.toISOString()) }
        : {}),
      signups,
    },
    idempotencyKey: `daily-signup-report-${since ? `since-${since.toISOString()}-` : ""}${now.toISOString().slice(0, 13)}`,
  });

  return {
    ...result,
    count: signups.length,
    windowStart: (since ?? new Date(now.getTime() - REPORT_WINDOW_MS)).toISOString(),
    windowEnd: now.toISOString(),
  };
}
