import type { OutputKind } from "./types";

/**
 * Where each piece goes ("Where it goes" on Home). Ticked per shoot and kept
 * on the shoot (Project.places); a shoot that was never changed uses the
 * usual places. Posting it yourself (lib/postYourself.ts) walks through
 * exactly these. Pure, for the browser and the server.
 */

export const PLACE_IDS = ["instagram", "facebook", "tiktok", "pinterest", "google", "website"] as const;
export type PlaceId = (typeof PLACE_IDS)[number];

export interface PlaceOption {
  id: PlaceId;
  name: string;
  /** What goes there, in a few words. */
  what: string;
}

export const PLACES: Record<OutputKind, PlaceOption[]> = {
  carousel: [
    { id: "instagram", name: "Instagram", what: "Your photos as a swipe post, with the caption" },
    { id: "facebook", name: "Facebook", what: "An album post on your business Page" },
    { id: "pinterest", name: "Pinterest", what: "A few Pins, each linked to your blog" },
    { id: "google", name: "Google Business", what: "One update with the first photo" },
  ],
  blog: [{ id: "website", name: "Your website", what: "A blog post with its photos" }],
  reel: [
    { id: "instagram", name: "Instagram", what: "A Reel, with a song you pick there" },
    { id: "tiktok", name: "TikTok", what: "A TikTok, with a sound you pick there" },
    { id: "facebook", name: "Facebook", what: "A Reel on your business Page" },
  ],
};

export const USUAL_PLACES: Record<OutputKind, PlaceId[]> = {
  carousel: ["instagram", "facebook"],
  blog: ["website"],
  reel: ["instagram", "tiktok"],
};

/** The places ticked for a piece, in the order they're listed. */
export function placesFor(saved: Partial<Record<OutputKind, string[]>> | undefined, kind: OutputKind): PlaceId[] {
  const picked = saved?.[kind];
  if (!picked) return USUAL_PLACES[kind];
  return PLACES[kind].map((p) => p.id).filter((id) => picked.includes(id));
}

/** "Instagram · Facebook", or "Nowhere yet". */
export function placesWords(kind: OutputKind, ids: PlaceId[]): string {
  if (ids.length === 0) return "Nowhere yet";
  return PLACES[kind].filter((p) => ids.includes(p.id)).map((p) => p.name).join(" · ");
}

/** A saved list from the browser, cleaned: only places that piece can go, each once. Null when it isn't a list. */
export function readPlaces(value: unknown): Partial<Record<OutputKind, PlaceId[]>> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out: Partial<Record<OutputKind, PlaceId[]>> = {};
  for (const kind of Object.keys(PLACES) as OutputKind[]) {
    const list = (value as Record<string, unknown>)[kind];
    if (!Array.isArray(list)) continue;
    const allowed = PLACES[kind].map((p) => p.id);
    out[kind] = allowed.filter((id) => list.includes(id));
  }
  return out;
}
