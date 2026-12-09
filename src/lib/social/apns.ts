import { connect, constants } from "node:http2";
import { createPrivateKey, sign } from "node:crypto";

/**
 * Notifications for the iPhone app (docs/ios-app.md), sent straight to
 * Apple's push service (APNs) over HTTP/2. Browsers use Web Push instead
 * (notify.ts). An iPhone app's device is kept in the same device list as
 * browsers, with Apple's own address for it as the "endpoint"
 * (https://api.push.apple.com/3/device/<token>), so saving, removing and
 * forgetting devices work the same for both.
 *
 * Needs, on Vercel (from Apple Developer > Keys, a key with Apple Push
 * Notifications service turned on):
 * - CC_APNS_KEY: the .p8 file's text (BEGIN/END lines included)
 * - CC_APNS_KEY_ID: the key's 10-character ID
 * - CC_APNS_TEAM_ID: your 10-character Team ID
 * - CC_APNS_BUNDLE_ID: the app's bundle ID (default app.creativecompanion.ios)
 * - CC_APNS_SANDBOX=on only for builds run straight from Xcode; TestFlight
 *   and App Store builds use the normal service.
 */

const DEVICE_PATH = "/3/device/";
const PRODUCTION = "https://api.push.apple.com";
const SANDBOX = "https://api.sandbox.push.apple.com";
export const DEFAULT_BUNDLE_ID = "app.creativecompanion.ios";

interface ApnsKeys {
  key: string;
  keyId: string;
  teamId: string;
  bundleId: string;
  host: string;
}

/** The keys this server signs Apple notifications with, or null when they aren't set. */
export function apnsKeys(): ApnsKeys | null {
  // Vercel keeps a pasted file's line breaks, but some people paste "\n" by hand.
  const key = process.env.CC_APNS_KEY?.trim().replace(/\\n/g, "\n");
  const keyId = process.env.CC_APNS_KEY_ID?.trim();
  const teamId = process.env.CC_APNS_TEAM_ID?.trim();
  if (!key || !keyId || !teamId) return null;
  return {
    key,
    keyId,
    teamId,
    bundleId: process.env.CC_APNS_BUNDLE_ID?.trim() || DEFAULT_BUNDLE_ID,
    host: process.env.CC_APNS_SANDBOX?.trim() === "on" ? SANDBOX : PRODUCTION,
  };
}

/** True for a device that belongs to the iPhone app rather than a browser. */
export function isAppleDevice(endpoint: string): boolean {
  return endpoint.startsWith(`${PRODUCTION}${DEVICE_PATH}`);
}

/** The device token at the end of an Apple device's address, or null if it doesn't look like one. */
export function appleToken(endpoint: string): string | null {
  const token = endpoint.slice(`${PRODUCTION}${DEVICE_PATH}`.length);
  return isAppleDevice(endpoint) && /^[0-9a-f]{32,200}$/i.test(token) ? token : null;
}

const base64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** Apple's sign-in token for the push service. Apple wants a new one at most every hour and at least every 20 minutes or so; we reuse one for 30. */
let cached: { token: string; madeAt: number; keyId: string } | null = null;
export function providerToken(keys: ApnsKeys, now = Date.now()): string {
  if (cached && cached.keyId === keys.keyId && now - cached.madeAt < 30 * 60_000) return cached.token;
  const header = base64url(JSON.stringify({ alg: "ES256", kid: keys.keyId }));
  const claims = base64url(JSON.stringify({ iss: keys.teamId, iat: Math.floor(now / 1000) }));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key: createPrivateKey(keys.key), dsaEncoding: "ieee-p1363" });
  cached = { token: `${header}.${claims}.${base64url(signature)}`, madeAt: now, keyId: keys.keyId };
  return cached.token;
}

export interface AppleMessage {
  title: string;
  body: string;
  /** Where tapping it goes, relative to the site (components/NativeAppBridge opens it). */
  path: string;
  /** A newer notification with the same id replaces the old one. */
  tag: string;
}

/** Sends one notification to one iPhone. "gone" when Apple says the app was removed or the token is stale. */
export async function sendToApple(endpoint: string, message: AppleMessage, keys: ApnsKeys): Promise<"sent" | "gone" | "failed"> {
  const token = appleToken(endpoint);
  if (!token) return "gone";
  const payload = JSON.stringify({ aps: { alert: { title: message.title, body: message.body }, sound: "default" }, url: message.path });
  return new Promise((resolve) => {
    const session = connect(keys.host);
    const finish = (result: "sent" | "gone" | "failed", why?: string) => {
      if (why) console.error(`[notify] apple push failed: ${why}`);
      session.close();
      resolve(result);
    };
    session.on("error", (error) => finish("failed", error.name));
    session.setTimeout(5000, () => finish("failed", "timeout"));
    const request = session.request({
      [constants.HTTP2_HEADER_METHOD]: "POST",
      [constants.HTTP2_HEADER_PATH]: `${DEVICE_PATH}${token}`,
      authorization: `bearer ${providerToken(keys)}`,
      "apns-topic": keys.bundleId,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-collapse-id": message.tag.slice(0, 64),
      // A ready post still matters hours later, but not the next day.
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 6 * 3600),
      "content-type": "application/json",
    });
    let status = 0;
    let reply = "";
    request.on("response", (headers) => (status = Number(headers[constants.HTTP2_HEADER_STATUS])));
    request.on("data", (chunk) => (reply += chunk));
    request.on("error", (error) => finish("failed", error.name));
    request.on("end", () => {
      if (status === 200) return finish("sent");
      // 410: the app is gone from that phone. BadDeviceToken: a sandbox token sent to production, or the other way round.
      if (status === 410 || /BadDeviceToken|Unregistered/.test(reply)) return finish("gone");
      finish("failed", `${status} ${reply.slice(0, 120)}`);
    });
    request.end(payload);
  });
}
