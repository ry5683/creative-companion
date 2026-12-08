/**
 * The shapes the admin board's database functions return
 * (supabase/migrations/*_admin_board.sql). Pure types, safe anywhere.
 */

import type { PlanId } from "../plans";

/** Where someone's plan comes from. "none": they never opened the app, so no plan row exists yet. */
export type PlanKind = "paid" | "trial" | "free" | "tester" | "gift" | "none";

export interface AiByKind {
  kind: string;
  calls: number;
  failed: number;
  input: number;
  output: number;
}

/** One account, as admin_people returns it. Counts and dates only. */
export interface RawPerson {
  id: string;
  email: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  lastActiveDay: string | null;
  signInMethods: string[];
  plan: PlanId;
  source: PlanKind;
  paidPlan: PlanId | null;
  status: string | null;
  interval: "month" | "year" | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean | null;
  trialEndsAt: string | null;
  grantedPlan: string | null;
  stripeCustomerId: string | null;
  admin: boolean;
  shoots30: number;
  shootsTotal: number;
  approvals30: number;
  feedback: number;
  aiTotal: number;
  aiToday: number;
  ai30: AiByKind[];
}

/** admin_usage: how the app was used over a period. */
export interface RawUsage {
  since: string;
  ai: { day: string; kind: string; calls: number; failed: number; people: number; input: number; output: number }[];
  /** Different people per AI kind over the whole period. */
  aiPeople: Record<string, number>;
  /** Different people who started a shoot in the period. */
  shootPeople: number;
  shoots: { day: string; shoots: number; people: number }[];
  signups: { day: string; accounts: number }[];
  events: { kind: string; events: number; people: number }[];
  activeDays: { day: string; people: number }[];
  funnel: { accounts: number; signedIn: number; madeShoot: number; approved: number; cameBack: number };
  active: { today: number; week: number; month: number };
  siteLimit: number | null;
  siteUsedToday: number;
}

/** The landing page's counts (lib/analytics.ts funnel_report), when the landing page is live. */
export interface SiteCounts {
  views: number;
  demos: number;
  early: number;
}

export interface FeedbackItem {
  id: number;
  userId: string | null;
  email: string | null;
  page: string;
  message: string;
  createdAt: string;
  doneAt: string | null;
}

export interface FeedbackInbox {
  open: number;
  done: number;
  items: FeedbackItem[];
}
