"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "./client";
import { isNativeApp, openInSafariSheet } from "./nativeApp";
import type { BillingInterval, MyPlan, PlanId } from "./plans";

/**
 * The plan, in the browser: reading it, opening the upgrade sheet, and
 * going to Stripe to pay or manage billing. The server decides what each
 * plan may do (lib/billing/plan.ts); this only shows it.
 */

const UPGRADE_EVENT = "cc:upgrade";
const CHANGED_EVENT = "cc:plan-changed";

export interface UpgradeAsk {
  /** The plan that would allow it. */
  plan: Exclude<PlanId, "free">;
  /** What was refused, in the server's words. */
  message: string;
}

/** Turns a refusal from the server (lib/client.ts PLAN_REFUSED_EVENT) into an upgrade ask, or null for any other error. */
export function upgradeAskFor(code: string, message: string, current: PlanId | null): UpgradeAsk | null {
  if (code === "NEEDS_CREATOR") return { plan: "creator", message };
  if (code === "NEEDS_STUDIO") return { plan: "studio", message };
  if (code === "SHOOT_LIMIT") return current === "studio" ? null : { plan: current === "creator" ? "studio" : "creator", message };
  return null;
}

/** Opens the upgrade sheet (components/UpgradeSheet.tsx), wherever it's asked from. */
export function askUpgrade(ask: UpgradeAsk): void {
  window.dispatchEvent(new CustomEvent<UpgradeAsk>(UPGRADE_EVENT, { detail: ask }));
}

/** Runs `listener` for every upgrade ask. Returns a function that stops listening. */
export function onUpgradeAsk(listener: (ask: UpgradeAsk) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<UpgradeAsk>).detail);
  window.addEventListener(UPGRADE_EVENT, handler);
  return () => window.removeEventListener(UPGRADE_EVENT, handler);
}

let cached: Promise<MyPlan> | null = null;

/** The person's plan, fetched once per page load and shared; `fresh` asks again (after a shoot is made, say). */
export function loadPlan(fresh = false): Promise<MyPlan> {
  if (!cached || fresh) {
    cached = api<{ plan: MyPlan }>("/api/billing").then((r) => r.plan);
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
}

/** Tells every usePlan() to read the plan again, e.g. after a shoot used one up. */
export function planChanged(): void {
  cached = null;
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

/**
 * Back from Stripe: asks the server to read the subscription from Stripe
 * now, then tells every usePlan() about the plan it got back.
 */
export async function syncPlan(): Promise<MyPlan> {
  const next = api<{ plan: MyPlan }>("/api/billing/sync", { method: "POST" }).then((r) => r.plan);
  cached = next;
  next.catch(() => {
    cached = null;
  });
  const plan = await next;
  window.dispatchEvent(new Event(CHANGED_EVENT));
  return plan;
}

/** The person's plan, or null while it loads (or if it couldn't be read). `enabled` false: never asks (signed out, say). */
export function usePlan(enabled = true): MyPlan | null {
  const [plan, setPlan] = useState<MyPlan | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const read = () =>
      loadPlan()
        .then((p) => alive && setPlan(p))
        .catch(() => undefined);
    void read();
    window.addEventListener(CHANGED_EVENT, read);
    return () => {
      alive = false;
      window.removeEventListener(CHANGED_EVENT, read);
    };
  }, [enabled]);
  return enabled ? plan : null;
}

/** Goes to Stripe's checkout for a plan (or its billing page, for someone already paying). */
export async function goToCheckout(plan: Exclude<PlanId, "free">, interval: BillingInterval): Promise<void> {
  const { url } = await api<{ url: string }>("/api/billing/checkout", jsonRequest("POST", { plan, interval }));
  await openStripe(url);
}

/** Goes to Stripe's billing page: change plan, card, invoices, cancel. */
export async function goToBilling(): Promise<void> {
  const { url } = await api<{ url: string }>("/api/billing/portal", { method: "POST" });
  await openStripe(url);
}

/**
 * In a browser, Stripe's page replaces this one and sends the person back
 * to /plan. In the iPhone app it opens in a Safari sheet over the app (paying
 * on the web, which US App Store rules allow, docs/ios-app.md); when the
 * sheet closes, the plan page reads the plan from Stripe as if they'd come back.
 */
async function openStripe(url: string): Promise<void> {
  if (!isNativeApp()) {
    window.location.assign(url);
    return;
  }
  const paidBefore = (await loadPlan().catch(() => null))?.source === "paid";
  await openInSafariSheet(url, () => {
    void syncPlan()
      .catch(() => null)
      // A fresh load, so the plan page reads ?plan= as if Stripe had sent them back (PlanSection reads it on mount).
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      .then((now) => window.location.assign(`/plan?plan=${now?.source === "paid" && !paidBefore ? "welcome" : "back"}`));
  });
}

/** Whole days until a date, at least 0. */
export function daysUntil(iso: string | null, now = Date.now()): number {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000));
}

/** "Jan 6", for renewal and trial dates. */
export function shortDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** One line on where the plan stands: the trial's days left, the renewal or end date. */
export function planStatusLine(p: MyPlan, now = Date.now()): string {
  if (p.source === "trial") {
    const days = daysUntil(p.trialEndsAt, now);
    return `Studio free for ${days === 1 ? "1 more day" : `${days} more days`}. After that you're on ${p.paidPlan === "free" ? "Free" : p.paidPlan === "creator" ? "Creator" : "Studio"}, and keep everything you made.`;
  }
  if (p.source === "gift") return "A gift from Creative Companion. Nothing to pay.";
  if (p.source === "tester") return "Tester account: everything in Studio, with a much bigger allowance. Nothing to pay.";
  if (p.source === "paid") {
    if (p.status === "past_due") return "Your last payment didn't go through. Update your card in Manage billing to keep your plan.";
    const how = p.interval === "year" ? "yearly" : "monthly";
    if (p.cancelAtPeriodEnd) return `Ends ${shortDate(p.periodEnd)}, then you're on Free and keep everything you made.`;
    if (p.status === "trialing") return p.periodEnd ? `Your first payment is ${shortDate(p.periodEnd)}, when your free days run out.` : "Free for now. Your first payment comes when your free days run out.";
    return p.periodEnd ? `Billed ${how}. Renews ${shortDate(p.periodEnd)}.` : `Billed ${how}.`;
  }
  // The Free plan, told apart from the free trial: say when the trial ended, so nobody wonders where Studio went.
  if (p.trialEndsAt && Date.parse(p.trialEndsAt) <= now) {
    return `The Free plan, free forever. Your Studio trial ended ${shortDate(p.trialEndsAt)}. Upgrade any time, and cancel any time.`;
  }
  return "The Free plan, free forever. Upgrade any time, and cancel any time.";
}

/** The plan's name as the account menu shows it beside "Plan": "Free", "Studio trial, 9 days", "Creator". */
export function planHint(p: MyPlan, now = Date.now()): string {
  const name = p.plan === "free" ? "Free" : p.plan === "creator" ? "Creator" : "Studio";
  if (p.source === "trial") {
    const days = daysUntil(p.trialEndsAt, now);
    return `Trial, ${days === 1 ? "1 day" : `${days} days`} left`;
  }
  if (p.source === "paid" && p.status === "past_due") return "Payment failed";
  return name;
}

/** Something about the plan worth a quiet line on Home, or null. */
export interface PlanNudge {
  /** Remembered when dismissed, so the same nudge doesn't come back. */
  key: string;
  text: string;
  /** The button: to the Plan page. */
  action: string;
  /** Payment trouble reads as a warning; the rest as a tip. */
  urgent: boolean;
}

/**
 * The one plan line Home shows, most pressing first: a failed payment, the
 * trial's last 3 days, then the last shoot (or none left) of a Free or
 * Creator month. Nothing for testers, gifts, Studio or while billing is off,
 * so nobody is asked to pay where they can't.
 */
export function planNudge(p: MyPlan, now = Date.now()): PlanNudge | null {
  if (!p.billingOn) return null;
  if (p.source === "paid" && p.status === "past_due") {
    return { key: "past-due", text: "Your last payment didn't go through. Update your card to keep your plan.", action: "Fix billing", urgent: true };
  }
  if (p.source === "trial" && p.paidPlan === "free") {
    const days = daysUntil(p.trialEndsAt, now);
    if (days <= 3) {
      const when = days <= 1 ? "ends tomorrow" : `ends in ${days} days`;
      return {
        key: `trial-${p.trialEndsAt ?? ""}`,
        text: `Your free Studio trial ${when}. Pick a plan to keep everything going, or stay on Free. You keep all your work either way.`,
        action: "See plans",
        urgent: false,
      };
    }
    return null;
  }
  if (p.source !== "free" && p.source !== "paid") return null;
  if (p.plan === "studio" || p.shootsLimit <= 0) return null;
  const left = Math.max(0, p.shootsLimit - p.shootsUsed);
  if (left > 1) return null;
  const month = new Date(now).toISOString().slice(0, 7);
  const name = p.plan === "free" ? "Free" : "Creator";
  const next = p.plan === "free" ? "Creator gives you 30 a month" : "Studio has no monthly limit";
  return left === 1
    ? { key: `last-shoot-${p.plan}-${month}`, text: `One shoot left this month on ${name}. ${next}.`, action: "See plans", urgent: false }
    : {
        key: `no-shoots-${p.plan}-${month}`,
        text: `That's all your shoots for this month on ${name}.${p.nextShootFreesAt ? ` The next one frees up ${shortDate(p.nextShootFreesAt)}.` : ""} ${next}.`,
        action: "See plans",
        urgent: false,
      };
}
