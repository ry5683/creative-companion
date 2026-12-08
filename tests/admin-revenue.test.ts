import { describe, expect, it } from "vitest";
import { buildRevenue, money, monthlyAmount, moneyByMonth, summarizeMoney, summarizeSubscriptions, type SubscriptionRow } from "@/lib/admin/revenue";
import { sampleMoney, sampleSubscriptions } from "@/lib/admin/sample";

/** Revenue from Stripe on the admin board (lib/admin/revenue.ts): amounts in cents. */

const now = Date.parse("2026-12-08T12:00:00Z");
const s = (seconds: number) => Math.floor(now / 1000) - seconds;

describe("where the money went", () => {
  it("separates what customers paid, Stripe's fees, refunds and what you keep, and skips payouts", () => {
    const summary = summarizeMoney([
      { created: s(10), type: "charge", amount: 4000, fee: 146, net: 3854 },
      { created: s(10), type: "payment", amount: 2000, fee: 88, net: 1912 },
      { created: s(10), type: "refund", amount: -2000, fee: 0, net: -2000 },
      { created: s(10), type: "stripe_fee", amount: -42, fee: 0, net: -42 },
      { created: s(10), type: "adjustment", amount: -1500, fee: 1500, net: -3000 },
      { created: s(10), type: "payout", amount: -9000, fee: 0, net: -9000 },
    ]);
    expect(summary).toMatchObject({ gross: 6000, processingFees: 146 + 88 + 1500, stripeCharges: 42, refunds: 2000, adjustments: -1500, payments: 2 });
    expect(summary.net).toBe(3854 + 1912 - 2000 - 42 - 3000);
    expect(summary.stripeShare).toBeCloseTo((146 + 88 + 1500 + 42) / 6000);
    expect(summarizeMoney([]).stripeShare).toBeNull();
  });

  it("lists the last six months, oldest first, empty ones too", () => {
    const months = moneyByMonth([{ created: Date.parse("2026-10-05T00:00:00Z") / 1000, type: "charge", amount: 100, fee: 3, net: 97 }], 6, now);
    expect(months.map((m) => m.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(months[3].net).toBe(97);
    expect(months[4].net).toBe(0);
  });
});

describe("subscriptions", () => {
  const sub = (p: Partial<SubscriptionRow>): SubscriptionRow => ({
    status: "active",
    customer: "cus_1",
    created: s(90 * 86_400),
    canceledAt: null,
    endedAt: null,
    cancelAtPeriodEnd: false,
    items: [{ lookupKey: "creator_monthly", unitAmount: 2000, interval: "month", intervalCount: 1, quantity: 1 }],
    ...p,
  });

  it("spreads a yearly price over twelve months", () => {
    expect(monthlyAmount(sub({ items: [{ lookupKey: "studio_yearly", unitAmount: 40000, interval: "year", intervalCount: 1, quantity: 1 }] }))).toBeCloseTo(40000 / 12);
  });

  it("counts MRR from paying subscriptions only, per plan, and churn over the period", () => {
    const since = s(28 * 86_400);
    const summary = summarizeSubscriptions(
      [
        sub({}),
        sub({ status: "past_due" }),
        sub({ status: "trialing" }),
        sub({ status: "canceled", endedAt: s(5 * 86_400) }),
        sub({ status: "canceled", endedAt: s(200 * 86_400) }),
        sub({ created: s(3 * 86_400), items: [{ lookupKey: "studio_monthly", unitAmount: 4000, interval: "month", intervalCount: 1, quantity: 1 }] }),
      ],
      since,
    );
    expect(summary.mrr).toBe(2000 + 2000 + 4000);
    expect(summary).toMatchObject({ paying: 3, trialing: 1, pastDue: 1, canceled: 1, started: 1 });
    // Paying at the start: the two older Creator subscriptions plus the one that ended.
    expect(summary.churn).toBeCloseTo(1 / 3);
    expect(summary.plans[0]).toMatchObject({ plan: "Creator", interval: "month", subscribers: 2, mrr: 4000 });
  });

  it("builds the whole revenue view from the sample", () => {
    const revenue = buildRevenue({ money: sampleMoney(now), subs: sampleSubscriptions(now), days: 28, mode: "sample", truncated: false }, now);
    expect(revenue.subscriptions.paying).toBe(6);
    expect(revenue.period.gross).toBeGreaterThan(0);
    expect(revenue.period.net).toBeLessThan(revenue.period.gross);
    expect(revenue.months).toHaveLength(6);
    expect(money(123456)).toBe("$1,235");
    expect(money(4000)).toBe("$40.00");
  });
});
