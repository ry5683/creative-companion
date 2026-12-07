"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "./client";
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

/** The person's plan, or null while it loads (or if it couldn't be read). */
export function usePlan(): MyPlan | null {
  const [plan, setPlan] = useState<MyPlan | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () =>
      loadPlan()
        .then((p) => alive && setPlan(p))
        .catch(() => undefined);
    read();
    window.addEventListener(CHANGED_EVENT, read);
    return () => {
      alive = false;
      window.removeEventListener(CHANGED_EVENT, read);
    };
  }, []);
  return plan;
}

/** Goes to Stripe's checkout for a plan (or its billing page, for someone already paying). */
export async function goToCheckout(plan: Exclude<PlanId, "free">, interval: BillingInterval): Promise<void> {
  const { url } = await api<{ url: string }>("/api/billing/checkout", jsonRequest("POST", { plan, interval }));
  window.location.assign(url);
}

/** Goes to Stripe's billing page: change plan, card, invoices, cancel. */
export async function goToBilling(): Promise<void> {
  const { url } = await api<{ url: string }>("/api/billing/portal", { method: "POST" });
  window.location.assign(url);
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
    return p.periodEnd ? `Billed ${how}. Renews ${shortDate(p.periodEnd)}.` : `Billed ${how}.`;
  }
  return "Free forever. Upgrade any time, and cancel any time.";
}
