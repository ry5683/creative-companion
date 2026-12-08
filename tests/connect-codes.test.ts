import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECT_ALPHABET, hashConnectCode, isConnectApp, makeConnectCode, normalizeConnectCode } from "@/lib/connectCodes";

/** What the database and Supabase's sign-in answer, per test, and what they were asked. */
const calls: { rpc: [string, Record<string, unknown>][]; links: string[]; verified: string[] } = { rpc: [], links: [], verified: [] };
let redeemed: unknown = [{ email: "ana@studio.com" }];
let rpcError: { code?: string; message: string } | null = null;

vi.mock("@/lib/auth", () => ({
  plainSupabase: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.rpc.push([fn, args]);
      return rpcError ? { data: null, error: rpcError } : { data: redeemed, error: null };
    },
    auth: {
      verifyOtp: async ({ token_hash }: { token_hash: string }) => {
        calls.verified.push(token_hash);
        return {
          data: { session: { access_token: "access", refresh_token: "refresh", expires_at: 2_000_000_000, user: { email: "ana@studio.com" } } },
          error: null,
        };
      },
    },
  }),
}));

vi.mock("@supabase/supabase-js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@supabase/supabase-js")>()),
  createClient: () => ({
    auth: {
      admin: {
        generateLink: async ({ email }: { email: string }) => {
          calls.links.push(email);
          return { data: { properties: { hashed_token: "hashed-link-token" } }, error: null };
        },
      },
    },
  }),
}));

const { redeemConnectCode, startConnectCode, connectConfigured } = await import("@/lib/connectServer");

describe("connect codes", () => {
  it("are 8 letters in two groups, never digits, I or O", () => {
    for (let i = 0; i < 200; i++) {
      const code = makeConnectCode();
      expect(code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
      expect(code).not.toMatch(/[IO]/);
    }
    expect(CONNECT_ALPHABET).toHaveLength(24);
  });

  it("read what people type forgivingly, and refuse anything else", () => {
    expect(normalizeConnectCode(" kmtr-qwhx ")).toBe("KMTRQWHX");
    expect(normalizeConnectCode("KMTR QWHX")).toBe("KMTRQWHX");
    expect(normalizeConnectCode("123456")).toBeNull();
    expect(normalizeConnectCode("KMTR-QWH0")).toBeNull();
    expect(normalizeConnectCode("KMTR-QWHXA")).toBeNull();
    expect(normalizeConnectCode(42)).toBeNull();
    expect(isConnectApp("resolve")).toBe(true);
    expect(isConnectApp("photoshop")).toBe(false);
  });

  it("are kept only as a hash", () => {
    expect(hashConnectCode("KMTRQWHX")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashConnectCode("KMTRQWHX")).not.toContain("KMTR");
  });
});

describe("trading a connect code for the plugin's login (hosted)", () => {
  beforeEach(() => {
    calls.rpc = [];
    calls.links = [];
    calls.verified = [];
    redeemed = [{ email: "ana@studio.com" }];
    rpcError = null;
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("CC_DEMO_KEY", "server-key");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("uses the code up in the database first, then signs its owner in without an email", async () => {
    const login = await redeemConnectCode("kmtr-qwhx", "lightroom");
    expect(calls.rpc).toEqual([["redeem_connect_code", { p_key: "server-key", p_hash: hashConnectCode("KMTRQWHX"), p_app: "lightroom" }]]);
    expect(calls.links).toEqual(["ana@studio.com"]);
    expect(calls.verified).toEqual(["hashed-link-token"]);
    expect(login).toEqual({ accessToken: "access", refreshToken: "refresh", expiresAt: 2_000_000_000, email: "ana@studio.com" });
  });

  it("refuses a wrong, used or expired code without making a login", async () => {
    redeemed = [];
    await expect(redeemConnectCode("KMTR-QWHX", "resolve")).rejects.toMatchObject({ status: 400, code: "CONNECT_CODE_INVALID" });
    await expect(redeemConnectCode("123456", "resolve")).rejects.toMatchObject({ status: 400 });
    expect(calls.links).toEqual([]);
  });

  it("is off, without using up the code, when a server key is missing", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(connectConfigured()).toBe(false);
    await expect(redeemConnectCode("KMTR-QWHX", "lightroom")).rejects.toMatchObject({ status: 503, code: "CONNECT_UNAVAILABLE" });
    expect(calls.rpc).toEqual([]);
  });

  it("says it's off when the database isn't set up yet", async () => {
    rpcError = { code: "PGRST202", message: "Could not find the function public.redeem_connect_code in the schema cache" };
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(redeemConnectCode("KMTR-QWHX", "lightroom")).rejects.toMatchObject({ code: "CONNECT_UNAVAILABLE" });
    expect(log.mock.calls[0][0]).toContain("20261214000000_connect_codes.sql");
    log.mockRestore();
  });

  it("sends the database only the hash of a new code", async () => {
    const sent: [string, Record<string, unknown>][] = [];
    const storage = {
      db: {
        rpc: async (fn: string, args: Record<string, unknown>) => {
          sent.push([fn, args]);
          return { data: "2026-12-08T05:00:00+00:00", error: null };
        },
      },
    } as unknown as Parameters<typeof startConnectCode>[0];
    const made = await startConnectCode(storage);
    expect(made.code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
    expect(made.expiresAt).toBe("2026-12-08T05:00:00.000Z");
    expect(sent).toEqual([["start_connect_code", { p_hash: hashConnectCode(made.code.replace("-", "")) }]]);
  });
});
