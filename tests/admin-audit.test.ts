import { describe, expect, it } from "vitest";
import { actorLabel, alertEmail, alertPush, eventTitle, subjectLabel, type AuditEvent } from "@/lib/admin/audit";

const event = (e: Partial<AuditEvent> & Pick<AuditEvent, "what" | "actor">): AuditEvent => ({
  id: 1,
  at: "2026-12-08T20:00:00Z",
  subjectEmail: "bob@example.com",
  detail: {},
  actorEmail: null,
  actorRole: null,
  ...e,
});

describe("security alerts in plain words", () => {
  it("say what changed", () => {
    expect(eventTitle(event({ what: "granted_plan", actor: "dashboard", detail: { from: null, to: "tester" } }))).toBe("Made a tester");
    expect(eventTitle(event({ what: "granted_plan", actor: "dashboard", detail: { from: "tester", to: null } }))).toBe("Stopped being a tester");
    expect(eventTitle(event({ what: "granted_plan", actor: "dashboard", detail: { from: null, to: "studio" } }))).toBe("Given Studio for free");
    expect(eventTitle(event({ what: "sign_in_added", actor: "auth", detail: { provider: "google" } }))).toBe("Google sign-in added");
    expect(eventTitle(event({ what: "email", actor: "dashboard", detail: { from: "a@x.com", to: "b@x.com" } }))).toBe("Email changed from a@x.com to b@x.com");
    expect(eventTitle(event({ what: "banned", actor: "auth", detail: { from: null, to: null } }))).toBe("Unblocked");
    expect(
      eventTitle(event({ what: "allowance", actor: "dashboard", detail: { table: "plan_limits", plan: "creator", changes: { ai_calls_per_day: { from: 40, to: 60 } } } })),
    ).toBe("Changed the Creator plan's allowance: ai calls per day 40 to 60");
    expect(eventTitle(event({ what: "something_new", actor: "other" }))).toBe("something new");
  });

  it("say who did it", () => {
    expect(actorLabel(event({ what: "email", actor: "dashboard" }))).toMatch(/Supabase dashboard/);
    expect(actorLabel(event({ what: "paid_plan", actor: "server" }))).toMatch(/Stripe/);
    expect(actorLabel(event({ what: "email", actor: "secret_key" }))).toMatch(/secret key/);
    expect(actorLabel(event({ what: "email", actor: "account", actorEmail: "eve@x.com" }))).toBe("Another account (eve@x.com)");
    expect(actorLabel(event({ what: "email", actor: "weird", actorRole: "someone" }))).toMatch(/\(someone\)/);
    expect(subjectLabel(event({ what: "allowance", actor: "dashboard" }))).toBe("Everyone");
  });

  it("make one email and one short notification for any number of alerts", () => {
    const one = alertEmail([event({ what: "admin_added", actor: "dashboard" })], "https://cc.app");
    expect(one.subject).toBe("Security alert: Made an admin (can open the admin board's data) (bob@example.com)");
    expect(one.text).toContain("https://cc.app/admin#security");
    const many = [event({ what: "admin_added", actor: "dashboard" }), event({ id: 2, what: "password_set", actor: "secret_key" })];
    expect(alertEmail(many, "https://cc.app").subject).toBe("Security alert: 2 changes to accounts you didn't make");
    const push = alertPush(many);
    expect(push).toMatchObject({ title: "2 security alerts", path: "/admin#security", tag: "security" });
    expect(push.body).toMatch(/And 1 more\.$/);
  });
});
