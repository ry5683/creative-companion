/**
 * Your money, from Stripe: monthly recurring revenue, subscribers per plan,
 * what came in, what Stripe kept, refunds, your take-home, churn and the
 * month-by-month trend. Pure: it works on plain rows the server reads from
 * Stripe (./revenueServer.ts), so it's easy to test.
 *
 * All amounts here are in cents (Stripe's smallest unit), US dollars.
 */

import { planFromLookupKey, type BillingInterval } from "../plans";

/** One Stripe balance transaction, cut down to what's needed. */
export interface MoneyRow {
  /** Seconds since 1970, as Stripe sends it. */
  created: number;
  type: string;
  amount: number;
  fee: number;
  net: number;
}

/** One Stripe subscription, cut down to what's needed. */
export interface SubscriptionRow {
  status: string;
  customer: string;
  created: number;
  canceledAt: number | null;
  endedAt: number | null;
  cancelAtPeriodEnd: boolean;
  /** Each item's price: the lookup key names the plan. */
  items: { lookupKey: string | null; unitAmount: number; interval: BillingInterval | null; intervalCount: number; quantity: number }[];
}

/** Money coming in from customers. */
const PAYMENT_TYPES = new Set(["charge", "payment"]);
/** Money given back. */
const REFUND_TYPES = new Set(["refund", "payment_refund", "payment_failure_refund"]);
/** Stripe's own charges outside each payment's fee: Billing, Tax, currency conversion. */
const STRIPE_CHARGE_TYPES = new Set(["stripe_fee", "tax_fee", "stripe_fx_fee"]);
/** Moving money that's already yours (to your bank, between balances): not income or cost. */
const MOVEMENT_TYPES = /^(payout|transfer|topup|reserve|reserved_funds|payment_network_reserve|payout_minimum_balance)/;

export interface MoneySummary {
  /** What customers paid. */
  gross: number;
  /** Stripe's fee on each payment (card processing). */
  processingFees: number;
  /** Stripe's other charges (Billing, Tax). */
  stripeCharges: number;
  /** Money given back. */
  refunds: number;
  /** Disputes and other adjustments (negative when money went out). */
  adjustments: number;
  /** What you keep: gross minus everything above. */
  net: number;
  /** Everything Stripe kept, as a share of gross, or null with no gross. */
  stripeShare: number | null;
  payments: number;
}

export function summarizeMoney(rows: MoneyRow[]): MoneySummary {
  const s: MoneySummary = { gross: 0, processingFees: 0, stripeCharges: 0, refunds: 0, adjustments: 0, net: 0, stripeShare: null, payments: 0 };
  for (const row of rows) {
    if (MOVEMENT_TYPES.test(row.type)) continue;
    if (PAYMENT_TYPES.has(row.type)) {
      s.gross += row.amount;
      s.payments++;
    } else if (REFUND_TYPES.has(row.type)) s.refunds += -row.amount;
    else if (STRIPE_CHARGE_TYPES.has(row.type)) s.stripeCharges += -row.amount;
    else s.adjustments += row.amount;
    s.processingFees += row.fee;
    s.net += row.net;
  }
  s.stripeShare = s.gross > 0 ? (s.processingFees + s.stripeCharges) / s.gross : null;
  return s;
}

/** "2026-12" for a Stripe time, in UTC. */
const monthOf = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 7);

/** The last `months` calendar months, oldest first, each with its money summary (empty months included). */
export function moneyByMonth(rows: MoneyRow[], months: number, now = Date.now()): ({ month: string } & MoneySummary)[] {
  const keys: string[] = [];
  const at = new Date(now);
  for (let i = months - 1; i >= 0; i--) {
    keys.push(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  }
  return keys.map((month) => ({ month, ...summarizeMoney(rows.filter((r) => monthOf(r.created) === month)) }));
}

/** A subscription that pays now: active, or past due while Stripe retries the card. */
const paying = (s: SubscriptionRow) => s.status === "active" || s.status === "past_due";

/** What one subscription brings in a month, in cents (yearly prices spread over 12 months, list price before coupons). */
export function monthlyAmount(s: SubscriptionRow): number {
  return s.items.reduce((sum, item) => {
    const perMonth = item.interval === "year" ? item.unitAmount / (12 * item.intervalCount) : item.interval === "month" ? item.unitAmount / item.intervalCount : 0;
    return sum + perMonth * item.quantity;
  }, 0);
}

export interface PlanLine {
  plan: string;
  interval: BillingInterval | "other";
  subscribers: number;
  /** Cents a month. */
  mrr: number;
}

export interface SubscriptionSummary {
  /** Monthly recurring revenue, in cents, from paying subscriptions at list price. */
  mrr: number;
  /** MRR times 12. */
  arr: number;
  paying: number;
  /** In a Stripe trial (subscribed, first payment still to come). */
  trialing: number;
  pastDue: number;
  /** Paying now, but set to end at the period's end. */
  endingSoon: number;
  /** Subscriptions that ended in the period. */
  canceled: number;
  /** New subscriptions in the period. */
  started: number;
  /** Ended in the period, out of those paying at its start (paying now plus ended), or null. */
  churn: number | null;
  /** Average a month per paying subscriber, in cents, or null. */
  arpu: number | null;
  plans: PlanLine[];
}

export function summarizeSubscriptions(subs: SubscriptionRow[], sinceSeconds: number): SubscriptionSummary {
  const now = subs.filter(paying);
  const ended = subs.filter((s) => (s.endedAt ?? 0) >= sinceSeconds && s.status === "canceled");
  const lines = new Map<string, PlanLine>();
  for (const s of now) {
    const item = s.items[0];
    const named = planFromLookupKey(item?.lookupKey);
    const plan = named ? named.plan.charAt(0).toUpperCase() + named.plan.slice(1) : "Other price";
    const interval = named?.interval ?? "other";
    const key = `${plan}|${interval}`;
    const line = lines.get(key) ?? { plan, interval, subscribers: 0, mrr: 0 };
    line.subscribers++;
    line.mrr += monthlyAmount(s);
    lines.set(key, line);
  }
  const mrr = now.reduce((sum, s) => sum + monthlyAmount(s), 0);
  const atStart = now.filter((s) => s.created < sinceSeconds).length + ended.length;
  return {
    mrr,
    arr: mrr * 12,
    paying: now.length,
    trialing: subs.filter((s) => s.status === "trialing").length,
    pastDue: subs.filter((s) => s.status === "past_due").length,
    endingSoon: now.filter((s) => s.cancelAtPeriodEnd).length,
    canceled: ended.length,
    started: subs.filter((s) => s.created >= sinceSeconds).length,
    churn: atStart > 0 ? ended.length / atStart : null,
    arpu: now.length > 0 ? mrr / now.length : null,
    plans: [...lines.values()].sort((a, b) => b.mrr - a.mrr),
  };
}

/** Everything GET /api/admin/revenue sends. */
export interface Revenue {
  /** "live", "test" (Stripe test mode), or "sample" (made up, on a computer with no Stripe). */
  mode: "live" | "test" | "sample";
  days: number;
  period: MoneySummary;
  subscriptions: SubscriptionSummary;
  months: ({ month: string } & MoneySummary)[];
  /** When Stripe was read; the server keeps the answer for a few minutes. */
  readAt: string;
  /** True when there were more rows than the board reads at once, so totals may be low. */
  truncated: boolean;
}

export function buildRevenue(input: { money: MoneyRow[]; subs: SubscriptionRow[]; days: number; mode: Revenue["mode"]; truncated: boolean }, now = Date.now()): Revenue {
  const since = Math.floor(now / 1000) - input.days * 86_400;
  return {
    mode: input.mode,
    days: input.days,
    period: summarizeMoney(input.money.filter((r) => r.created >= since)),
    subscriptions: summarizeSubscriptions(input.subs, since),
    months: moneyByMonth(input.money, 6, now),
    readAt: new Date(now).toISOString(),
    truncated: input.truncated,
  };
}

/** Cents to "$1,234.56" (or "$1,235" from a thousand up). */
export function money(cents: number): string {
  const dollars = cents / 100;
  const whole = Math.abs(dollars) >= 1000;
  return dollars.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
}
