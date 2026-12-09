import Stripe from "stripe";
import { afterEach, describe, expect, it } from "vitest";
import { readMyPlan, requireFeature, requireOutputs, setupPendingPlan } from "@/lib/billing/plan";
import { customerOfEvent, pickSubscription, readPaidPlan, readWebhook } from "@/lib/billing/stripe";
import { createShoot } from "@/lib/newShoot";
import {
  PLANS,
  atLeast,
  monthsFreeYearly,
  planFor,
  planForOutput,
  planFromLookupKey,
  priceLabel,
  priceLookupKey,
} from "@/lib/plans";
import { useTempDataDir } from "./helpers";

/** The plans (lib/plans.ts), their checks on the server (lib/billing/plan.ts) and reading Stripe (lib/billing/stripe.ts). */

describe("the plans", () => {
  it("go up in what they allow, and never charge for the companion", () => {
    expect(PLANS.free.shootsPerMonth).toBeLessThan(PLANS.creator.shootsPerMonth);
    expect(PLANS.creator.shootsPerMonth).toBeLessThan(PLANS.studio.shootsPerMonth);
    for (const feature of PLANS.creator.features) expect(PLANS.studio.features.has(feature)).toBe(true);
    expect(PLANS.free.highlights.join(" ")).toMatch(/companion/);
  });

  it("name the cheapest plan for each feature and kind of post", () => {
    expect(planFor("editorPlugins")).toBe("creator");
    expect(planFor("reviewLinks")).toBe("studio");
    expect(planForOutput("carousel")).toBe("free");
    expect(planForOutput("reel")).toBe("creator");
    expect(atLeast("studio", "creator")).toBe(true);
    expect(atLeast("free", "creator")).toBe(false);
  });

  it("show prices, with about two months free when paying yearly", () => {
    expect(priceLabel("creator", "month")).toBe("$20/mo");
    expect(priceLabel("studio", "year")).toBe("$33/mo, billed $400 yearly");
    expect(priceLabel("free", "year")).toBe("Free");
    expect(monthsFreeYearly("creator")).toBe(2);
    expect(monthsFreeYearly("studio")).toBe(2);
  });

  it("match Stripe prices by lookup key, and nothing else", () => {
    expect(priceLookupKey("studio", "year")).toBe("studio_yearly");
    expect(planFromLookupKey("creator_monthly")).toEqual({ plan: "creator", interval: "month" });
    expect(planFromLookupKey("free_monthly")).toBeNull();
    expect(planFromLookupKey(null)).toBeNull();
    expect(readPaidPlan("studio")).toBe("studio");
    expect(readPaidPlan("free")).toBeNull();
  });
});

describe("checks on the server", () => {
  useTempDataDir();

  it("refuse a feature or kind of post the plan doesn't have, naming the plan that does", async () => {
    await expect(requireFeature("editorPlugins", "free")).rejects.toMatchObject({ status: 402, code: "NEEDS_CREATOR" });
    await expect(requireFeature("weekPlanner", "creator")).rejects.toMatchObject({ code: "NEEDS_STUDIO" });
    await expect(requireFeature("weekPlanner", "studio")).resolves.toBeUndefined();
    expect(() => requireOutputs(["carousel", "blog"], "free")).toThrow(/Creator/);
    expect(() => requireOutputs(["carousel", "blog", "reel"], "creator")).not.toThrow();
  });

  it("treat the local app as Studio with nothing counted", async () => {
    await expect(requireFeature("clientVoices")).resolves.toBeUndefined();
  });

  it("make Free shoots with just the social post, and refuse a blog post up front", async () => {
    const shoot = await createShoot({ name: "Barn", plan: "free" });
    expect(shoot.make).toEqual(["carousel"]);
    await expect(createShoot({ name: "Barn", make: ["blog"], plan: "free" })).rejects.toMatchObject({ code: "NEEDS_CREATOR" });
    expect((await createShoot({ name: "Barn", plan: "creator" })).make).toBeUndefined();
  });

  it("read the database's plan answer defensively", () => {
    const plan = readMyPlan({ plan: "creator", source: "paid", shootsUsed: "4", shootsLimit: 30, interval: "week" }, true);
    expect(plan).toMatchObject({ plan: "creator", source: "paid", shootsUsed: 4, shootsLimit: 30, interval: null, billingOn: true });
    expect(readMyPlan({ plan: "platinum", source: "hacked" }, false)).toMatchObject({ plan: "free", source: "free" });
    expect(readMyPlan({ plan: "studio", source: "tester", shootsLimit: 1000, aiLimit: 600 }, true)).toMatchObject({
      plan: "studio",
      source: "tester",
      shootsLimit: 1000,
      aiLimit: 600,
    });
  });
});

/** A Stripe subscription with just what the app reads. */
function sub(id: string, status: string, lookupKey: string | null, created: number, extra: Partial<Stripe.Subscription> = {}): Stripe.Subscription {
  return {
    id,
    status,
    created,
    cancel_at_period_end: false,
    cancel_at: null,
    items: { data: [{ price: { lookup_key: lookupKey }, current_period_end: 1_800_000_000 }] },
    ...extra,
  } as unknown as Stripe.Subscription;
}

describe("reading Stripe", () => {
  const before = { ...process.env };
  afterEach(() => {
    process.env = { ...before };
  });

  it("picks the highest plan still paid for, and Free when none is", () => {
    expect(pickSubscription([sub("sub_a", "active", "creator_monthly", 1), sub("sub_b", "past_due", "studio_yearly", 2)])).toMatchObject({
      subscriptionId: "sub_b",
      plan: "studio",
      interval: "year",
      periodEnd: new Date(1_800_000_000_000).toISOString(),
    });
    expect(pickSubscription([sub("sub_a", "canceled", "studio_monthly", 1), sub("sub_b", "incomplete_expired", "creator_monthly", 5)])).toMatchObject({
      subscriptionId: "sub_b",
      plan: "free",
      status: "incomplete_expired",
    });
    expect(pickSubscription([])).toMatchObject({ plan: "free", status: "none", subscriptionId: null });
    expect(pickSubscription([sub("sub_x", "active", "mystery_price", 1)])).toMatchObject({ plan: "free" });
    expect(pickSubscription([sub("sub_c", "active", "creator_monthly", 1, { cancel_at_period_end: true })])).toMatchObject({ cancelAtPeriodEnd: true });
  });

  it("only acts on events that can change a plan, for their customer", () => {
    const event = (type: string, object: unknown) => ({ type, data: { object } }) as unknown as Stripe.Event;
    expect(customerOfEvent(event("customer.subscription.updated", { customer: "cus_1" }))).toBe("cus_1");
    expect(customerOfEvent(event("checkout.session.completed", { customer: { id: "cus_2" } }))).toBe("cus_2");
    expect(customerOfEvent(event("charge.refunded", { customer: "cus_1" }))).toBeNull();
    expect(customerOfEvent(event("invoice.paid", { customer: null }))).toBeNull();
  });

  it("accepts a webhook only with Stripe's signature", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const payload = JSON.stringify({ id: "evt_1", object: "event", type: "customer.subscription.updated", data: { object: { customer: "cus_1" } } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_test" });
    expect(readWebhook(payload, signature).id).toBe("evt_1");
    expect(() => readWebhook(payload, Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_other" }))).toThrow(/didn't match/);
    expect(() => readWebhook(payload.replace("cus_1", "cus_2"), signature)).toThrow(/didn't match/);
    expect(() => readWebhook(payload, null)).toThrow(/Missing/);
  });
});

describe("the plan in the browser", () => {
  const base = {
    plan: "free",
    source: "free",
    paidPlan: "free",
    status: "none",
    interval: null,
    periodEnd: null,
    cancelAtPeriodEnd: false,
    trialEndsAt: null,
    hasBilling: false,
    shootsUsed: 0,
    shootsLimit: 3,
    nextShootFreesAt: null,
    aiUsedToday: 0,
    aiLimit: 25,
    clientVoices: 0,
    billingOn: true,
  } as const;
  const now = Date.parse("2026-12-06T12:00:00Z");

  it("turns a plan refusal into the next plan up, and nothing else into an upgrade", async () => {
    const { upgradeAskFor } = await import("@/lib/planClient");
    expect(upgradeAskFor("NEEDS_STUDIO", "Review links…", "creator")).toEqual({ plan: "studio", message: "Review links…" });
    expect(upgradeAskFor("SHOOT_LIMIT", "All 3", "free")).toMatchObject({ plan: "creator" });
    expect(upgradeAskFor("SHOOT_LIMIT", "All 30", "creator")).toMatchObject({ plan: "studio" });
    expect(upgradeAskFor("SHOOT_LIMIT", "Fair use", "studio")).toBeNull();
    expect(upgradeAskFor("AI_DAILY_LIMIT", "x", "free")).toBeNull();
  });

  it("says where the plan stands in one line", async () => {
    const { planStatusLine } = await import("@/lib/planClient");
    expect(planStatusLine({ ...base, plan: "studio", source: "trial", trialEndsAt: "2026-12-15T12:00:00Z" }, now)).toMatch(
      /^Studio free for 9 more days\. After that you're on Free/,
    );
    expect(planStatusLine({ ...base, plan: "creator", source: "paid", paidPlan: "creator", status: "active", interval: "year", periodEnd: "2027-01-06T00:00:00Z" }, now)).toMatch(
      /^Billed yearly\. Renews Jan [56]\.$/,
    );
    expect(planStatusLine({ ...base, plan: "creator", source: "paid", paidPlan: "creator", status: "active", cancelAtPeriodEnd: true, periodEnd: "2027-01-06T12:00:00Z" }, now)).toMatch(
      /^Ends Jan 6, then you're on Free/,
    );
    expect(planStatusLine({ ...base, plan: "creator", source: "paid", paidPlan: "creator", status: "past_due" }, now)).toMatch(/didn't go through/);
    expect(planStatusLine({ ...base, plan: "studio", source: "tester" }, now)).toMatch(/^Tester account: everything in Studio/);
    expect(planStatusLine({ ...base, trialEndsAt: null }, now)).toMatch(/^The Free plan, free forever\./);
    // After the trial, the Free plan says so, so it's never mistaken for the trial.
    expect(planStatusLine({ ...base, trialEndsAt: "2026-12-01T12:00:00Z" }, now)).toMatch(/^The Free plan, free forever\. Your Studio trial ended Dec 1\./);
    expect(planStatusLine({ ...base, plan: "creator", source: "paid", paidPlan: "creator", status: "trialing", periodEnd: "2026-12-15T12:00:00Z" }, now)).toMatch(
      /^Your first payment is Dec 15/,
    );
  });

  it("names the plan in the account menu", async () => {
    const { planHint } = await import("@/lib/planClient");
    expect(planHint(base, now)).toBe("Free");
    expect(planHint({ ...base, plan: "studio", source: "trial", trialEndsAt: "2026-12-15T12:00:00Z" }, now)).toBe("Trial, 9 days left");
    expect(planHint({ ...base, plan: "studio", source: "trial", trialEndsAt: "2026-12-07T00:00:00Z" }, now)).toBe("Trial, 1 day left");
    expect(planHint({ ...base, plan: "creator", source: "paid", paidPlan: "creator", status: "past_due" }, now)).toBe("Payment failed");
    expect(planHint({ ...base, plan: "studio", source: "tester" }, now)).toBe("Studio");
  });

  it("nudges on Home only when there's something worth knowing", async () => {
    const { planNudge } = await import("@/lib/planClient");
    // Plenty left, or billing not set up: nothing.
    expect(planNudge(base, now)).toBeNull();
    expect(planNudge({ ...base, shootsUsed: 3, billingOn: false }, now)).toBeNull();
    // The last shoot, then none.
    expect(planNudge({ ...base, shootsUsed: 2 }, now)?.text).toMatch(/^One shoot left this month on Free\. Creator gives you 30/);
    expect(planNudge({ ...base, shootsUsed: 3, nextShootFreesAt: "2026-12-20T12:00:00Z" }, now)?.text).toMatch(/frees up Dec 20/);
    expect(planNudge({ ...base, plan: "creator", source: "paid", paidPlan: "creator", status: "active", shootsUsed: 29, shootsLimit: 30 }, now)?.text).toMatch(
      /Studio has no monthly limit/,
    );
    // Studio, testers and gifts are never nudged about shoots.
    expect(planNudge({ ...base, plan: "studio", source: "tester", shootsUsed: 999, shootsLimit: 1000 }, now)).toBeNull();
    expect(planNudge({ ...base, plan: "creator", source: "gift", shootsUsed: 30, shootsLimit: 30 }, now)).toBeNull();
    // The trial: only in its last 3 days, and not once they've picked a plan.
    const trial = { ...base, plan: "studio", source: "trial", shootsLimit: 300 } as const;
    expect(planNudge({ ...trial, trialEndsAt: "2026-12-15T12:00:00Z" }, now)).toBeNull();
    expect(planNudge({ ...trial, trialEndsAt: "2026-12-08T12:00:00Z" }, now)?.text).toMatch(/ends in 2 days/);
    expect(planNudge({ ...trial, trialEndsAt: "2026-12-07T00:00:00Z" }, now)?.text).toMatch(/ends tomorrow/);
    expect(planNudge({ ...trial, paidPlan: "creator", trialEndsAt: "2026-12-07T00:00:00Z" }, now)).toBeNull();
    // A failed payment comes first.
    expect(planNudge({ ...base, plan: "creator", source: "paid", paidPlan: "creator", status: "past_due", hasBilling: true }, now)).toMatchObject({
      urgent: true,
      action: "Fix billing",
    });
  });

  it("carries the trial's free days into checkout when there are enough left", async () => {
    const { trialEndFor } = await import("@/lib/billing/stripe");
    expect(trialEndFor("2026-12-15T12:00:00Z", now)).toBe(Date.parse("2026-12-15T12:00:00Z") / 1000);
    expect(trialEndFor("2026-12-07T12:00:00Z", now)).toBeUndefined();
    expect(trialEndFor(null, now)).toBeUndefined();
    expect(trialEndFor("not a date", now)).toBeUndefined();
  });
});

describe("before the plans migration is run", () => {
  it("treats a hosted account as Free, with nothing counted, so shoots and drafts still work", () => {
    const plan = setupPendingPlan();
    expect(plan.plan).toBe("free");
    expect(plan.shootsUsed).toBe(0);
    expect(plan.shootsLimit).toBe(PLANS.free.shootsPerMonth);
    expect(plan.billingOn).toBe(false);
  });
});

describe("what the plans promise while features are switched off", () => {
  it("doesn't list the monthly report, publishing for you or replies until they're switched on", () => {
    const studio = PLANS.studio.highlights.join(" ");
    expect(studio).not.toMatch(/monthly report/i);
    expect(studio).not.toMatch(/Publish for you|Replies in your voice/);
  });
});

describe("a customer from test mode", () => {
  it("is told apart from other Stripe errors", async () => {
    const { customerMissing } = await import("@/lib/billing/account");
    const missing = new Stripe.errors.StripeInvalidRequestError({ type: "invalid_request_error", code: "resource_missing", message: "No such customer: 'cus_test'" });
    const other = new Stripe.errors.StripeInvalidRequestError({ type: "invalid_request_error", code: "parameter_invalid_empty", message: "x" });
    const permission = new Stripe.errors.StripePermissionError({ type: "invalid_request_error", message: "no" });
    expect(customerMissing(missing)).toBe(true);
    expect(customerMissing(other)).toBe(false);
    expect(customerMissing(permission)).toBe(false);
    expect(customerMissing(new Error("boom"))).toBe(false);
    expect(customerMissing(null)).toBe(false);
  });
});
