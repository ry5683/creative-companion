import { afterEach, describe, expect, it, vi } from "vitest";

/** What the database answers to the client's side, per test. */
let answer: { data: unknown; error: { code?: string; message: string } | null } = { data: null, error: null };
vi.mock("@/lib/auth", () => ({
  plainSupabase: () => ({ rpc: async () => answer }),
}));

const { openReview, ReviewOff, REVIEW_OFF_FIX } = await import("@/lib/reviewServer");
const TOKEN = "a".repeat(43);

describe("why the client's side can't open review links (hosted)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const reasonFor = async () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    const error = await openReview(TOKEN).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReviewOff);
    return (error as InstanceType<typeof ReviewOff>).reason;
  };

  it("tells a missing key from a key the database doesn't know", async () => {
    vi.stubEnv("CC_DEMO_KEY", "");
    expect(await reasonFor()).toBe("no-key");
    vi.stubEnv("CC_DEMO_KEY", "some-key");
    answer = { data: null, error: { code: "P0001", message: "cc_public_key" } };
    expect(await reasonFor()).toBe("key-mismatch");
  });

  it("spots the missing public site setup, and anything else", async () => {
    vi.stubEnv("CC_DEMO_KEY", "some-key");
    answer = { data: null, error: { code: "PGRST202", message: "Could not find the function public.open_review_link in the schema cache" } };
    expect(await reasonFor()).toBe("not-set-up");
    answer = { data: null, error: { code: "08006", message: "connection failure" } };
    expect(await reasonFor()).toBe("failing");
  });

  it("says how to fix each one, with the redeploy that a new Vercel variable needs", () => {
    expect(REVIEW_OFF_FIX["no-key"]).toMatch(/redeploy/);
    expect(REVIEW_OFF_FIX["key-mismatch"]).toMatch(/public_limits/);
    expect(REVIEW_OFF_FIX["not-set-up"]).toMatch(/20261206000000_public_site\.sql/);
  });
});
