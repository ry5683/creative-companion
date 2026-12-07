"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api } from "../client";
import { PLANS } from "../plans";
import { usePlan } from "../planClient";
import { PLATFORM_NAMES, type AccountView } from "./accounts";
import { DIRECT_POSTING } from "./directPosting";

/**
 * Your connected social accounts, shared by every part of the page that
 * shows them: the status dot on your profile photo in the top bar, the
 * list in the account menu, and Settings, Connected accounts. Fetched once
 * a visit; Settings passes the new list along after a connect or
 * disconnect so the dot changes straight away.
 */

/**
 * How your connections stand, for the dot on your photo:
 * - "ok": at least one account is connected and working (green)
 * - "attention": an account needs connecting again (red)
 * - "none": you can connect accounts but haven't yet (red)
 * - null: nothing to show (still loading, or your plan doesn't connect accounts)
 */
export type ConnectionState = "ok" | "attention" | "none" | null;

let accounts: AccountView[] | null = null;
let asked = false;
const listeners = new Set<() => void>();

/** Settings calls this with the list the server sent back after a change. */
export function connectionsChanged(next: AccountView[]): void {
  accounts = next;
  listeners.forEach((fn) => fn());
}

function load(): void {
  if (asked) return;
  asked = true;
  api<{ accounts: AccountView[] }>("/api/social")
    .then((r) => connectionsChanged(r.accounts))
    .catch(() => {
      // Signed out or offline: the dot stays hidden. Asked again on the next visit.
      asked = false;
    });
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** The account list (null while loading) and the state for the dot. */
export function useConnections(): { accounts: AccountView[] | null; state: ConnectionState; summary: string } {
  const list = useSyncExternalStore(
    subscribe,
    () => accounts,
    () => null,
  );
  const plan = usePlan();
  // While direct posting is off (directPosting.ts) there is nothing to connect, so no dot.
  useEffect(() => {
    if (DIRECT_POSTING) load();
  }, []);
  const canConnect = !plan || PLANS[plan.plan].features.has("autoPublish");
  const state = DIRECT_POSTING ? connectionState(list, canConnect) : null;
  return { accounts: list, state, summary: connectionSummary(list, state) };
}

/** See ConnectionState. */
export function connectionState(list: AccountView[] | null, canConnect: boolean): ConnectionState {
  if (!list) return null;
  if (list.some((a) => a.connected && a.status === "reconnect")) return "attention";
  if (list.some((a) => a.connected)) return "ok";
  return canConnect && list.some((a) => a.available) ? "none" : null;
}

/** The state in words, for screen readers and the menu. */
export function connectionSummary(list: AccountView[] | null, state: ConnectionState): string {
  if (!list || !state) return "";
  if (state === "none") return "No accounts connected yet";
  const broken = list.filter((a) => a.connected && a.status === "reconnect").map((a) => PLATFORM_NAMES[a.platform]);
  if (broken.length) return `${broken.join(" and ")} ${broken.length > 1 ? "need" : "needs"} connecting again`;
  const n = list.filter((a) => a.connected).length;
  return `${n} ${n === 1 ? "account" : "accounts"} connected`;
}
