import { randomUUID } from "node:crypto";
import { badRequest } from "./errors";
import { getStorage } from "./storage";

/**
 * Your own groups for shoots ("Weddings", "Clients 2026", "Portfolio"),
 * so All your shoots isn't one long list. A shoot is in at most one
 * group; a shoot in none sits under "Not in a group".
 *
 * Kept as one small document per account (shoot-groups.json), next to
 * prefs.json, so it needs no new table: hosted, it is a row of the
 * documents table like every other document.
 */

export interface ShootGroup {
  id: string;
  name: string;
}

export interface ShootGroups {
  /** In the order they were made. */
  groups: ShootGroup[];
  /** Which group each shoot is in, by shoot id. Shoots not listed are in no group. */
  of: Record<string, string>;
}

const KEY = "shoot-groups.json";
export const MAX_GROUPS = 50;
export const MAX_GROUP_NAME = 60;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function getShootGroups(): Promise<ShootGroups> {
  const saved = await getStorage().readJson<unknown>(KEY);
  return clean(saved);
}

/** Keeps only well-formed groups and placements that point at a group that exists. */
function clean(raw: unknown): ShootGroups {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const groups: ShootGroup[] = [];
  const seen = new Set<string>();
  for (const g of Array.isArray(value.groups) ? value.groups : []) {
    const id = (g as ShootGroup)?.id;
    const name = typeof (g as ShootGroup)?.name === "string" ? (g as ShootGroup).name.trim().slice(0, MAX_GROUP_NAME) : "";
    if (typeof id !== "string" || !ID.test(id) || !name || seen.has(id) || groups.length >= MAX_GROUPS) continue;
    seen.add(id);
    groups.push({ id, name });
  }
  const of: Record<string, string> = {};
  const placements = value.of && typeof value.of === "object" && !Array.isArray(value.of) ? (value.of as Record<string, unknown>) : {};
  for (const [shoot, group] of Object.entries(placements)) {
    if (ID.test(shoot) && typeof group === "string" && seen.has(group)) of[shoot] = group;
  }
  return { groups, of };
}

/** Reads, changes and saves them. Groups change by hand, one tap at a time, so there is no queue. */
async function change(edit: (current: ShootGroups) => void): Promise<ShootGroups> {
  const current = await getShootGroups();
  edit(current);
  const next = clean(current);
  await getStorage().writeJson(KEY, next);
  return next;
}

function cleanName(name: unknown): string {
  const text = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (!text) throw badRequest("Give the group a name.");
  if (text.length > MAX_GROUP_NAME) throw badRequest(`Keep the name under ${MAX_GROUP_NAME} characters.`);
  return text;
}

function findGroup(groups: ShootGroups, id: unknown): ShootGroup {
  const group = groups.groups.find((g) => g.id === id);
  if (!group) throw badRequest("That group isn't there anymore. Reload the page.");
  return group;
}

/**
 * One change, as the page sends it:
 * - `{ action: "add", name, shoots? }` makes a group (and moves those shoots into it)
 * - `{ action: "rename", id, name }`
 * - `{ action: "remove", id }` removes the group; its shoots stay, in no group
 * - `{ action: "move", shoot, to }` puts a shoot in a group (`to: null` for none)
 */
export async function changeShootGroups(body: Record<string, unknown>): Promise<ShootGroups> {
  switch (body.action) {
    case "add": {
      const name = cleanName(body.name);
      const shoots = Array.isArray(body.shoots) ? body.shoots.filter((s): s is string => typeof s === "string" && ID.test(s)) : [];
      return change((g) => {
        if (g.groups.length >= MAX_GROUPS) throw badRequest(`That's the most groups: ${MAX_GROUPS}.`);
        if (g.groups.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw badRequest(`You already have a group called “${name}”.`);
        const id = randomUUID();
        g.groups.push({ id, name });
        for (const s of shoots) g.of[s] = id;
      });
    }
    case "rename": {
      const name = cleanName(body.name);
      return change((g) => {
        const group = findGroup(g, body.id);
        if (g.groups.some((x) => x.id !== group.id && x.name.toLowerCase() === name.toLowerCase())) {
          throw badRequest(`You already have a group called “${name}”.`);
        }
        group.name = name;
      });
    }
    case "remove":
      return change((g) => {
        const group = findGroup(g, body.id);
        g.groups = g.groups.filter((x) => x.id !== group.id);
        for (const [shoot, id] of Object.entries(g.of)) if (id === group.id) delete g.of[shoot];
      });
    case "move": {
      const shoot = body.shoot;
      if (typeof shoot !== "string" || !ID.test(shoot)) throw badRequest("Which shoot?");
      return change((g) => {
        if (body.to === null || body.to === undefined || body.to === "") delete g.of[shoot];
        else g.of[shoot] = findGroup(g, body.to).id;
      });
    }
    default:
      throw badRequest("Unknown change.");
  }
}

/** A deleted shoot leaves its group (called when a shoot is deleted). */
export async function forgetShootGroup(shoot: string): Promise<void> {
  const current = await getShootGroups();
  if (!(shoot in current.of)) return;
  await change((g) => {
    delete g.of[shoot];
  });
}
