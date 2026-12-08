import type { Platform } from "./platforms";
import type { ReadyFeature } from "./readiness";
import type { OutputKind } from "./types";
import { DIRECT_POSTING } from "./social/directPosting";
import { SHOW_ANALYTICS } from "./showAnalytics";

/**
 * The three plans: Free, Creator and Studio. This file says what each one
 * is called, what it costs and what it unlocks. It has no server code, so
 * the pricing section, Settings and the server all read the same list.
 *
 * Counted allowances (shoots a month, AI calls a day, client voices) are
 * kept in the database too (supabase/migrations/*_plans.sql, plan_limits),
 * where they are enforced. The numbers here are what the pages show; keep
 * the two in step when changing one.
 *
 * Never put the companion behind a plan: his personality, modes, moods,
 * shapes and colors are the same for everyone, and his mood never changes
 * how well he helps.
 */

export const PLAN_IDS = ["free", "creator", "studio"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export type BillingInterval = "month" | "year";

/** Things a plan can unlock. Each is checked on the server with `requireFeature()`. */
export type Feature =
  /** Writing blog posts and TikTok scripts, not just social posts. */
  | "allOutputs"
  /** Previews for more than two platforms. */
  | "allPlatforms"
  /** Sending shoots from the Lightroom Classic plugin or the Resolve script. */
  | "editorPlugins"
  /** Reading the photographer's own website to match the blog preview. */
  | "siteMatch"
  /** Vendor credits and @tags on every post, remembered across shoots (lib/credits.ts). */
  | "credits"
  /** A separate voice and memory for each client. */
  | "clientVoices"
  /** Links a client can open to approve posts, without an account. */
  | "reviewLinks"
  /** Turning one shoot into a week of posts. */
  | "weekPlanner"
  /** A monthly report of what worked. */
  | "monthlyReport"
  /** Connected accounts and a calendar: approved posts go out on their own. */
  | "autoPublish"
  /** Replies to comments and messages drafted in the person's voice. */
  | "replies";

export interface Plan {
  id: PlanId;
  name: string;
  /** One line on who it's for, in the photographer's words. */
  tagline: string;
  /** US dollars. Yearly is charged once a year. */
  price: { month: number; year: number };
  /** Shoots over any rolling 30 days. */
  shootsPerMonth: number;
  /** Platforms a post can be previewed for at once. Null = all of them. */
  platforms: number | null;
  /** What the shoot can make. */
  outputs: readonly OutputKind[];
  /** Client voices on top of the photographer's own. */
  clientVoices: number;
  features: ReadonlySet<Feature>;
  /** What the pricing section lists, most important first. */
  highlights: readonly string[];
}

const CREATOR_FEATURES: Feature[] = ["allOutputs", "allPlatforms", "editorPlugins", "siteMatch", "credits"];

/** Studio's line about client review links; hidden until they work (HIGHLIGHT_NEEDS). */
const REVIEW_LINKS_LINE = "Client review links: they approve posts, no account needed";

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Try it on real work",
    price: { month: 0, year: 0 },
    shootsPerMonth: 3,
    platforms: 2,
    outputs: ["carousel"],
    clientVoices: 0,
    features: new Set(),
    highlights: [
      "3 shoots a month",
      "Social posts for Instagram and one more platform",
      "Learns your voice from the quick start and your edits",
      "Upload from your browser or phone",
      "The whole companion: every mode, mood, shape and color",
    ],
  },
  creator: {
    id: "creator",
    name: "Creator",
    tagline: "It sounds like me",
    price: { month: 20, year: 200 },
    shootsPerMonth: 30,
    platforms: null,
    outputs: ["carousel", "blog", "reel"],
    clientVoices: 0,
    features: new Set(CREATOR_FEATURES),
    highlights: [
      "30 shoots a month",
      "Every platform, Pinterest and Google Business Profile included, plus blog posts and TikTok scripts",
      "Teach me in full, with memory that keeps everything",
      "Send shoots straight from Lightroom and Resolve",
      "Blog previews matched to your own site and fonts",
      "Vendor credits: @tags and Collab invites, remembered for next time",
      "Best time to post",
    ],
  },
  studio: {
    id: "studio",
    name: "Studio",
    tagline: "For working pros",
    price: { month: 40, year: 400 },
    shootsPerMonth: 300,
    platforms: null,
    outputs: ["carousel", "blog", "reel"],
    clientVoices: 25,
    features: new Set<Feature>([...CREATOR_FEATURES, "clientVoices", "reviewLinks", "weekPlanner", "monthlyReport", "autoPublish", "replies"]),
    highlights: [
      "Everything in Creator, with unlimited shoots",
      // Shown only once they can be used: they need direct posting (social/directPosting.ts).
      ...(DIRECT_POSTING
        ? [
            "Publish for you: approved posts go out on their own, on a calendar",
            "Replies in your voice: answers to comments and messages, leads first, one tap to send",
          ]
        : []),
      "A separate voice for each client, up to 25",
      REVIEW_LINKS_LINE,
      "Week planner: one shoot becomes a week of posts",
      // Hidden with the rest of the analytics for now (showAnalytics.ts).
      ...(SHOW_ANALYTICS ? ["A monthly report on what's working"] : []),
      "A faster lane: two AI requests at once",
    ],
  },
};

/**
 * Plan lines about a feature that waits on setup (lib/readiness.ts): shown
 * only once it works, like the feature itself.
 */
const HIGHLIGHT_NEEDS: ReadonlyMap<string, ReadyFeature> = new Map([[REVIEW_LINKS_LINE, "reviewLinks"]]);

/** A plan's lines, without the ones whose feature isn't on yet (`on`: lib/useFeatures.ts, or featuresOn() on the server). */
export function shownHighlights(plan: Plan, on: ReadonlySet<ReadyFeature>): string[] {
  return plan.highlights.filter((line) => {
    const needs = HIGHLIGHT_NEEDS.get(line);
    return !needs || on.has(needs);
  });
}

/**
 * Places a post can go that come with Creator: Free previews the social
 * platforms (two at a time), and these only on a paid plan.
 */
export const PAID_PLATFORMS: readonly Platform[] = ["pinterest", "google"];

/** New accounts try Studio for this many days, with no card. */
export const TRIAL_DAYS = 14;

/** The cheapest plan that has a feature. */
export function planFor(feature: Feature): PlanId {
  return PLAN_IDS.find((id) => PLANS[id].features.has(feature)) ?? "studio";
}

/** The cheapest plan that can make a kind of post. */
export function planForOutput(kind: OutputKind): PlanId {
  return PLAN_IDS.find((id) => PLANS[id].outputs.includes(kind)) ?? "studio";
}

/** True when `plan` is `wanted` or a higher plan. */
export function atLeast(plan: PlanId, wanted: PlanId): boolean {
  return PLAN_IDS.indexOf(plan) >= PLAN_IDS.indexOf(wanted);
}

/** "$20/mo", or for yearly "$17/mo, billed $200 yearly". */
export function priceLabel(plan: PlanId, interval: BillingInterval): string {
  const { month, year } = PLANS[plan].price;
  if (month === 0) return "Free";
  if (interval === "month") return `$${month}/mo`;
  return `$${Math.round(year / 12)}/mo, billed $${year} yearly`;
}

/** Months saved by paying yearly, rounded: 2 for $20/mo vs $200/yr. */
export function monthsFreeYearly(plan: PlanId): number {
  const { month, year } = PLANS[plan].price;
  return month === 0 ? 0 : Math.round((month * 12 - year) / month);
}

/** The Stripe price for a plan and interval is found by this lookup key (docs/plans-and-billing.md). */
export function priceLookupKey(plan: Exclude<PlanId, "free">, interval: BillingInterval): string {
  return `${plan}_${interval === "month" ? "monthly" : "yearly"}`;
}

/** The plan a Stripe price's lookup key stands for, or null for a price the app doesn't know. */
export function planFromLookupKey(key: string | null | undefined): { plan: PlanId; interval: BillingInterval } | null {
  const match = /^(creator|studio)_(monthly|yearly)$/.exec(key ?? "");
  if (!match) return null;
  return { plan: match[1] as PlanId, interval: match[2] === "monthly" ? "month" : "year" };
}

/** True for a value that names a plan. */
export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value);
}

/**
 * Where the person's plan comes from: paid, given by the founder, the free
 * trial, or none. A "tester" is on Studio with a much bigger allowance
 * (supabase/migrations/*_testers.sql), set by the founder.
 */
export type PlanSource = "paid" | "gift" | "tester" | "trial" | "free";

/** The signed-in person's plan and usage, as GET /api/billing returns it. */
export interface MyPlan {
  plan: PlanId;
  source: PlanSource;
  /** The plan they pay for, which can differ from `plan` during the trial. */
  paidPlan: PlanId;
  /** Stripe's subscription status, or "none". */
  status: string;
  interval: BillingInterval | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialEndsAt: string | null;
  /** True once they have been through checkout, so "Manage billing" can open. */
  hasBilling: boolean;
  shootsUsed: number;
  shootsLimit: number;
  nextShootFreesAt: string | null;
  aiUsedToday: number;
  aiLimit: number;
  clientVoices: number;
  /** False when this installation has no billing (the local app, or Stripe not set up). */
  billingOn: boolean;
}
