import { describe, expect, it } from "vitest";
import {
  buildDailySignupRows,
  type DailyReportAuthUser,
  type DailyReportProfile,
} from "@/lib/daily-signup-report.server";
import { template } from "@/lib/email-templates/daily-signup-report";

const NOW = new Date("2026-12-12T08:00:00.000Z");

function user(id: string, createdAt: string, metadata: Record<string, unknown> = {}): DailyReportAuthUser {
  return {
    id,
    created_at: createdAt,
    email: `${id}@example.com`,
    user_metadata: metadata,
  };
}

describe("daily signup report", () => {
  it("always sends to the requested school inbox", () => {
    expect(template.to).toBe("info@bbe-school.com");
  });

  it("includes every signup in exactly the previous 24 hours, newest first", () => {
    const users = [
      user("old", "2026-12-10T08:00:00.000Z"),
      user("boundary", "2026-12-11T08:00:00.000Z"),
      user("newest", "2026-12-12T07:59:59.000Z"),
      user("future", "2026-12-12T08:00:00.000Z"),
    ];

    const rows = buildDailySignupRows(users, [], NOW);
    expect(rows.map((row) => row.email)).toEqual([
      "newest@example.com",
      "boundary@example.com",
    ]);
  });

  it("includes every signup since a requested earlier report", () => {
    const users = [
      user("before", "2026-12-12T15:48:09.000Z"),
      user("boundary", "2026-12-12T15:48:10.233Z"),
      user("latest", "2026-12-15T19:59:59.000Z"),
    ];

    const rows = buildDailySignupRows(
      users,
      [],
      new Date("2026-12-15T20:00:00.000Z"),
      new Date("2026-12-12T15:48:10.233Z"),
    );
    expect(rows.map((row) => row.email)).toEqual([
      "latest@example.com",
      "boundary@example.com",
    ]);
  });

  it("reports names and phone numbers supplied during signup", () => {
    const users = [
      user("one", "2026-12-12T07:00:00.000Z", {
        full_name: "Daria Spivak",
        phone: "+491622724835",
      }),
      user("two", "2026-12-12T06:00:00.000Z", { name: "Metadata Name" }),
    ];
    const profiles: DailyReportProfile[] = [
      { user_id: "two", display_name: "Profile Name", signup_country: "AT" },
    ];

    const rows = buildDailySignupRows(users, profiles, NOW);
    expect(rows[0]).toMatchObject({
      name: "Daria Spivak",
      phone: "+491622724835",
      country: "Germany",
    });
    expect(rows[1]).toMatchObject({ name: "Profile Name", country: "Austria" });
    expect(rows[1]?.phone).toBeUndefined();
  });
});
