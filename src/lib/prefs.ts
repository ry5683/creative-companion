import { createHash } from "node:crypto";
import { badRequest } from "./errors";
import { getStorage } from "./storage";

/**
 * Your settings, kept in your account so every browser and phone you sign
 * in on has them: the companion's mode, Free spirit, the theme, your look
 * (colors, his name and personality, the editor to match), your name and
 * photo, your website, the words you taught the spell checker, your
 * companion themes, your accessibility settings, and whether you've been
 * through the setup.
 *
 * The browser still keeps a copy in localStorage under the same names, so
 * the page paints in your colors before anything loads (see lib/theme.ts).
 * Each value is stored as the browser wrote it; the code that reads it
 * cleans it the same way whichever copy it came from.
 */

export const PREF_KEYS = ["cc-companion", "cc-free-spirit", "cc-theme", "cc-look", "cc-profile", "cc-site", "cc-words", "cc-themes", "cc-access", "cc-setup"] as const;
export type PrefKey = (typeof PREF_KEYS)[number];

export interface Prefs {
  /** When they last changed (ISO), in the browser that changed them. */
  at: string;
  /** null: not set (the default applies). */
  values: Partial<Record<PrefKey, string | null>>;
}

const KEY = "prefs.json";
/** Your profile photo is the biggest: a small square JPEG as a data URL. */
const MAX_VALUE = 400 * 1024;

export async function getPrefs(): Promise<Prefs | null> {
  const saved = await getStorage().readJson<Prefs>(KEY);
  if (!saved || typeof saved.at !== "string" || !saved.values || typeof saved.values !== "object") return null;
  return { at: saved.at, values: cleanValues(saved.values) };
}

function cleanValues(raw: object): Prefs["values"] {
  const values: Prefs["values"] = {};
  for (const key of PREF_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === null) values[key] = null;
    else if (typeof v === "string" && v.length <= MAX_VALUE) values[key] = v;
  }
  return values;
}

/**
 * Saves them unless the account already holds newer ones (another browser
 * saved since this one last looked), in which case those are returned and
 * nothing changes.
 */
export async function savePrefs(body: Record<string, unknown>): Promise<{ saved: boolean; prefs: Prefs }> {
  const at = typeof body.at === "string" && !Number.isNaN(Date.parse(body.at)) ? new Date(body.at).toISOString() : null;
  if (!at) throw badRequest("Say when these settings changed.");
  if (!body.values || typeof body.values !== "object" || Array.isArray(body.values)) throw badRequest("No settings were sent.");
  const unknown = Object.keys(body.values).filter((k) => !PREF_KEYS.includes(k as PrefKey));
  if (unknown.length > 0) throw badRequest("Unknown setting.");
  for (const v of Object.values(body.values)) {
    if (v !== null && typeof v !== "string") throw badRequest("Settings must be text.");
    if (typeof v === "string" && v.length > MAX_VALUE) throw badRequest("That setting is too large to keep.");
  }
  const current = await getPrefs();
  if (current && Date.parse(current.at) > Date.parse(at)) return { saved: false, prefs: current };
  const prefs: Prefs = { at, values: cleanValues(body.values) };
  await getStorage().writeJson(KEY, prefs);
  return { saved: true, prefs };
}

/**
 * Which account these are, as a short code that says nothing about it: a
 * browser that someone else used before keeps their settings locally, and
 * this stops it sending them into a different account.
 */
export function prefsOwner(): string {
  const id = (getStorage() as { userId?: unknown }).userId;
  if (typeof id !== "string") return "local";
  return createHash("sha256").update(`cc-prefs:${id}`).digest("base64url").slice(0, 16);
}
