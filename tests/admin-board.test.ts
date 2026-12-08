import { describe, expect, it } from "vitest";
import { buildBoard, funnelSteps, monthlyRevenue, planLabel } from "@/lib/admin/board";
import { costOf, dollars, kindName } from "@/lib/admin/costs";
import { samplePeople, sampleUsage } from "@/lib/admin/sample";
import type { RawPerson } from "@/lib/admin/types";

/**
 * The admin board's numbers (lib/admin/board.ts): plans in plain words,
 * AI cost, features and the way in. The database side is tested in
 * supabase-rls.test.ts ("the admin board").
 */

const now = Date.parse("2026-12-08T12:00:00Z");
const someone = (p: Partial<RawPerson>): RawPerson => ({ ...samplePeople(now)[3], ...p });

describe("plans in plain words", () => {
  it("never mixes up the free trial and the Free plan", () => {
    expect(planLabel(someone({ source: "trial", trialEndsAt: "2026-12-15T12:00:00Z" }), now)).toMatchObject({
      kind: "trial",
      name: "Free trial",
      detail: "Studio for free, ends Dec 15 (7 days left)",
    });
    expect(planLabel(someone({ source: "free", trialEndsAt: "2026-12-01T12:00:00Z" }), now)).toMatchObject({
      kind: "free",
      name: "Free",
      detail: "Free plan, trial ended Dec 1",
    });
  });

  it("says when a payment failed, a plan was canceled, or someone hasn't started", () => {
    const paid = { source: "paid" as const, paidPlan: "studio" as const, status: "active", interval: "month" as const, periodEnd: "2027-01-06T12:00:00Z" };
    expect(planLabel(someone(paid), now)).toMatchObject({ name: "Studio", detail: "Paid monthly, renews Jan 6, 2027", warn: false });
    expect(planLabel(someone({ ...paid, status: "past_due" }), now)).toMatchObject({ warn: true });
    expect(planLabel(someone({ ...paid, cancelAtPeriodEnd: true }), now).detail).toBe("Canceled, ends Jan 6, 2027");
    expect(planLabel(someone({ source: "tester" }), now).name).toBe("Tester");
    expect(planLabel(someone({ source: "none" }), now).name).toBe("Not started");
  });

  it("counts a yearly plan as a twelfth a month, and nothing while unpaid", () => {
    expect(monthlyRevenue({ source: "paid", paidPlan: "studio", interval: "year", status: "active" })).toBeCloseTo(400 / 12);
    expect(monthlyRevenue({ source: "paid", paidPlan: "creator", interval: "month", status: "active" })).toBe(20);
    expect(monthlyRevenue({ source: "paid", paidPlan: "creator", interval: "month", status: "trialing" })).toBe(0);
    expect(monthlyRevenue({ source: "trial", paidPlan: "free", interval: null, status: "none" })).toBe(0);
  });
});

describe("AI cost", () => {
  it("prices the main and small models from tokens, and leaves voice notes unpriced", () => {
    expect(costOf("carousel", 1_000_000, 100_000)).toBeCloseTo(2 + 1);
    expect(costOf("match", 1_000_000, 1_000_000)).toBeCloseTo(0.6);
    expect(costOf("transcribe", 1_000_000, 1_000_000)).toBe(0);
    expect(dollars(0.4)).toBe("$0.40");
    expect(dollars(1234.5)).toBe("$1,235");
    expect(kindName("carousel")).toBe("Social posts");
    expect(kindName("newthing")).toBe("Newthing");
  });
});

describe("the board", () => {
  it("adds up people, plans, features and the way in", () => {
    const board = buildBoard({ people: samplePeople(now), usage: sampleUsage(28, now), site: null, feedbackOpen: 2, days: 28, sample: true }, now);
    expect(board.overview.people).toBe(6);
    expect(board.overview.plans).toMatchObject({ paid: 2, trial: 1, free: 1, tester: 1, none: 1, creator: 1, studio: 1 });
    expect(board.overview.expectedMonthly).toBeCloseTo(40 + 200 / 12);
    expect(board.features[0].name).toBe("Social posts");
    expect(board.people.find((p) => p.email === "wren@hollis.example")?.topKinds[0]).toEqual({ name: "Social posts", calls: 64 });
    expect(board.daily[0].day >= board.daily.at(-1)!.day).toBe(true);
  });

  it("measures each step of the way in against the one before", () => {
    const steps = funnelSteps({ accounts: 10, signedIn: 8, madeShoot: 4, approved: 0, cameBack: 0 });
    expect(steps.map((s) => s.fromPrevious)).toEqual([null, 0.8, 0.5, 0, null]);
  });
});
