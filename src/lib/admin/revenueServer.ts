/**
 * Reads your revenue from Stripe for the admin board. Server only: it uses
 * the Stripe key (lib/billing/stripe.ts). The founder check runs first.
 *
 * Needs the restricted key to have Read on Balance (for what came in and
 * what Stripe kept) on top of what billing already uses
 * (docs/admin-board.md). The answer is kept for 5 minutes, so switching
 * sections doesn't ask Stripe again.
 */

import type Stripe from "stripe";
import { AppError } from "../errors";
import { stripe } from "../billing/stripe";
import { adminDb } from "./server";
import { buildRevenue, type MoneyRow, type Revenue, type SubscriptionRow } from "./revenue";
import { sampleMoney, sampleSubscriptions } from "./sample";

/** At most this many rows of each kind are read; past it the board says totals may be low. */
const MAX_ROWS = 5000;
const KEEP_MS = 5 * 60_000;
const kept = new Map<number, { at: number; revenue: Revenue }>();

function subscriptionRow(s: Stripe.Subscription): SubscriptionRow {
  return {
    status: s.status,
    customer: typeof s.customer === "string" ? s.customer : s.customer.id,
    created: s.created,
    canceledAt: s.canceled_at ?? null,
    endedAt: s.ended_at ?? null,
    cancelAtPeriodEnd: s.cancel_at_period_end,
    items: s.items.data.map((item) => ({
      lookupKey: item.price.lookup_key ?? null,
      unitAmount: item.price.unit_amount ?? 0,
      interval: item.price.recurring?.interval === "year" ? "year" : item.price.recurring?.interval === "month" ? "month" : null,
      intervalCount: item.price.recurring?.interval_count ?? 1,
      quantity: item.quantity ?? 1,
    })),
  };
}

async function readAll<T>(list: Stripe.ApiListPromise<T>): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for await (const row of list) {
    if (rows.length >= MAX_ROWS) return { rows, truncated: true };
    rows.push(row);
  }
  return { rows, truncated: false };
}

function stripeMode(): Revenue["mode"] {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  return /^(sk|rk)_live_/.test(key) ? "live" : "test";
}

export async function loadRevenue(days: number, now = Date.now()): Promise<Revenue> {
  const db = await adminDb();
  if (!process.env.STRIPE_SECRET_KEY?.trim()) {
    if (db) throw new AppError(503, "REVENUE_OFF", "Revenue needs Stripe connected: STRIPE_SECRET_KEY on Vercel (docs/plans-and-billing.md).");
    return buildRevenue({ money: sampleMoney(now), subs: sampleSubscriptions(now), days, mode: "sample", truncated: false }, now);
  }
  const hit = kept.get(days);
  if (hit && now - hit.at < KEEP_MS) return hit.revenue;

  // Six calendar months back for the trend, or the period if it's longer.
  const at = new Date(now);
  const trendStart = Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - 5, 1) / 1000;
  const since = Math.min(trendStart, Math.floor(now / 1000) - days * 86_400);
  try {
    const [money, subs] = await Promise.all([
      readAll(stripe().balanceTransactions.list({ created: { gte: since }, limit: 100 })),
      readAll(stripe().subscriptions.list({ status: "all", limit: 100 })),
    ]);
    const revenue = buildRevenue(
      {
        money: money.rows.map((t): MoneyRow => ({ created: t.created, type: t.type, amount: t.amount, fee: t.fee, net: t.net })),
        subs: subs.rows.map(subscriptionRow),
        days,
        mode: stripeMode(),
        truncated: money.truncated || subs.truncated,
      },
      now,
    );
    kept.set(days, { at: now, revenue });
    return revenue;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const e = error as { type?: string; statusCode?: number; message?: string };
    console.error(`[admin] Stripe revenue read failed: ${e.type ?? ""} ${e.statusCode ?? ""}`);
    if (e.statusCode === 403 || e.type === "StripePermissionError") {
      throw new AppError(503, "REVENUE_PERMISSION", "Stripe refused: give the restricted key Read on Balance (docs/admin-board.md).");
    }
    throw new AppError(503, "REVENUE_UNAVAILABLE", "Stripe didn't answer. Please try again in a minute.");
  }
}

/** Forgets the kept answer (tests). */
export function forgetRevenue(): void {
  kept.clear();
}
