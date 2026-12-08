import { randomUUID } from "node:crypto";
import { cleanHandle, cleanWebsite, type Credit } from "./credits";
import { badRequest } from "./errors";
import { getStorage } from "./storage";

/**
 * Every vendor credited on a shoot, remembered for the next one: type
 * "Wild" on a new shoot and Wild Stem comes back with its role, Instagram
 * username and website. Saved whenever a shoot's credits are saved
 * (rememberVendors, called from applyPatch in lib/service.ts).
 *
 * One small document per account (vendors.json), like shoot-groups.json,
 * so it needs no new table.
 */

export interface Vendor {
  id: string;
  name: string;
  role: string;
  handle: string;
  website: string;
  /** How many shoots credited them, so the most used come first. */
  uses: number;
  /** When they were last credited (ISO). */
  lastUsed: string;
}

const KEY = "vendors.json";
export const MAX_VENDORS = 500;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function clean(raw: unknown): Vendor[] {
  const list = Array.isArray((raw as { vendors?: unknown } | null)?.vendors) ? (raw as { vendors: unknown[] }).vendors : [];
  const out: Vendor[] = [];
  for (const item of list) {
    const v = (item ?? {}) as Record<string, unknown>;
    const name = typeof v.name === "string" ? v.name.trim().slice(0, 100) : "";
    if (!name || typeof v.id !== "string" || out.some((o) => sameName(o.name, name))) continue;
    out.push({
      id: v.id,
      name,
      role: typeof v.role === "string" ? v.role.slice(0, 40) : "",
      handle: cleanHandle(v.handle),
      website: cleanWebsite(v.website),
      uses: typeof v.uses === "number" && v.uses > 0 ? Math.floor(v.uses) : 1,
      lastUsed: typeof v.lastUsed === "string" ? v.lastUsed : new Date(0).toISOString(),
    });
  }
  return out;
}

/** Most used first, then most recent. */
const order = (a: Vendor, b: Vendor) => b.uses - a.uses || b.lastUsed.localeCompare(a.lastUsed);

export async function getVendors(): Promise<Vendor[]> {
  return clean(await getStorage().readJson<unknown>(KEY)).sort(order);
}

async function save(vendors: Vendor[]): Promise<void> {
  await getStorage().writeJson(KEY, { vendors: vendors.sort(order).slice(0, MAX_VENDORS) });
}

/**
 * Adds a shoot's newly credited vendors to the list and updates what's
 * known about the ones already there (a username added later, say).
 * `before` is the shoot's credits before this save, so a vendor is counted
 * once per shoot, not once per keystroke.
 */
export async function rememberVendors(credits: readonly Credit[], before: readonly Credit[] = []): Promise<void> {
  const named = credits.filter((c) => c.name.trim());
  if (named.length === 0) return;
  const vendors = await getVendors();
  const now = new Date().toISOString();
  let changed = false;
  for (const credit of named) {
    const known = vendors.find((v) => sameName(v.name, credit.name));
    const isNew = !before.some((b) => sameName(b.name, credit.name));
    if (!known) {
      vendors.push({ id: randomUUID(), name: credit.name, role: credit.role, handle: credit.handle, website: credit.website, uses: 1, lastUsed: now });
      changed = true;
      continue;
    }
    // What's typed now wins, but an empty field never wipes what was known.
    const next = {
      role: credit.role || known.role,
      handle: credit.handle || known.handle,
      website: credit.website || known.website,
    };
    if (next.role !== known.role || next.handle !== known.handle || next.website !== known.website || isNew) {
      Object.assign(known, next);
      if (isNew) {
        known.uses += 1;
        known.lastUsed = now;
      }
      changed = true;
    }
  }
  if (changed) await save(vendors);
}

/** Forgets one vendor (from the shoot page's suggestions). Shoots that credit them keep their credits. */
export async function forgetVendor(id: unknown): Promise<Vendor[]> {
  if (typeof id !== "string" || !id) throw badRequest("Which vendor?");
  const vendors = await getVendors();
  const next = vendors.filter((v) => v.id !== id);
  if (next.length !== vendors.length) await save(next);
  return next;
}
