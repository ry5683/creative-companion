import { getProvider, type AIProvider } from "./ai/provider";
import { MAX_BULK_CHANGES, patchFor, swapEverywhere, textsOf, type BulkChange } from "./bulkEdit";
import { badRequest } from "./errors";
import { applyPatch } from "./service";
import { getStorage } from "./storage";
import { getProject } from "./store";
import { OUTPUT_KINDS, type Project } from "./types";

/**
 * Bulk edits, server side (lib/bulkEdit.ts has the shared rules). Preview
 * works out every change without saving anything; apply saves the ones you
 * kept. A swap is plain text and costs nothing. A rewrite ("shorten every
 * caption") is one AI call for all the captions together, not one per post.
 */

export interface BulkRequest {
  /** Words or a hashtag to swap… */
  find?: string;
  replace?: string;
  /** …or how to rewrite every caption ("shorter", "warmer"). */
  rewrite?: string;
  /** The shoots it covers, by id; empty means every shoot. */
  shoots?: string[];
}

export type BulkPreview = { changes: BulkChange[] } | { tooMany: number };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function readBulkRequest(raw: unknown): BulkRequest {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const request: BulkRequest = {
    find: str(r.find, 100),
    replace: typeof r.replace === "string" ? r.replace.slice(0, 100) : "",
    rewrite: str(r.rewrite, 200),
    shoots: Array.isArray(r.shoots) ? r.shoots.filter((s): s is string => typeof s === "string").slice(0, 60) : [],
  };
  if (!request.find && !request.rewrite) throw badRequest("Say what to swap, or how to change the captions.");
  return request;
}

async function shootsFor(ids: readonly string[]): Promise<Project[]> {
  const all = (await getStorage().listJson<Project>("projects")).filter((p) => !p.sample);
  return ids.length ? all.filter((p) => ids.includes(p.id)) : all;
}

export async function previewBulk(request: BulkRequest, provider?: AIProvider): Promise<BulkPreview> {
  const projects = await shootsFor(request.shoots ?? []);
  if (request.find) {
    const changes = swapEverywhere(projects, request.find, request.replace ?? "");
    return changes.length > MAX_BULK_CHANGES ? { tooMany: changes.length } : { changes };
  }
  const captions = projects.flatMap((p) => textsOf(p, { captionsOnly: true }));
  if (captions.length > MAX_BULK_CHANGES) return { tooMany: captions.length };
  if (captions.length === 0) return { changes: [] };
  const reply = await (provider ?? (await getProvider())).complete({
    kind: "bulk",
    system:
      "You edit social media captions for a photographer, in their own voice. Change each caption only as asked. Keep every fact, name, place, hashtag, @mention, emoji and line break that the change doesn't touch. Never add facts. Reply with JSON only: an object from each caption's number to its new text.",
    user: `CHANGE: ${request.rewrite}\n\nCAPTIONS:\n${JSON.stringify(Object.fromEntries(captions.map((c, i) => [String(i + 1), c.before])))}`,
    images: [],
    effort: "low",
  });
  let rewritten: Record<string, unknown> = {};
  try {
    rewritten = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)) as Record<string, unknown>;
  } catch {
    throw badRequest("I couldn't rewrite those captions just now. Try again.");
  }
  const changes = captions.flatMap((c, i) => {
    const after = typeof rewritten[String(i + 1)] === "string" ? (rewritten[String(i + 1)] as string).trim().slice(0, 4000) : "";
    return after && after !== c.before ? [{ ...c, after }] : [];
  });
  return { changes };
}

/** Reads changes sent back by the browser, keeping only well-formed ones. */
export function readChanges(raw: unknown): BulkChange[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_BULK_CHANGES * 4).flatMap((item) => {
    const c = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const kind = OUTPUT_KINDS.find((k) => k === c.kind);
    const field = ["postCaption", "slides", "caption", "hook", "title", "body"].find((f) => f === c.field) as BulkChange["field"] | undefined;
    if (!kind || !field || typeof c.projectId !== "string" || typeof c.before !== "string" || typeof c.after !== "string") return [];
    return [{ projectId: c.projectId, shootName: str(c.shootName, 200), kind, field, ...(typeof c.index === "number" ? { index: c.index } : {}), before: c.before, after: c.after.slice(0, 20000) }];
  });
}

/**
 * Saves the changes you kept, through the app's own patch so every check
 * applies. A change whose text you edited meanwhile is skipped. Returns the
 * ones that were saved, for Undo.
 */
export async function applyBulk(changes: readonly BulkChange[]): Promise<BulkChange[]> {
  const saved: BulkChange[] = [];
  for (const projectId of new Set(changes.map((c) => c.projectId))) {
    let project = await getProject(projectId);
    for (const kind of OUTPUT_KINDS) {
      const mine = changes.filter((c) => c.projectId === projectId && c.kind === kind);
      const patch = patchFor(project, kind, mine);
      if (!patch) continue;
      // The ones whose "before" still matched made it into the patch.
      const kept = mine.filter((c) => (c.field === "slides" ? project.carousel?.slides[c.index ?? -1]?.caption === c.before : (project[kind] as unknown as Record<string, unknown>)[c.field] === c.before));
      project = await applyPatch(projectId, { [kind]: patch });
      saved.push(...kept);
    }
  }
  return saved;
}
