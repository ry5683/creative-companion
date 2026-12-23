import { generateKeyPairSync, verify } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accountDeletionAvailable } from "@/lib/accountDeletion";
import { APNS_ENDPOINT_PREFIX, NATIVE_APP_AGENT, isNativeApp } from "@/lib/nativeApp";
import { apnsKeys, appleToken, isAppleDevice, providerToken } from "@/lib/social/apns";
import { notifyReady } from "@/lib/social/notify";
import type { PostRecord } from "@/lib/social/store";
import { isPublicPage } from "@/lib/publicPages";
import { isReviewSignIn } from "@/lib/reviewSignIn";
import { proxy } from "@/proxy";

/** The iPhone app (docs/ios-app.md): what changes inside it, and that the website stays as it was. */

const TOKEN = "a1".repeat(32);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the website is unchanged", () => {
  it("is never the app on the server or in a plain browser", () => {
    expect(isNativeApp()).toBe(false);
  });

  it("keeps the landing page for a browser, and opens the app on sign-in", () => {
    vi.stubEnv("CC_STORAGE", "supabase");
    const at = (agent: string) => proxy(new NextRequest("https://creative-companion.app/", { headers: { "user-agent": agent } }));
    expect(new URL(at("Mozilla/5.0 Safari").headers.get("location") ?? "").pathname).toBe("/welcome");
    expect(new URL(at(`Mozilla/5.0 ${NATIVE_APP_AGENT}`).headers.get("location") ?? "").pathname).toBe("/sign-in");
  });
});

describe("paying in the iPhone app", () => {
  it("ends Stripe on a page that needs no account, since the Safari sheet has its own cookies", () => {
    expect(isPublicPage("/back-to-app?plan=welcome")).toBe(true);
  });
});

describe("notifications for the iPhone app", () => {
  it("knows an iPhone's device by Apple's own address for it", () => {
    const endpoint = `${APNS_ENDPOINT_PREFIX}${TOKEN}`;
    expect(isAppleDevice(endpoint)).toBe(true);
    expect(appleToken(endpoint)).toBe(TOKEN);
    expect(isAppleDevice("https://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(appleToken(`${APNS_ENDPOINT_PREFIX}not-hex`)).toBeNull();
  });

  it("is off until Apple's key, key ID and team ID are all set", () => {
    vi.stubEnv("CC_APNS_KEY", "");
    expect(apnsKeys()).toBeNull();
  });

  it("signs Apple's token with the .p8 key (ES256)", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    vi.stubEnv("CC_APNS_KEY", privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n"));
    vi.stubEnv("CC_APNS_KEY_ID", "KEY1234567");
    vi.stubEnv("CC_APNS_TEAM_ID", "TEAM123456");
    const keys = apnsKeys();
    expect(keys).toMatchObject({ keyId: "KEY1234567", teamId: "TEAM123456", bundleId: "app.creativecompanion.ios", host: "https://api.push.apple.com" });
    const [header, claims, signature] = providerToken(keys!, Date.parse("2026-12-09T12:00:00Z")).split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ iss: "TEAM123456" });
    const ok = verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    expect(ok).toBe(true);
  });

  it("leaves iPhones alone (and keeps them) while Apple's keys aren't set", async () => {
    vi.stubEnv("CC_APNS_KEY", "");
    vi.stubEnv("CC_PUSH_PUBLIC_KEY", "");
    const forgotten: string[] = [];
    const post = { id: "p1", platform: "instagram", mode: "ask", body: "Hi", projectName: "Shoot", media: [], publishAt: "2026-12-09T12:00:00Z" } as unknown as PostRecord;
    const tally = await notifyReady(
      [{ post, userId: "u1", email: null, devices: [{ endpoint: `${APNS_ENDPOINT_PREFIX}${TOKEN}`, p256dh: "apns", auth: "apns" }], studio: true }],
      { forgetDevice: async (endpoint) => void forgotten.push(endpoint) },
    );
    expect(tally).toEqual({ people: 0, pushes: 0, emails: 0 });
    expect(forgotten).toEqual([]);
  });
});

describe("deleting an account (App Store rule)", () => {
  it("is only offered once the server has its Supabase secret key", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(accountDeletionAvailable()).toBe(false);
  });
});

describe("App Review's sign-in", () => {
  it("lets only the review address use the fixed code, and only while it's set up", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
    vi.stubEnv("CC_REVIEW_EMAIL", "Review@Example.com");
    vi.stubEnv("CC_REVIEW_CODE", "4821390775");
    expect(isReviewSignIn("review@example.com", "4821390775")).toBe(true);
    expect(isReviewSignIn("review@example.com", "4821390000")).toBe(false);
    expect(isReviewSignIn("someone@example.com", "4821390775")).toBe(false);
    vi.stubEnv("CC_REVIEW_CODE", "123456"); // too short to be safe
    expect(isReviewSignIn("review@example.com", "123456")).toBe(false);
    // Guessing: after ten tries even the right code is refused for a while.
    vi.stubEnv("CC_REVIEW_CODE", "4821390775");
    for (let i = 0; i < 10; i++) isReviewSignIn("review@example.com", String(1000000000 + i));
    expect(isReviewSignIn("review@example.com", "4821390775")).toBe(false);
    vi.stubEnv("CC_REVIEW_CODE", "");
    expect(isReviewSignIn("review@example.com", "4821390775")).toBe(false);
  });
});
