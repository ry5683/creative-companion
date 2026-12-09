import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLANS, shownHighlights } from "@/lib/plans";
import type { FeatureStatus } from "@/lib/readiness";

/**
 * Features stay hidden until every setup step is done (lib/readiness.ts).
 * The database and Stripe are stand-ins here: `db` says which tables and
 * functions exist and how a review link answers.
 */

const db = vi.hoisted(() => ({
  tables: new Set<string>(),
  functions: new Set<string>(),
  reviewLink: "ok" as "ok" | "key" | "missing",
  prices: [] as string[],
  keyMatches: true,
}));

const missing = { code: "PGRST205", message: "Could not find the table in the schema cache" };

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  plainSupabase: () => ({
    from: (name: string) => ({
      select: () => ({ limit: async () => ({ error: db.tables.has(name) ? null : missing }) }),
    }),
    rpc: async (fn: string) => {
      if (fn === "forget_push_subscription") {
        return db.keyMatches ? { data: null, error: null } : { error: { code: "P0001", message: "cc_public_key" } };
      }
      if (fn === "open_review_link") {
        if (db.reviewLink === "key") return { error: { code: "P0001", message: "cc_public_key" } };
        if (db.reviewLink === "missing") return { error: { code: "PGRST202", message: "Could not find the function" } };
        return { data: null, error: null };
      }
      return db.functions.has(fn) ? { data: true, error: null } : { error: { code: "PGRST202", message: "Could not find the function" } };
    },
  }),
}));

vi.mock("@/lib/billing/stripe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing/stripe")>()),
  stripe: () => ({ prices: { list: async () => ({ data: db.prices.map((lookup_key) => ({ lookup_key })) }) } }),
}));

const { featureReport } = await import("@/lib/readinessServer");

const report = async () => featureReport(true);
const feature = (all: FeatureStatus[], id: string) => all.find((f) => f.id === id)!;

beforeEach(() => {
  db.tables = new Set();
  db.functions = new Set();
  db.reviewLink = "ok";
  db.prices = [];
  db.keyMatches = true;
});
afterEach(() => vi.unstubAllEnvs());

describe("on a computer with no accounts", () => {
  it("keeps what works locally, and leaves out what only exists online", async () => {
    const all = await report();
    expect(feature(all, "reviewLinks").on).toBe(true);
    expect(feature(all, "kindWords").on).toBe(true);
    expect(feature(all, "galleryLinks").on).toBe(true);
    expect(feature(all, "connectCodes").on).toBe(false);
    expect(feature(all, "payments").on).toBe(false);
    expect(feature(all, "signInApple").on).toBe(false);
  });

  it("turns notifications on only with their keys", async () => {
    expect(feature(await report(), "push").on).toBe(false);
    vi.stubEnv("CC_PUSH_PUBLIC_KEY", "pub");
    vi.stubEnv("CC_PUSH_PRIVATE_KEY", "priv");
    expect(feature(await report(), "push").on).toBe(true);
  });
});

describe("online", () => {
  beforeEach(() => {
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x");
  });

  it("hides review links until a made-up link answers the way a client's would", async () => {
    let links = feature(await report(), "reviewLinks");
    expect(links.on).toBe(false);
    expect(links.missing.join(" ")).toMatch(/CC_DEMO_KEY/);

    vi.stubEnv("CC_DEMO_KEY", "demo");
    db.reviewLink = "key";
    links = feature(await report(), "reviewLinks");
    expect(links.on).toBe(false);
    expect(links.missing.join(" ")).toMatch(/doesn't match/);

    db.reviewLink = "missing";
    expect(feature(await report(), "reviewLinks").missing.join(" ")).toMatch(/20261208000000_review_links/);

    db.reviewLink = "ok";
    expect(feature(await report(), "reviewLinks").on).toBe(true);
  });

  it("asks for kind words only after their migration, and only with review links", async () => {
    vi.stubEnv("CC_DEMO_KEY", "demo");
    let words = feature(await report(), "kindWords");
    expect(words.on).toBe(false);
    expect(words.missing.join(" ")).toMatch(/20261219000000_testimonials/);

    db.functions.add("cc_ready_testimonials");
    expect(feature(await report(), "kindWords").on).toBe(true);

    db.reviewLink = "missing";
    words = feature(await report(), "kindWords");
    expect(words.on).toBe(false);
    expect(words.missing[0]).toBe("First: Client review links.");
  });

  it("offers buying a plan only once Stripe has every price", async () => {
    vi.stubEnv("CC_DEMO_KEY", "demo");
    vi.stubEnv("STRIPE_SECRET_KEY", "rk_test");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec");
    db.tables.add("subscriptions");
    db.prices = ["creator_monthly", "creator_yearly", "studio_monthly"];
    const payments = feature(await report(), "payments");
    expect(payments.on).toBe(false);
    expect(payments.missing).toEqual([expect.stringMatching(/studio_yearly/)]);

    db.prices.push("studio_yearly");
    expect(feature(await report(), "payments").on).toBe(true);
  });

  it("needs the plugin to be out before connect codes show", async () => {
    vi.stubEnv("CC_DEMO_KEY", "demo");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_x");
    db.tables.add("connect_codes");
    const codes = feature(await report(), "connectCodes");
    expect(codes.on).toBe(false);
    expect(codes.missing).toEqual([expect.stringMatching(/CC_PLUGIN_CONNECT/)]);

    vi.stubEnv("CC_PLUGIN_CONNECT", "on");
    expect(feature(await report(), "connectCodes").on).toBe(true);
  });

  it("keeps a platform out of Connected accounts until posting for people is switched on and its keys are there", async () => {
    vi.stubEnv("PINTEREST_APP_ID", "id");
    vi.stubEnv("PINTEREST_APP_SECRET", "secret");
    const pinterest = feature(await report(), "post:pinterest");
    expect(pinterest.on).toBe(false);
    expect(pinterest.missing.join(" ")).toMatch(/NEXT_PUBLIC_CC_DIRECT_POSTING/);
  });

  it("shows the calendar once Vercel's job can get in, the server key matches, and email is set", async () => {
    db.tables.add("scheduled_posts");
    db.tables.add("push_subscriptions");
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.stubEnv("CC_EMAIL_FROM", "CC <a@b.c>");
    vi.stubEnv("CC_FOUNDER_EMAIL", "a@b.c");
    let calendar = feature(await report(), "planReminders");
    expect(calendar.on).toBe(false);
    expect(calendar.missing.join(" ")).toMatch(/CRON_SECRET/);
    expect(calendar.missing.join(" ")).toMatch(/CC_DEMO_KEY/);

    vi.stubEnv("CRON_SECRET", "s3cret");
    vi.stubEnv("CC_DEMO_KEY", "demo");
    db.keyMatches = false;
    calendar = feature(await report(), "planReminders");
    expect(calendar.missing).toEqual([expect.stringMatching(/doesn't match/)]);

    db.keyMatches = true;
    expect(feature(await report(), "planReminders").on).toBe(true);
  });

  it("says where to click, not which doc to read, for a Vercel setting", async () => {
    const step = feature(await report(), "passkeys").missing.join(" ");
    expect(step).toMatch(/Settings, Environment Variables/);
    expect(step).toMatch(/Redeploy/);
  });

  it("always has the client gallery: there's nothing to connect", async () => {
    expect(feature(await report(), "galleryLinks")).toMatchObject({ on: true, missing: [] });
  });
});

describe("plan lines", () => {
  it("mention client review links only once they work", () => {
    const line = /Client review links/;
    expect(shownHighlights(PLANS.studio, new Set()).some((l) => line.test(l))).toBe(false);
    expect(shownHighlights(PLANS.studio, new Set(["reviewLinks"])).some((l) => line.test(l))).toBe(true);
  });
});
