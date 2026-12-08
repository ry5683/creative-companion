
/**
 * Keeps your settings (see lib/prefs.ts) the same in every browser you sign
 * in on. The settings code calls prefsTouched() whenever it saves one; this
 * sends them to your account a moment later. On each visit, syncPrefs()
 * takes the account's copy when it's newer than this browser's, and sends
 * this browser's when it's newer.
 *
 * No imports from the settings code, so any of it can call prefsTouched().
 */

export const PREF_KEYS = ["cc-companion", "cc-free-spirit", "cc-theme", "cc-look", "cc-profile", "cc-site", "cc-words", "cc-themes", "cc-access", "cc-setup"] as const;
/** Personal (not just how the app looks): never carried from one account into another. */
const PERSONAL = ["cc-profile", "cc-site", "cc-words"];
const AT = "cc-prefs-at";
const OWNER = "cc-prefs-owner";
const DELAY = 1200;

interface Prefs {
  at: string;
  values: Record<string, string | null>;
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** Set once this visit has spoken to the account; until then nothing is sent. */
let owner: string | null = null;

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is off or full: the account still has them.
  }
}

function local(): Record<string, string | null> {
  const values: Record<string, string | null> = {};
  for (const key of PREF_KEYS) values[key] = get(key);
  return values;
}

/** Call after saving any of PREF_KEYS. */
export function prefsTouched(): void {
  if (typeof window === "undefined") return;
  set(AT, new Date().toISOString());
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void push(), DELAY);
}

async function push(keepalive = false): Promise<void> {
  timer = null;
  if (!owner) return;
  const at = get(AT) ?? new Date().toISOString();
  try {
    const res = await fetch("/api/prefs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ at, values: local() }),
      keepalive,
    });
    if (!res.ok) return;
    const reply = (await res.json()) as { saved: boolean; prefs: Prefs; owner: string };
    if (!reply.saved) take(reply.prefs);
  } catch {
    // Offline: sent on the next visit, since this browser's copy is newer.
  }
}

/** Puts the account's settings in this browser and tells the page. */
function take(prefs: Prefs): void {
  for (const key of PREF_KEYS) if (key in prefs.values) set(key, prefs.values[key] ?? null);
  set(AT, prefs.at);
  for (const key of PREF_KEYS) window.dispatchEvent(new StorageEvent("storage", { key }));
  const mode = get("cc-companion");
  window.dispatchEvent(new CustomEvent("cc-companion-mode", { detail: mode === "calm" || mode === "quiet" ? mode : "lively" }));
  for (const name of ["cc-free-spirit", "cc-look", "cc-profile", "cc-site", "cc-words", "cc-prefs"]) window.dispatchEvent(new CustomEvent(name));
}

/** Fired after the account's settings were taken, so the page can repaint. */
export function onPrefsTaken(listener: () => void): () => void {
  window.addEventListener("cc-prefs", listener);
  return () => window.removeEventListener("cc-prefs", listener);
}

/**
 * Brings this browser and the account into step. False when signed out
 * (try again after signing in).
 */
export async function syncPrefs(): Promise<boolean> {
  let reply: { prefs: Prefs | null; owner: string };
  try {
    const res = await fetch("/api/prefs", { cache: "no-store" });
    if (!res.ok) return false;
    reply = (await res.json()) as typeof reply;
  } catch {
    return false;
  }
  const before = get(OWNER);
  owner = reply.owner;
  set(OWNER, reply.owner);
  const server = reply.prefs;
  if (before && before !== reply.owner) {
    // Someone else used this browser before: what's here is theirs.
    if (server) return take(server), true;
    for (const key of PERSONAL) set(key, null);
    for (const key of PERSONAL) window.dispatchEvent(new CustomEvent(key));
    set(AT, new Date().toISOString());
    await push();
    return true;
  }
  const mine = get(AT);
  if (!server) {
    if (PREF_KEYS.some((k) => get(k) !== null)) {
      if (!mine) set(AT, new Date().toISOString());
      await push();
    }
    return true;
  }
  if (!mine || Date.parse(server.at) > Date.parse(mine)) take(server);
  else if (Date.parse(mine) > Date.parse(server.at)) await push();
  return true;
}

/** Sends a change that's still waiting when the page closes. */
export function flushPrefs(): void {
  if (timer) {
    clearTimeout(timer);
    void push(true);
  }
}
