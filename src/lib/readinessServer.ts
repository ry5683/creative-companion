import { plainSupabase } from "./auth";
import { isMissingFromDatabase } from "./dbErrors";
import { letInConfigured } from "./letIn";
import { emailConfigured } from "./email";
import { PLAN_IDS, priceLookupKey, type PlanId } from "./plans";
import { PLATFORMS, type Platform } from "./platforms";
import { publicKey } from "./publicLimits";
import { READY_FEATURES, type FeatureStatus, type ReadyFeature } from "./readiness";
import { cronSecret } from "./cronSecret";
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

/**
 * How to do the two kinds of step everyone repeats, said as screens and
 * buttons, because the Setup list is often read on a phone with the
 * dashboard open in another tab. The full guide with every value is
 * docs/feature-readiness.md.
 */
const REDEPLOY = "then in Vercel open Deployments, the top Production one, the ⋯ menu, Redeploy (a new setting only reaches the site after a redeploy)";
/** One or more settings to add on Vercel. */
const vercel = (what: string) =>
  `In Vercel: your project, Settings, Environment Variables, add ${what} for Production, ${REDEPLOY}.`;
/** A migration file to run. */
const runSql = (files: string) =>
  `In Supabase: SQL Editor, New query, paste the whole of ${files} (on GitHub: open the file, then the Copy raw file button), and press Run.`;

/** A table a migration makes. Asked with the public key: row-level security keeps every row hidden, but a missing table says so. */
function table(name: string, migration: string): () => Promise<Answer> {
  return async () => {
    // A computer with no accounts has no database to set up.
    if (!isHosted()) return null;
    const { error } = await plainSupabase().from(name).select("*").limit(0);
    return databaseAnswer(error, runSql(`supabase/migrations/${migration}`));
  };
}

/** A `cc_ready_*` function the migration adds at its end, for migrations that only change existing tables. */
function marker(fn: string, migration: string): () => Promise<Answer> {
  return async () => {
    if (!isHosted()) return null;
    const { error } = await plainSupabase().rpc(fn);
    return databaseAnswer(error, `${runSql(`supabase/migrations/${migration}`)} Again if you ran it before Dec 8: it's safe to run twice.`);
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
  if (!key) return SERVER_KEY_STEP;
  const { error } = await plainSupabase().rpc("open_review_link", { p_key: key, p_token: "readiness-check-not-a-link" });
  if (!error) return null;
  if (error.message?.includes("cc_public_key")) {
    return KEY_MISMATCH_STEP;
  }
  if (isMissingFromDatabase(error)) {
    return runSql("supabase/migrations/20261206000000_public_site.sql, then 20261208000000_review_links.sql");
  }
  return "unknown";
}

/**
 * The every-minute job reaches everyone's due posts with the server key
 * (lib/social/store.ts, workerStore), so the key must be set and match its
 * hash in the database. A made-up device is forgotten with it: nothing
 * changes, and a wrong key is refused.
 */
async function serverKeyWorks(): Promise<Answer> {
  if (!isHosted()) return null;
  const key = publicKey();
  if (!key) return SERVER_KEY_STEP;
  const { error } = await plainSupabase().rpc("forget_push_subscription", { p_key: key, p_endpoint: "readiness-check-not-a-device" });
  if (!error) return null;
  if (error.message?.includes("cc_public_key")) return KEY_MISMATCH_STEP;
  // A missing function is the approve-to-post migration, which its own table check reports.
  if (isMissingFromDatabase(error)) return null;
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
    return missing.length
      ? `In Stripe: Product catalog, open the product, add a recurring price (Advanced: Lookup key) for each of: ${missing.join(", ")}. Prices are Creator $20/month and $200/year, Studio $40/month and $400/year.`
      : null;
  } catch (error) {
    const type = (error as { type?: string }).type;
    if (type === "StripeAuthenticationError" || type === "StripePermissionError") {
      return "Stripe refused STRIPE_SECRET_KEY. In Stripe: Developers, API keys, your restricted key, Edit: Prices and Products need Read. Then check the key on Vercel is that one.";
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
      return settings.external?.[provider] ? null : `In Supabase: Authentication, Sign In / Providers, ${label}: paste its client ID and secret, switch it on, Save (docs/sign-in-options.md has where to get them).`;
    } catch {
      return "unknown";
    }
  };
}

/** Sign in with Apple or Google is asked for in CC_SIGN_IN_WITH. */
function signInWith(provider: "apple" | "google"): () => Answer {
  return () => {
    const wanted = (process.env.CC_SIGN_IN_WITH ?? "").split(",").map((p) => p.trim().toLowerCase());
    return wanted.includes(provider) ? null : vercel(`CC_SIGN_IN_WITH with ${provider} in it (for both: apple,google)`);
  };
}

// ---- The features ----------------------------------------------------------

const SERVER_KEY_STEP = vercel(
  "CC_DEMO_KEY, a long random string (on a Mac, Terminal: openssl rand -hex 32), and save its hash in Supabase (SQL Editor: update public.public_limits set key_hash = encode(sha256(convert_to('THE KEY', 'UTF8')), 'hex');)",
);
const KEY_MISMATCH_STEP =
  "The CC_DEMO_KEY on Vercel doesn't match the hash in the database. In Supabase, SQL Editor, run: update public.public_limits set key_hash = encode(sha256(convert_to('THE KEY', 'UTF8')), 'hex'); with exactly the value on Vercel (no spaces before or after).";
const DEMO_KEY = env(["CC_DEMO_KEY"], SERVER_KEY_STEP);
// The secret key's name is read in two files only (tests/auth.test.ts); this asks lib/letIn.ts whether it's there.
// (It also needs CC_DEMO_KEY, which DEMO_KEY reports, so it's only judged once that's there.)
const SECRET_KEY = () =>
  !publicKey() || letInConfigured() ? null : vercel("the Supabase secret key (its exact name is in docs/deployment.md, the row for sb_secret_…): in Supabase, Project Settings, API Keys, Secret keys, copy one");
const EMAIL_STEP = vercel(
  "RESEND_API_KEY (Resend: API Keys, Create API key, Sending access), CC_EMAIL_FROM (like Creative Companion <hello@creative-companion.app>, on a domain verified in Resend) and CC_FOUNDER_EMAIL (your own email)",
);
const EMAIL = () => (emailConfigured() ? null : EMAIL_STEP);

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
        `Once people have Lightroom plugin 1.1 and the new Resolve script (npm run plugin:package): ${vercel("CC_PLUGIN_CONNECT with the value on")}`,
      ),
    ],
  },
  payments: {
    id: "payments",
    name: "Buying a plan",
    shows: "Upgrade and Subscribe buttons on the Plan page and wherever a plan feature is asked for (until then: \"Paid plans open soon\")",
    local: "off",
    checks: [
      env(
        ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
        vercel(
          "STRIPE_SECRET_KEY (Stripe: Developers, API keys, Create restricted key; rk_…) and STRIPE_WEBHOOK_SECRET (Stripe: Developers, Webhooks, your endpoint, Signing secret; whsec_…)",
        ),
      ),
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
      () => (cronSecret() ? null : vercel("CRON_SECRET, a long random string (on a Mac, Terminal: openssl rand -hex 32). Vercel's every-minute job then runs by itself")),
      serverKeyWorks,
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
    checks: [
      env(
        ["CC_PUSH_PUBLIC_KEY", "CC_PUSH_PRIVATE_KEY"],
        vercel("CC_PUSH_PUBLIC_KEY and CC_PUSH_PRIVATE_KEY: on a Mac, Terminal: npx web-push generate-vapid-keys, then copy its Public Key and Private Key"),
      ),
    ],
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
    checks: [env(["CC_PASSKEYS"], `First in Supabase: Authentication, Passkeys, on (docs/sign-in-options.md). Then: ${vercel("CC_PASSKEYS with the value on")}`)],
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
        return inbox === null ? null : inbox === "unknown" ? "unknown" : `Either one, so notes reach you: ${runSql("supabase/migrations/20261215000000_admin_board.sql")} Or set up email: ${EMAIL_STEP}`;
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
        : `Posting for people is switched off everywhere. Once the platforms approve the app: ${vercel("NEXT_PUBLIC_CC_DIRECT_POSTING with the value on")}`,
    table("social_accounts", "20261210000000_publishing.sql"),
  ];
  if (keys) {
    checks.push(env([keys[0], keys[1]], `Once ${label} has approved the app (docs/publishing.md): ${vercel(`${keys[0]} and ${keys[1]}`)}`));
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
