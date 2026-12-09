"use client";

import { api, jsonRequest } from "./client";
import { NATIVE_PUSH_KEY, isNativeApp, nativePushAllowed, registerNativePush } from "./nativeApp";

/**
 * Notifications on this device, in the browser: turning them on (the
 * service worker in public/sw.js shows them) and off. The server sends
 * them when a planned post is ready (lib/social/notify.ts).
 *
 * iPhone and iPad only allow them for the app added to the Home Screen
 * (Safari, Share, Add to Home Screen), so on those, outside the installed
 * app, the page says how instead of offering the switch.
 */

export type PushState =
  /** This device gets notifications. */
  | "on"
  /** They can be turned on. */
  | "off"
  /** The person said no in the browser's own prompt; only the browser's settings can undo it. */
  | "blocked"
  /** iPhone or iPad, outside the Home Screen app. */
  | "needs-install"
  /** This browser can't, or the app's notification keys aren't set up yet. */
  | "unavailable";

function isAppleMobile(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** True when this page runs as the installed app (Home Screen, Dock or Install, or the iPhone app), not in a browser tab. */
export function isInstalled(): boolean {
  return isNativeApp() || window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function supported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

let keyPromise: Promise<{ publicKey: string | null; apple: boolean }> | null = null;
function serverKeys(): Promise<{ publicKey: string | null; apple: boolean }> {
  keyPromise ??= api<{ publicKey: string | null; apple?: boolean }>("/api/push")
    .then((r) => ({ publicKey: r.publicKey, apple: r.apple === true }))
    .catch(() => {
      keyPromise = null;
      return { publicKey: null, apple: false };
    });
  return keyPromise;
}

/** The server's Web Push key, or null until notifications work end to end. */
async function serverKey(): Promise<string | null> {
  return (await serverKeys()).publicKey;
}

/** The server's key, as the bytes the browser wants. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unavailable";
  // Asked first: until notifications work on the server, nothing about them shows, not even "add it to your Home Screen".
  // The iPhone app needs Apple's push keys on the server instead (CC_APNS_*, docs/ios-app.md).
  if (isNativeApp()) return (await serverKeys()).apple ? nativeState() : "unavailable";
  if (!(await serverKey())) return "unavailable";
  if (!supported()) return isAppleMobile() && !isInstalled() ? "needs-install" : "unavailable";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && (await currentSubscription()) ? "on" : "off";
}

/** Asks the browser, then tells the server about this device. Must run from a tap or click. */
export async function turnPushOn(): Promise<PushState> {
  if (isNativeApp()) return turnNativeOn();
  if (!supported()) return pushState();
  // Asked first, before anything is awaited: Safari only shows its prompt straight from the tap.
  const asking = Notification.requestPermission();
  const key = await serverKey();
  const permission = await asking;
  if (!key) return pushState();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  await api("/api/push", jsonRequest("POST", subscription.toJSON()));
  return "on";
}

export async function turnPushOff(): Promise<PushState> {
  if (isNativeApp()) return turnNativeOff();
  const subscription = await currentSubscription();
  if (subscription) {
    await api("/api/push", jsonRequest("DELETE", { endpoint: subscription.endpoint })).catch(() => undefined);
    await subscription.unsubscribe().catch(() => false);
  }
  return pushState();
}

/* ---------- The iPhone app: Apple's push service instead of Web Push (lib/nativeApp.ts) ---------- */

async function nativeState(): Promise<PushState> {
  const allowed = await nativePushAllowed().catch(() => "prompt" as const);
  if (allowed === "denied") return "blocked";
  return allowed === "granted" && localStorage.getItem(NATIVE_PUSH_KEY) ? "on" : "off";
}

async function turnNativeOn(): Promise<PushState> {
  const endpoint = await registerNativePush();
  if (!endpoint) return nativeState();
  // Same list as browsers; the "keys" just mark it as an Apple device (lib/social/apns.ts).
  await api("/api/push", jsonRequest("POST", { endpoint, keys: { p256dh: "apns", auth: "apns" } }));
  localStorage.setItem(NATIVE_PUSH_KEY, endpoint);
  return "on";
}

async function turnNativeOff(): Promise<PushState> {
  const endpoint = localStorage.getItem(NATIVE_PUSH_KEY);
  if (endpoint) await api("/api/push", jsonRequest("DELETE", { endpoint })).catch(() => undefined);
  localStorage.removeItem(NATIVE_PUSH_KEY);
  return nativeState();
}
