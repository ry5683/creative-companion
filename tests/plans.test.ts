import Stripe from "stripe";
import { afterEach, describe, expect, it } from "vitest";
import { readMyPlan, requireFeature, requireOutputs } from "@/lib/billing/plan";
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
    expect(priceLabel("creator", "month")).toBe("$15/mo");
    expect(priceLabel("studio", "year")).toBe("$31/mo, billed $372 yearly");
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
