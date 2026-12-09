import type { OutputKind, Project } from "./types";

/**
 * Bulk edits: one change across many posts ("swap #weddingphotography for
 * #elopement everywhere", "shorten every caption this week"). He works out
 * every change first and shows them as a before/after list; nothing changes
 * until you keep them (components/BulkReview.tsx). Pure, so the browser and
 * the server share it. The server side is lib/bulkEditServer.ts.
 */

/** A part of a post a bulk edit can change. */
export type BulkField = "postCaption" | "slides" | "caption" | "hook" | "title" | "body";

/** One change, shown as before and after. */
export interface BulkChange {
  projectId: string;
  shootName: string;
  kind: OutputKind;
  field: BulkField;
  /** For a slide: which one, from 0. */
  index?: number;
  before: string;
  after: string;
}

/** The most posts one bulk edit may change before he stops and asks you to narrow it down. */
export const MAX_BULK_CHANGES = 20;

/** Where each part lives in its post. Captions are what people mean by "every caption". */
const FIELDS: Record<OutputKind, { field: BulkField; caption: boolean }[]> = {
  carousel: [
    { field: "postCaption", caption: true },
    { field: "slides", caption: false },
  ],
  reel: [
    { field: "caption", caption: true },
    { field: "hook", caption: false },
  ],
  blog: [
    { field: "title", caption: false },
    { field: "body", caption: false },
  ],
};

/** Every piece of text in a shoot's written posts, with where it lives. */
export function textsOf(project: Project, options: { captionsOnly?: boolean } = {}): Omit<BulkChange, "after">[] {
  const out: Omit<BulkChange, "after">[] = [];
  for (const kind of ["carousel", "reel", "blog"] as const) {
    const draft = project[kind];
    if (!draft) continue;
    for (const { field, caption } of FIELDS[kind]) {
      if (options.captionsOnly && !caption) continue;
      const base = { projectId: project.id, shootName: project.name, kind, field };
      if (field === "slides" && kind === "carousel") {
        project.carousel!.slides.forEach((slide, index) => out.push({ ...base, index, before: slide.caption }));
      } else {
        const value = (draft as unknown as Record<string, unknown>)[field];
        if (typeof value === "string") out.push({ ...base, before: value });
      }
    }
  }
  return out.filter((t) => t.before.trim());
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Swaps words or a hashtag everywhere they appear, matching whole words and
 * ignoring case ("#WeddingPhotography" too). Pure text: no AI.
 */
export function swapEverywhere(projects: readonly Project[], find: string, replace: string): BulkChange[] {
  const wanted = find.trim();
  if (!wanted) return [];
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_#])${escape(wanted)}(?![\\p{L}\\p{N}_])`, "giu");
  return projects.flatMap((project) =>
    textsOf(project).flatMap((t) => {
      const after = t.before.replace(pattern, replace.trim()).replace(/[ \t]{2,}/g, " ");
      return after !== t.before ? [{ ...t, after }] : [];
    }),
  );
}

/**
 * A post's patch for the app's own PATCH /api/projects/<id>: the kept
 * changes for that kind, applied over its current text. Changes whose
 * "before" no longer matches (you edited it meanwhile) are left out, so your
 * own edit always wins. Keeps an approved post approved: keeping the change
 * in the list was your yes.
 */
export function patchFor(project: Project, kind: OutputKind, changes: readonly BulkChange[]): Record<string, unknown> | null {
  const draft = project[kind];
  if (!draft) return null;
  const mine = changes.filter((c) => c.projectId === project.id && c.kind === kind);
  const patch: Record<string, unknown> = {};
  for (const change of mine) {
    if (change.field === "slides" && kind === "carousel") {
      const slides = (patch.slides as { photoId: string | null; caption: string }[] | undefined) ?? project.carousel!.slides.map((s) => ({ photoId: s.photoId, caption: s.caption }));
      const slide = slides[change.index ?? -1];
      if (!slide || slide.caption !== change.before) continue;
      slide.caption = change.after;
      patch.slides = slides;
    } else {
      const current = (draft as unknown as Record<string, unknown>)[change.field];
      if (current !== change.before) continue;
      patch[change.field] = change.after;
    }
  }
  if (Object.keys(patch).length === 0) return null;
  if (draft.approved) patch.approved = true;
  return patch;
}

/** The same changes the other way round, for Undo. */
export function reversed(changes: readonly BulkChange[]): BulkChange[] {
  return changes.map((c) => ({ ...c, before: c.after, after: c.before }));
}

/** "Captions" for the list's labels. */
export const FIELD_NAME: Record<BulkField, string> = {
  postCaption: "caption",
  slides: "slide",
  caption: "caption",
  hook: "hook",
  title: "title",
  body: "blog post",
};
