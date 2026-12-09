import { plainSupabase } from "./auth";
import { isMissingFromDatabase } from "./dbErrors";
import { letInConfigured } from "./letIn";
import { emailConfigured } from "./email";
import { PLAN_IDS, priceLookupKey, type PlanId } from "./plans";
import { PLATFORMS, type Platform } from "./platforms";
import { publicKey } from "./publicLimits";
import { READY_FEATURES, type FeatureStatus, type ReadyFeature } from "./readiness";
import { DIRECT_POSTING } from "./social/directPosting";
import { isHosted } from "./storage";

/**
 * Whether each feature works end to end, checked for real. Server only.
 * See lib/readiness.ts for the rule and docs/feature-readiness.md for the
 * founder's list of steps.
 *
 * Each feature is a list of checks. A check answers with nothing when it
 * passes, or with the step that's still missing, in words the founder can
 * follow. A feature is on only when every check passes. Checks of three
 * kinds:
 * - settings on Vercel (read at request time, never baked into the page)
 * - the database: a table, or a small "ready" function a migration adds,
 *   asked with the public key, so it only says whether the thing is there
 * - the outside service itself: Stripe has the prices, Supabase has Apple
 *   turned on, a review link opens the way a client's would
 *
 * The answers are kept for a minute per server, so pages stay fast. If a
 * check can't get an answer (the network blinked), the last answer stands,
 * so a hiccup doesn't make a working feature vanish.
 */

/** Nothing: passed. A string: the step still to do. "unknown": no answer this time. */
type Answer = string | null | "unknown";

interface Spec {
  id: string;
  name: string;
  shows: string;
  /** Features this one is part of: it's off while any of them is. */
  needs?: ReadyFeature[];
  /** "off": doesn't exist on a computer with no accounts. "on": works there with no setup. */
  local?: "on" | "off";
  checks: Array<() => Answer | Promise<Answer>>;
}

// ---- Kinds of check --------------------------------------------------------

const has = (name: string) => Boolean(process.env[name]?.trim());

/** Every named setting is there on the server. */
function env(names: string[], step: string): () => Answer {
  return () => (names.every(has) ? null : step);
}

const REDEPLOY = "then redeploy (a new setting only reaches the site after a redeploy)";

/** A table a migration makes. Asked with the public key: row-level security keeps every row hidden, but a missing table says so. */
function table(name: string, migration: string): () => Promise<Answer> {
  return async () => {
    // A computer with no accounts has no database to set up.
    if (!isHosted()) return null;
    const { error } = await plainSupabase().from(name).select("*").limit(0);
    return databaseAnswer(error, `Run supabase/migrations/${migration} in the Supabase SQL editor.`);
  };
}

/** A `cc_ready_*` function the migration adds at its end, for migrations that only change existing tables. */
function marker(fn: string, migration: string): () => Promise<Answer> {
  return async () => {
    if (!isHosted()) return null;
    const { error } = await plainSupabase().rpc(fn);
    return databaseAnswer(error, `Run supabase/migrations/${migration} in the Supabase SQL editor (again if you ran it before Dec 8: it's safe to run twice).`);
  };
}

function databaseAnswer(error: { code?: string | null; message?: string } | null, step: string): Answer {
  if (!error) return null;
  if (isMissingFromDatabase(error)) return step;
  // A refusal from the database itself (permission denied and the like) still means it's there.
  if (error.code && /^(PGRST\d+|[0-9A-Z]{5})$/.test(error.code)) return null;
  return "unknown";
}

// ---- Checks against the outside service -----------------------------------

/**
 * A client review link opens with the server's key, the way a client's
 * phone would: a made-up link must come back as "no such link". That
 * covers the key on Vercel, the key's copy in the database, and both
 * migrations the client's side needs.
 */
async function reviewLinksOpen(): Promise<Answer> {
  const key = publicKey();
  if (!key) return `Add CC_DEMO_KEY on Vercel (docs/deployment.md, "Public site"), ${REDEPLOY}.`;
  const { error } = await plainSupabase().rpc("open_review_link", { p_key: key, p_token: "readiness-check-not-a-link" });
  if (!error) return null;
  if (error.message?.includes("cc_public_key")) {
    return "The server's CC_DEMO_KEY doesn't match the database: save its hash again as docs/deployment.md (\"Public site\") says, with exactly the key that's on Vercel.";
  }
  if (isMissingFromDatabase(error)) {
    return "Run supabase/migrations/20261206000000_public_site.sql and 20261208000000_review_links.sql in the Supabase SQL editor.";
  }
  return "unknown";
}

const PAID: Exclude<PlanId, "free">[] = PLAN_IDS.filter((id): id is Exclude<PlanId, "free"> => id !== "free");

/** Stripe has an active price for every plan and interval (found by lookup key, lib/billing/stripe.ts). */
async function stripePrices(): Promise<Answer> {
  if (!has("STRIPE_SECRET_KEY")) return null; // Reported by the settings check.
  const wanted = PAID.flatMap((plan) => [priceLookupKey(plan, "month"), priceLookupKey(plan, "year")]);
  try {
    const { stripe } = await import("./billing/stripe");
    const found = await stripe().prices.list({ lookup_keys: wanted, active: true, limit: 20 });
    const missing = wanted.filter((key) => !found.data.some((price) => price.lookup_key === key));
    return missing.length ? `In Stripe, give active prices these lookup keys: ${missing.join(", ")} (docs/plans-and-billing.md).` : null;
  } catch (error) {
    const type = (error as { type?: string }).type;
    if (type === "StripeAuthenticationError" || type === "StripePermissionError") {
      return "Stripe refused STRIPE_SECRET_KEY. Check the key on Vercel, and that a restricted key may read Prices.";
    }
    return "unknown";
  }
}

/** Supabase has the Apple or Google provider turned on (Authentication, Sign In / Providers). */
function authProvider(provider: "apple" | "google", label: string): () => Promise<Answer> {
  return async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return "unknown";
    try {
      const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(5000), cache: "no-store" });
      if (!response.ok) return "unknown";
      const settings = (await response.json()) as { external?: Record<string, boolean> };
      return settings.external?.[provider] ? null : `Turn on ${label} in Supabase: Authentication, Sign In / Providers (docs/sign-in-options.md).`;
    } catch {
      return "unknown";
    }
  };
}

/** Sign in with Apple or Google is asked for in CC_SIGN_IN_WITH. */
function signInWith(provider: "apple" | "google"): () => Answer {
  return () => {
    const wanted = (process.env.CC_SIGN_IN_WITH ?? "").split(",").map((p) => p.trim().toLowerCase());
    return wanted.includes(provider) ? null : `Add ${provider} to CC_SIGN_IN_WITH on Vercel (for both: apple,google), ${REDEPLOY}.`;
  };
}

// ---- The features ----------------------------------------------------------

const DEMO_KEY = env(["CC_DEMO_KEY"], `Add CC_DEMO_KEY on Vercel (docs/deployment.md, "Public site"), ${REDEPLOY}.`);
// The secret key's name is read in two files only (tests/auth.test.ts); this asks lib/letIn.ts whether it's there.
// (It also needs CC_DEMO_KEY, which DEMO_KEY reports, so it's only judged once that's there.)
const SECRET_KEY = () =>
  !publicKey() || letInConfigured() ? null : `Add the Supabase secret key on Vercel (Supabase, Project Settings, API Keys, a secret key; its name is in docs/deployment.md), ${REDEPLOY}.`;
const EMAIL = () => (emailConfigured() ? null : `Set up email: RESEND_API_KEY, CC_EMAIL_FROM and CC_FOUNDER_EMAIL on Vercel (docs/deployment.md), ${REDEPLOY}.`);

const SPECS: Record<ReadyFeature, Spec> = {
  reviewLinks: {
    id: "reviewLinks",
    name: "Client review links",
    shows: "Share for review on a shoot (Studio), and its line on the Plan page",
    local: "on",
    checks: [reviewLinksOpen],
  },
  kindWords: {
    id: "kindWords",
    name: "Kind words and quote posts",
    shows: "After a client approves every post: their kind words, a Google review ask, and Make a quote post",
    needs: ["reviewLinks"],
    local: "on",
    checks: [marker("cc_ready_testimonials", "20261219000000_testimonials.sql")],
  },
  connectCodes: {
    id: "connectCodes",
    name: "Connect Lightroom or Resolve with a code",
    shows: "Settings > Export from > Connect Lightroom or Resolve",
    local: "off",
    checks: [
      SECRET_KEY,
      DEMO_KEY,
      table("connect_codes", "20261214000000_connect_codes.sql"),
      env(
        ["CC_PLUGIN_CONNECT"],
        `Once people have Lightroom plugin 1.1 and the new Resolve script (npm run plugin:package), add CC_PLUGIN_CONNECT=on on Vercel, ${REDEPLOY}.`,
      ),
    ],
  },
  payments: {
    id: "payments",
    name: "Buying a plan",
    shows: "Upgrade and Subscribe buttons on the Plan page and wherever a plan feature is asked for (until then: \"Paid plans open soon\")",
    local: "off",
    checks: [
      env(["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"], `Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET on Vercel (docs/plans-and-billing.md), ${REDEPLOY}.`),
      DEMO_KEY,
      table("subscriptions", "20261207000000_plans.sql"),
      stripePrices,
    ],
  },
  planReminders: {
    id: "planReminders",
    name: "Planned posts and reminders",
    shows: "Remind me / Schedule under an approved post, the week planner, \"fill my week\" in the bar, and Calendar in the menu",
    local: "on",
    checks: [
      table("scheduled_posts", "20261210000000_publishing.sql"),
      table("push_subscriptions", "20261213000000_approve_to_post.sql"),
      env(["CC_CRON_SECRET"], `Add CC_CRON_SECRET on Vercel and schedule the every-minute job (docs/publishing.md, "3. The every-minute job"), ${REDEPLOY}.`),
      EMAIL,
    ],
  },
  pinterestGoogle: {
    id: "pinterestGoogle",
    name: "Pinterest and Google Business Profile on the calendar",
    shows: "Remind me and the week planner for Pinterest and Google Business Profile posts (their drafts need nothing)",
    needs: ["planReminders"],
    local: "on",
    checks: [marker("cc_ready_pinterest_google", "20261218000000_pinterest_google.sql")],
  },
  push: {
    id: "push",
    name: "Notifications on this device",
    shows: "Notify me on this device, on the Calendar and the week planner",
    needs: ["planReminders"],
    checks: [env(["CC_PUSH_PUBLIC_KEY", "CC_PUSH_PRIVATE_KEY"], `Add CC_PUSH_PUBLIC_KEY and CC_PUSH_PRIVATE_KEY on Vercel (docs/publishing.md), ${REDEPLOY}.`)],
  },
  signInApple: {
    id: "signInApple",
    name: "Sign in with Apple",
    shows: "Sign in with Apple on the sign-in page",
    local: "off",
    checks: [signInWith("apple"), authProvider("apple", "Apple")],
  },
  signInGoogle: {
    id: "signInGoogle",
    name: "Sign in with Google",
    shows: "Sign in with Google on the sign-in page",
    local: "off",
    checks: [signInWith("google"), authProvider("google", "Google")],
  },
  passkeys: {
    id: "passkeys",
    name: "Passkeys",
    shows: "Sign in with a passkey, and Passkeys in Settings > You",
    local: "off",
    checks: [env(["CC_PASSKEYS"], `Add CC_PASSKEYS=on on Vercel (docs/sign-in-options.md), ${REDEPLOY}.`)],
  },
  askForAccess: {
    id: "askForAccess",
    name: "Ask for access",
    shows: "Ask for access on the sign-in page",
    local: "on",
    checks: [DEMO_KEY, table("access_requests", "20261216000000_invites.sql")],
  },
  inviteCodes: {
    id: "inviteCodes",
    name: "Invite codes",
    shows: "I have an invite code, on the sign-in page",
    local: "on",
    checks: [DEMO_KEY, SECRET_KEY, table("invite_codes", "20261216000000_invites.sql")],
  },
  earlyAccessList: {
    id: "earlyAccessList",
    name: "Early access list",
    shows: "The email box on the landing page",
    local: "on",
    checks: [DEMO_KEY, table("waitlist", "20261206000000_public_site.sql")],
  },
  feedback: {
    id: "feedback",
    name: "Feedback button",
    shows: "Feedback in the top bar",
    local: "off",
    checks: [
      async () => {
        if (emailConfigured()) return null;
        const inbox = await table("feedback", "20261215000000_admin_board.sql")();
        return inbox === null ? null : inbox === "unknown" ? "unknown" : `Set up email (docs/deployment.md) or run supabase/migrations/20261215000000_admin_board.sql, so notes reach you.`;
      },
    ],
  },
  galleryLinks: {
    id: "galleryLinks",
    name: "Start from a client gallery",
    shows: "New shoot: paste a gallery link, then add the photos or ZIP downloaded from it. Nothing to connect, nothing to set up.",
    local: "on",
    checks: [],
  },
};

/** Posting straight to one platform: shown on the Setup list, and used for Settings > Connected accounts. */
function platformSpec(platform: Platform): Spec {
  const app: Partial<Record<Platform, [string, string, string]>> = {
    instagram: ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET", "Instagram"],
    facebook: ["FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET", "Facebook"],
    threads: ["THREADS_APP_ID", "THREADS_APP_SECRET", "Threads"],
    x: ["X_CLIENT_ID", "X_CLIENT_SECRET", "X"],
    linkedin: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LinkedIn"],
    pinterest: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET", "Pinterest"],
    google: ["GOOGLE_BUSINESS_CLIENT_ID", "GOOGLE_BUSINESS_CLIENT_SECRET", "Google Business Profile"],
  };
  const keys = app[platform];
  const label = keys?.[2] ?? "Bluesky";
  const checks: Spec["checks"] = [
    () =>
      DIRECT_POSTING
        ? null
        : `Posting for people is switched off everywhere. Once the platforms approve the app, add NEXT_PUBLIC_CC_DIRECT_POSTING=on on Vercel, ${REDEPLOY}.`,
    table("social_accounts", "20261210000000_publishing.sql"),
  ];
  if (keys) {
    checks.push(env([keys[0], keys[1]], `Once ${label} has approved the app, add ${keys[0]} and ${keys[1]} on Vercel (docs/publishing.md), ${REDEPLOY}.`));
  }
  return {
    id: `post:${platform}`,
    ...(platform === "pinterest" || platform === "google" ? { needs: ["pinterestGoogle" as const] } : {}),
    name: `Post for you on ${label}`,
    shows: `${label} in Settings > Connected accounts, and Post it for me on ${label} posts (Studio)`,
    checks,
  };
}

// ---- Running the checks ----------------------------------------------------

const KEEP_MS = 60_000;
let kept: { at: number; report: Promise<FeatureStatus[]> } | null = null;
/** The last real answer for each feature, for when a check gets none. */
const lastOn = new Map<string, boolean>();

/** One feature's own checks, all at once. Whether the features it needs are on is added afterwards. */
async function run(spec: Spec): Promise<FeatureStatus> {
  const status = (ok: boolean, missing: string[]): FeatureStatus => ({ id: spec.id, name: spec.name, shows: spec.shows, on: ok, missing });
  if (!isHosted() && spec.local === "off") return status(false, ["Only on the hosted site."]);
  const checks = !isHosted() && spec.local === "on" ? [] : spec.checks;
  const answers = await Promise.all(
    checks.map(async (check) => {
      try {
        return await check();
      } catch {
        return "unknown" as const;
      }
    }),
  );
  const missing = answers.filter((a): a is string => typeof a === "string" && a !== "unknown");
  if (missing.length === 0 && answers.includes("unknown")) {
    const before = lastOn.get(spec.id) ?? false;
    return status(before, before ? [] : ["Couldn't check just now. It's checked again within a minute."]);
  }
  lastOn.set(spec.id, missing.length === 0);
  return status(missing.length === 0, missing);
}

async function check(): Promise<FeatureStatus[]> {
  const specs = [...READY_FEATURES.map((id) => SPECS[id]), ...PLATFORMS.map(platformSpec)];
  const results = await Promise.all(specs.map(run));
  // A feature is off while one it's part of is off (kind words need review links).
  // READY_FEATURES lists those first, so one pass in order settles it.
  const on = new Map<string, boolean>();
  return results.map((result, i) => {
    const first = (specs[i].needs ?? []).filter((id) => !on.get(id)).map((id) => `First: ${SPECS[id].name}.`);
    const settled = first.length ? { ...result, on: false, missing: [...first, ...result.missing] } : result;
    on.set(settled.id, settled.on);
    return settled;
  });
}

/** Every feature with whether it's on and what's missing. `fresh` skips the minute's copy (the admin board's Check again). */
export function featureReport(fresh = false): Promise<FeatureStatus[]> {
  if (fresh || !kept || Date.now() - kept.at > KEEP_MS) {
    const report = check();
    kept = { at: Date.now(), report };
    report.catch(() => {
      if (kept?.report === report) kept = null;
    });
  }
  return kept.report;
}

/** The features that are on, for the browser (GET /api/features) and signed-out pages. */
export async function featuresOn(): Promise<ReadyFeature[]> {
  const report = await featureReport();
  return READY_FEATURES.filter((id) => report.find((s) => s.id === id)?.on);
}

/** True when a feature works end to end. Server code checks this before doing the thing, not only the page before showing it. */
export async function featureOn(id: ReadyFeature): Promise<boolean> {
  return (await featureReport()).find((s) => s.id === id)?.on ?? false;
}

/** True when people can connect this platform and have posts go out on it. */
export async function platformReady(platform: Platform): Promise<boolean> {
  return (await featureReport()).find((s) => s.id === `post:${platform}`)?.on ?? false;
}
