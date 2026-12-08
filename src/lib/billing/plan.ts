import { isMissingFromDatabase, logMissingMigration } from "../dbErrors";
import { AppError } from "../errors";
import { PLANS, isPlanId, planFor, planForOutput, atLeast, type Feature, type MyPlan, type PlanId } from "../plans";
import { getStorage, isHosted } from "../storage";
import { SupabaseStorage } from "../supabaseStorage";
import type { OutputKind } from "../types";
import { featureOn } from "../readinessServer";

/**
 * The signed-in person's plan, on the server, and the checks that keep each
 * plan's limits. Every check runs here, never only in the page, so a limit
 * can't be skipped by calling the API directly.
 *
 * The local app (run on the photographer's own Mac) has no accounts and no
 * billing: it is always Studio, with no counted limits.
 */

/** Refusals the page recognizes by their code and answers with an upgrade sheet. */
export function needsPlan(plan: PlanId, message: string): AppError {
  return new AppError(402, plan === "studio" ? "NEEDS_STUDIO" : "NEEDS_CREATOR", message);
}

export const SHOOT_LIMIT_CODE = "SHOOT_LIMIT";

/** What the local app reports: Studio, nothing counted. */
function localPlan(): MyPlan {
  return {
    plan: "studio",
    source: "free",
    paidPlan: "free",
    status: "none",
    interval: null,
    periodEnd: null,
    cancelAtPeriodEnd: false,
    trialEndsAt: null,
    hasBilling: false,
    shootsUsed: 0,
    shootsLimit: PLANS.studio.shootsPerMonth,
    nextShootFreesAt: null,
    aiUsedToday: 0,
    aiLimit: 0,
    clientVoices: PLANS.studio.clientVoices,
    billingOn: false,
  };
}

const PLANS_MIGRATION = "20261207000000_plans.sql";

function hostedDb(): SupabaseStorage["db"] {
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) {
    throw new AppError(503, "PLAN_UNAVAILABLE", "Your plan couldn't be checked right now. Please try again in a moment.");
  }
  return storage.db;
}

/** Turns the database's answer into a MyPlan, refusing anything unexpected. */
export function readMyPlan(row: Record<string, unknown>, billingOn: boolean): MyPlan {
  const plan = isPlanId(row.plan) ? row.plan : "free";
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
  const source = ["paid", "gift", "tester", "trial", "free"].includes(row.source as string) ? (row.source as MyPlan["source"]) : "free";
  return {
    plan,
    source,
    paidPlan: isPlanId(row.paidPlan) ? row.paidPlan : "free",
    status: text(row.status) ?? "none",
    interval: row.interval === "month" || row.interval === "year" ? row.interval : null,
    periodEnd: text(row.periodEnd),
    cancelAtPeriodEnd: row.cancelAtPeriodEnd === true,
    trialEndsAt: text(row.trialEndsAt),
    hasBilling: row.hasBilling === true,
    shootsUsed: count(row.shootsUsed),
    shootsLimit: count(row.shootsLimit),
    nextShootFreesAt: text(row.nextShootFreesAt),
    aiUsedToday: count(row.aiUsedToday),
    aiLimit: count(row.aiLimit),
    clientVoices: count(row.clientVoices),
    billingOn,
  };
}

/**
 * What a hosted account gets while the plans migration hasn't been run on
 * the database yet: Free, with nothing counted. Nobody can pay without that
 * migration either, so this gives nothing away, and it keeps the app usable
 * (making shoots and drafts) instead of refusing every request. AI calls are
 * still capped by the usage ledger (*_ai_usage.sql).
 */
export function setupPendingPlan(): MyPlan {
  return {
    ...localPlan(),
    plan: "free",
    shootsLimit: PLANS.free.shootsPerMonth,
    clientVoices: PLANS.free.clientVoices,
  };
}

/** The signed-in person's plan and usage. */
export async function currentPlan(): Promise<MyPlan> {
  if (!isHosted()) return localPlan();
  const { data, error } = await hostedDb().rpc("my_plan");
  if (isMissingFromDatabase(error)) {
    logMissingMigration("my_plan", PLANS_MIGRATION);
    return setupPendingPlan();
  }
  if (error || !data || typeof data !== "object") {
    console.error(`[plans] my_plan failed: ${error?.code ?? ""} ${error?.message?.slice(0, 200) ?? "no data"}`);
    throw new AppError(503, "PLAN_UNAVAILABLE", "Your plan couldn't be checked right now. Please try again in a moment.");
  }
  // Buying shows only once it works end to end: keys, database and Stripe's prices (lib/readiness.ts).
  return readMyPlan(data as Record<string, unknown>, await featureOn("payments"));
}

/** The signed-in person's plan id only. */
export async function currentPlanId(): Promise<PlanId> {
  return (await currentPlan()).plan;
}

const FEATURE_MESSAGES: Record<Feature, string> = {
  allOutputs: "Blog posts and TikTok scripts come with Creator.",
  allPlatforms: "Previews for every platform come with Creator.",
  editorPlugins: "Sending shoots from Lightroom and Resolve comes with Creator.",
  siteMatch: "Matching your own website comes with Creator.",
  credits: "Vendor credits come with Creator.",
  clientVoices: "A separate voice for each client comes with Studio.",
  reviewLinks: "Client review links come with Studio.",
  weekPlanner: "The week planner comes with Studio.",
  monthlyReport: "The monthly report comes with Studio.",
  autoPublish: "Posting for you, on a calendar, comes with Studio.",
  replies: "Replies in your voice come with Studio.",
};

/** Throws an upgrade refusal unless the person's plan has the feature. */
export async function requireFeature(feature: Feature, plan?: PlanId): Promise<void> {
  const have = plan ?? (await currentPlanId());
  if (PLANS[have].features.has(feature)) return;
  throw needsPlan(planFor(feature), FEATURE_MESSAGES[feature]);
}

/** Throws an upgrade refusal if the plan can't make one of these kinds of post. */
export function requireOutputs(make: readonly OutputKind[], plan: PlanId): void {
  const missing = make.find((kind) => !PLANS[plan].outputs.includes(kind));
  if (missing) throw needsPlan(planForOutput(missing), FEATURE_MESSAGES.allOutputs);
}

/** True when the plan is at least `wanted`. */
export async function hasPlan(wanted: PlanId): Promise<boolean> {
  return atLeast(await currentPlanId(), wanted);
}

/**
 * Counts one new shoot against the plan, or refuses when the person has
 * made their plan's shoots in the last 30 days. Call it just before the
 * shoot is saved. Does nothing locally.
 */
export async function countNewShoot(): Promise<void> {
  if (!isHosted()) return;
  const { error } = await hostedDb().rpc("start_shoot");
  if (!error) return;
  if (error.message.includes("cc_shoot_limit")) {
    const mine = await currentPlan().catch(() => null);
    const plan: PlanId = mine?.plan ?? "free";
    const next = plan === "free" ? "creator" : "studio";
    throw new AppError(
      429,
      SHOOT_LIMIT_CODE,
      plan === "studio"
        ? `You've made ${mine?.shootsLimit || PLANS.studio.shootsPerMonth} shoots in 30 days, the fair-use limit. One frees up as each passes 30 days; write to us if you need more.`
        : `That's all ${PLANS[plan].shootsPerMonth} shoots for this month on ${PLANS[plan].name}. ${PLANS[next].name} gives you ${
            next === "studio" ? "unlimited shoots" : `${PLANS[next].shootsPerMonth} a month`
          }, or one frees up as each passes 30 days.`,
    );
  }
  if (isMissingFromDatabase(error)) {
    // Not set up yet: nothing to count against (see setupPendingPlan).
    logMissingMigration("start_shoot", PLANS_MIGRATION);
    return;
  }
  console.error(`[plans] start_shoot failed: ${error.code ?? ""} ${error.message.slice(0, 200)}`);
  // Fail closed, as the AI ledger does.
  throw new AppError(503, "PLAN_UNAVAILABLE", "Your plan couldn't be checked right now. Please try again in a moment.");
}
