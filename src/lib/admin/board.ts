/**
 * Turns the admin board's raw numbers (./types) into what the board shows:
 * each person's plan in plain words, what their AI cost, the features used
 * most, where people stop on the way in, and the day-by-day table.
 * Pure: no network or storage, so it runs anywhere and is easy to test.
 */

import { PLANS } from "../plans";
import { costOf, kindName } from "./costs";
import type { PlanKind, RawPerson, RawUsage, SiteCounts } from "./types";

const DAY = 86_400_000;

/** "Dec 20", or "Dec 20, 2025" when it isn't this year. */
export function shortDay(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  const sameYear = date.getUTCFullYear() === new Date(now).getUTCFullYear();
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}

/** "today", "yesterday", "3 days ago", "Nov 2". */
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const when = Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  // Whole calendar days apart (UTC), so "yesterday" means the day before, not 24 hours.
  const days = Math.floor(now / DAY) - Math.floor(when / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return shortDay(iso, now);
}

const planName = (id: string | null) => (id === "creator" ? "Creator" : id === "studio" ? "Studio" : "Free");

/** What someone pays a month for their plan, in dollars (a yearly price spread over 12 months). 0 unless they pay. */
export function monthlyRevenue(p: Pick<RawPerson, "source" | "paidPlan" | "interval" | "status">): number {
  if (p.source !== "paid" || !p.paidPlan || p.paidPlan === "free") return 0;
  if (p.status === "trialing") return 0;
  const price = PLANS[p.paidPlan].price;
  return p.interval === "year" ? price.year / 12 : price.month;
}

export interface PlanLabel {
  kind: PlanKind;
  /** "Studio", "Free trial", "Free", "Tester". */
  name: string;
  /** One line on where it stands: "ends Dec 20", "paid yearly", "trial ended Dec 1". */
  detail: string;
  /** Needs the founder's eye: a failed payment. */
  warn: boolean;
}

/** Free trial and the Free plan are never mixed up: the trial always says it's a trial and when it ends. */
export function planLabel(p: RawPerson, now = Date.now()): PlanLabel {
  switch (p.source) {
    case "tester":
      return { kind: "tester", name: "Tester", detail: "Everything in Studio, bigger allowance, nothing to pay", warn: false };
    case "gift":
      return { kind: "gift", name: `${planName(p.grantedPlan)} (gift)`, detail: "Given by you, nothing to pay", warn: false };
    case "trial": {
      const left = p.trialEndsAt ? Math.max(0, Math.ceil((Date.parse(p.trialEndsAt) - now) / DAY)) : 0;
      return { kind: "trial", name: "Free trial", detail: `Studio for free, ends ${shortDay(p.trialEndsAt, now)} (${left === 1 ? "1 day" : `${left} days`} left)`, warn: false };
    }
    case "paid": {
      const how = p.interval === "year" ? "yearly" : "monthly";
      if (p.status === "past_due") return { kind: "paid", name: planName(p.paidPlan), detail: `Payment failed, Stripe is retrying (${how})`, warn: true };
      if (p.status === "trialing") return { kind: "paid", name: planName(p.paidPlan), detail: `Subscribed, first payment ${shortDay(p.periodEnd, now)}`, warn: false };
      if (p.cancelAtPeriodEnd) return { kind: "paid", name: planName(p.paidPlan), detail: `Canceled, ends ${shortDay(p.periodEnd, now)}`, warn: false };
      return { kind: "paid", name: planName(p.paidPlan), detail: `Paid ${how}, renews ${shortDay(p.periodEnd, now)}`, warn: false };
    }
    case "free": {
      const ended = p.trialEndsAt && Date.parse(p.trialEndsAt) <= now;
      return { kind: "free", name: "Free", detail: ended ? `Free plan, trial ended ${shortDay(p.trialEndsAt, now)}` : "Free plan", warn: false };
    }
    default:
      return { kind: "none", name: "Not started", detail: "Invited, hasn't opened the app yet", warn: false };
  }
}

export interface PersonRow {
  id: string;
  email: string;
  joined: string;
  /** The later of their last sign-in and the last day they used the app. */
  lastSeen: string | null;
  plan: PlanLabel;
  signInMethods: string[];
  stripeCustomerId: string | null;
  admin: boolean;
  aiToday: number;
  ai30: number;
  aiTotal: number;
  aiCost30: number;
  shoots30: number;
  shootsTotal: number;
  approvals30: number;
  feedback: number;
  revenueMonthly: number;
  /** What they bring in a month minus what their AI cost over the last 30 days. */
  margin: number;
  /** Their most-used AI kinds over 30 days, most first. */
  topKinds: { name: string; calls: number }[];
}

export function personRow(p: RawPerson, now = Date.now()): PersonRow {
  const aiCost30 = p.ai30.reduce((sum, k) => sum + costOf(k.kind, k.input, k.output), 0);
  const revenue = monthlyRevenue(p);
  const lastActive = p.lastActiveDay ? `${p.lastActiveDay}T12:00:00Z` : null;
  const lastSeen = [p.lastSignInAt, lastActive].filter(Boolean).sort().at(-1) ?? null;
  return {
    id: p.id,
    email: p.email ?? "(no email)",
    joined: p.createdAt,
    lastSeen,
    plan: planLabel(p, now),
    signInMethods: p.signInMethods,
    stripeCustomerId: p.stripeCustomerId,
    admin: p.admin,
    aiToday: p.aiToday,
    ai30: p.ai30.reduce((n, k) => n + k.calls, 0),
    aiTotal: p.aiTotal,
    aiCost30,
    shoots30: p.shoots30,
    shootsTotal: p.shootsTotal,
    approvals30: p.approvals30,
    feedback: p.feedback,
    revenueMonthly: revenue,
    margin: revenue - aiCost30,
    topKinds: [...p.ai30].sort((a, b) => b.calls - a.calls).slice(0, 3).map((k) => ({ name: kindName(k.kind), calls: k.calls })),
  };
}

export interface PlanCounts {
  paid: number;
  trial: number;
  free: number;
  tester: number;
  gift: number;
  none: number;
  /** Paying people per plan. */
  creator: number;
  studio: number;
}

export function planCounts(rows: PersonRow[], people: RawPerson[]): PlanCounts {
  const counts: PlanCounts = { paid: 0, trial: 0, free: 0, tester: 0, gift: 0, none: 0, creator: 0, studio: 0 };
  for (const row of rows) counts[row.plan.kind]++;
  for (const p of people) if (p.source === "paid" && (p.paidPlan === "creator" || p.paidPlan === "studio")) counts[p.paidPlan]++;
  return counts;
}

export interface FeatureUse {
  name: string;
  /** How many times in the period. */
  uses: number;
  people: number;
  /** Estimated AI cost in the period, or null for things that cost nothing. */
  cost: number | null;
}

/** App events that mean someone used a feature (lib/analytics.ts AppKind), in plain words. */
const EVENT_FEATURES: Record<string, string> = {
  approve: "Approving a post",
  revise: "Asking for a rewrite",
  qs_open: "Opening the quick start",
  qs_finish: "Finishing the quick start",
};

/** Everything people used in the period, most used first: AI requests by kind, new shoots and app events. */
export function featureUse(usage: RawUsage): FeatureUse[] {
  const byKind = new Map<string, FeatureUse>();
  for (const row of usage.ai) {
    const name = kindName(row.kind);
    const entry = byKind.get(name) ?? { name, uses: 0, people: 0, cost: 0 };
    entry.uses += row.calls;
    // Two kinds can share a name (rare): count the larger group rather than adding people twice.
    entry.people = Math.max(entry.people, usage.aiPeople[row.kind] ?? row.people);
    entry.cost = (entry.cost ?? 0) + costOf(row.kind, row.input, row.output);
    byKind.set(name, entry);
  }
  const list = [...byKind.values()];
  const shoots = usage.shoots.reduce((n, d) => n + d.shoots, 0);
  if (shoots > 0) list.push({ name: "Starting a new shoot", uses: shoots, people: usage.shootPeople, cost: null });
  for (const e of usage.events) {
    const name = EVENT_FEATURES[e.kind];
    if (name) list.push({ name, uses: e.events, people: e.people, cost: null });
  }
  return list.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
}

export interface FunnelStep {
  label: string;
  people: number;
  /** Share of the step before, or null for the first step or when the one before is 0. */
  fromPrevious: number | null;
}

/** The way in, all time: invited, signed in, made a shoot, approved a post, came back another week. */
export function funnelSteps(f: RawUsage["funnel"]): FunnelStep[] {
  const steps: [string, number][] = [
    ["Invited (has an account)", f.accounts],
    ["Signed in", f.signedIn],
    ["Made a shoot", f.madeShoot],
    ["Approved a post", f.approved],
    ["Came back another week", f.cameBack],
  ];
  return steps.map(([label, people], i) => ({
    label,
    people,
    fromPrevious: i === 0 || steps[i - 1][1] === 0 ? null : people / steps[i - 1][1],
  }));
}

export interface DayRow {
  day: string;
  signups: number;
  active: number;
  shoots: number;
  aiCalls: number;
  aiCost: number;
}

/** One row per day of the period that had anything, newest first. */
export function dayRows(usage: RawUsage): DayRow[] {
  const rows = new Map<string, DayRow>();
  const row = (day: string) => {
    const key = day.slice(0, 10);
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { day: key, signups: 0, active: 0, shoots: 0, aiCalls: 0, aiCost: 0 }));
    return r;
  };
  for (const s of usage.signups) row(s.day).signups += s.accounts;
  for (const a of usage.activeDays) row(a.day).active += a.people;
  for (const s of usage.shoots) row(s.day).shoots += s.shoots;
  for (const a of usage.ai) {
    const r = row(a.day);
    r.aiCalls += a.calls;
    r.aiCost += costOf(a.kind, a.input, a.output);
  }
  return [...rows.values()].sort((a, b) => b.day.localeCompare(a.day));
}

export interface Overview {
  people: number;
  plans: PlanCounts;
  active: RawUsage["active"];
  aiCalls: number;
  aiCost: number;
  aiFailed: number;
  /** From the plan prices, for people who pay. The Revenue section has Stripe's real numbers. */
  expectedMonthly: number;
  siteLimit: number | null;
  siteUsedToday: number;
  site: SiteCounts | null;
}

export function overview(people: RawPerson[], rows: PersonRow[], usage: RawUsage, site: SiteCounts | null): Overview {
  return {
    people: people.length,
    plans: planCounts(rows, people),
    active: usage.active,
    aiCalls: usage.ai.reduce((n, a) => n + a.calls, 0),
    aiCost: usage.ai.reduce((n, a) => n + costOf(a.kind, a.input, a.output), 0),
    aiFailed: usage.ai.reduce((n, a) => n + a.failed, 0),
    expectedMonthly: rows.reduce((n, r) => n + r.revenueMonthly, 0),
    siteLimit: usage.siteLimit,
    siteUsedToday: usage.siteUsedToday,
    site,
  };
}

/** Everything GET /api/admin/board sends. */
export interface Board {
  /** True when this is the made-up sample shown on a computer with no accounts. */
  sample: boolean;
  days: number;
  since: string;
  overview: Overview;
  people: PersonRow[];
  features: FeatureUse[];
  funnel: FunnelStep[];
  daily: DayRow[];
  feedbackOpen: number;
}

export function buildBoard(input: { people: RawPerson[]; usage: RawUsage; site: SiteCounts | null; feedbackOpen: number; days: number; sample?: boolean }, now = Date.now()): Board {
  const rows = input.people.map((p) => personRow(p, now));
  return {
    sample: input.sample ?? false,
    days: input.days,
    since: input.usage.since,
    overview: overview(input.people, rows, input.usage, input.site),
    people: rows,
    features: featureUse(input.usage),
    funnel: funnelSteps(input.usage.funnel),
    daily: dayRows(input.usage),
    feedbackOpen: input.feedbackOpen,
  };
}
