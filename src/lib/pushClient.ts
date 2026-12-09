"use client";

import { api, jsonRequest } from "./client";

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

/** True when this page runs as the installed app (Home Screen, Dock or Install), not in a browser tab. */
export function isInstalled(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function supported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

let keyPromise: Promise<string | null> | null = null;
function serverKey(): Promise<string | null> {
  keyPromise ??= api<{ publicKey: string | null }>("/api/push")
    .then((r) => r.publicKey)
    .catch(() => {
      keyPromise = null;
      return null;
    });
  return keyPromise;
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
  if (!(await serverKey())) return "unavailable";
  if (!supported()) return isAppleMobile() && !isInstalled() ? "needs-install" : "unavailable";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && (await currentSubscription()) ? "on" : "off";
}

/** Asks the browser, then tells the server about this device. Must run from a tap or click. */
export async function turnPushOn(): Promise<PushState> {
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
  const subscription = await currentSubscription();
  if (subscription) {
    await api("/api/push", jsonRequest("DELETE", { endpoint: subscription.endpoint })).catch(() => undefined);
    await subscription.unsubscribe().catch(() => false);
  }
  return pushState();
}
