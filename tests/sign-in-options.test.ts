import { afterEach, describe, expect, it, vi } from "vitest";
import { callbackError, enabledProvider, hasCodeVerifier, passkeysOn, signInProviders } from "@/lib/signInOptions";
import { passkeyError, readCeremony } from "@/lib/passkeyServer";

/**
 * Sign in with Apple, Google and passkeys (lib/signInOptions,
 * lib/passkeyServer, app/auth/oauth, app/auth/callback). The trips to Apple,
 * Google and Supabase themselves need real accounts; these check the parts
 * that decide what is shown and what is refused.
 */

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("which ways to sign in are shown", () => {
  it("shows Apple and Google only once switched on, Apple first", () => {
    expect(signInProviders({})).toEqual([]);
    expect(signInProviders({ CC_SIGN_IN_WITH: "google" })).toEqual(["google"]);
    expect(signInProviders({ CC_SIGN_IN_WITH: " Google , apple,facebook" })).toEqual(["apple", "google"]);
  });

  it("starts only a provider that is switched on", () => {
    const env = { CC_SIGN_IN_WITH: "google" };
    expect(enabledProvider("google", env)).toBe("google");
    expect(enabledProvider("apple", env)).toBeNull();
    expect(enabledProvider("github", env)).toBeNull();
    expect(enabledProvider(null, env)).toBeNull();
  });

  it("keeps passkeys off unless CC_PASSKEYS=on", () => {
    expect(passkeysOn({})).toBe(false);
    expect(passkeysOn({ CC_PASSKEYS: "yes" })).toBe(false);
    expect(passkeysOn({ CC_PASSKEYS: "on" })).toBe(true);
  });
});

describe("coming back from Apple or Google", () => {
  it("names what went wrong in a way the sign-in page can explain", () => {
    const q = (s: string) => new URLSearchParams(s);
    expect(callbackError(q("code=abc"))).toBeNull();
    expect(callbackError(q("error=access_denied&error_code=signup_disabled"))).toBe("no-account");
    expect(callbackError(q("error=server_error&error_description=Signups+not+allowed+for+this+instance"))).toBe("no-account");
    expect(callbackError(q("error=user_cancelled_authorize"))).toBe("cancelled");
    expect(callbackError(q("error=server_error&error_description=Unable+to+exchange+external+code"))).toBe("provider");
  });

  it("finishes only in the window that holds the one-time secret", () => {
    expect(hasCodeVerifier(["sb-abcd-auth-token-code-verifier"])).toBe(true);
    expect(hasCodeVerifier(["sb-abcd-auth-token-flow-0a1b2c-code-verifier"])).toBe(true);
    expect(hasCodeVerifier(["sb-abcd-auth-token", "sb-abcd-auth-token-flows-code-verifier", "cc_active"])).toBe(false);
  });

  it("never starts or finishes on another host, and sends unknown providers back to sign in", async () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("CC_SIGN_IN_WITH", "google");
    const { NextRequest } = await import("next/server");
    const start = (await import("@/app/auth/oauth/route")).GET;
    const finish = (await import("@/app/auth/callback/route")).GET;
    const evil = new NextRequest("http://evil.example/auth/oauth?provider=google", { headers: { host: "evil.example" } });
    expect((await start(evil)).status).toBe(404);
    expect((await finish(new NextRequest("http://evil.example/auth/callback?code=x", { headers: { host: "evil.example" } }))).status).toBe(404);
    const apple = await start(new NextRequest("http://localhost:3000/auth/oauth?provider=apple", { headers: { host: "localhost:3000" } }));
    expect(apple.headers.get("location")).toBe("/sign-in?error=provider");
    const noSecret = await finish(new NextRequest("http://localhost:3000/auth/callback?code=x", { headers: { host: "localhost:3000" } }));
    expect(noSecret.headers.get("location")).toBe("/sign-in?error=provider");
    const noAccount = await finish(
      new NextRequest("http://localhost:3000/auth/callback?error=access_denied&error_code=signup_disabled", { headers: { host: "localhost:3000" } }),
    );
    expect(noAccount.headers.get("location")).toBe("/sign-in?error=no-account");
  });
});

describe("passkeys", () => {
  it("accepts only a well-formed answer from the device", () => {
    const credential = { id: "abc", rawId: "abc", type: "public-key", response: {} };
    expect(readCeremony({ challengeId: "3f2a9c1e-0000-4000-8000-000000000000", credential })).toEqual({
      challengeId: "3f2a9c1e-0000-4000-8000-000000000000",
      credential,
    });
    for (const body of [{}, { challengeId: "x", credential }, { challengeId: "3f2a9c1e-0000", credential: "abc" }, { challengeId: "3f2a9c1e-0000", credential: {} }]) {
      expect(() => readCeremony(body)).toThrow();
    }
  });

  it("explains Supabase's passkey errors plainly", () => {
    expect(passkeyError({ code: "webauthn_challenge_expired" }, "sign-in").message).toMatch(/too long/);
    expect(passkeyError({ code: "webauthn_credential_not_found" }, "sign-in").message).toMatch(/isn't on any account/);
    expect(passkeyError({ code: "webauthn_credential_exists" }, "add").status).toBe(409);
    expect(passkeyError({ status: 429 }, "add").status).toBe(429);
    expect(passkeyError({ code: "passkey_disabled" }, "sign-in").status).toBe(404);
  });

  it("refuses every passkey route while passkeys are off", async () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("CC_PASSKEYS", "");
    const options = (await import("@/app/api/auth/passkey/options/route")).POST;
    const verify = (await import("@/app/api/auth/passkey/verify/route")).POST;
    const req = (path: string) =>
      new Request(`http://localhost:3000${path}`, { method: "POST", headers: { host: "localhost:3000", "content-type": "application/json" }, body: "{}" });
    expect((await options(req("/api/auth/passkey/options"))).status).toBe(404);
    expect((await verify(req("/api/auth/passkey/verify"))).status).toBe(404);
  });
});
