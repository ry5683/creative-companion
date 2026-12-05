"use client";

import { useSyncExternalStore } from "react";
import { api, jsonRequest } from "../client";
import { companionHold, companionReact, companionSay } from "../companion/store";
import { CaptureError, readCapture } from "./capture";
import { fontIndex } from "./fonts";
import type { SiteInfo } from "./read";
import { keepCapture, saveSite } from "./store";

/** A capture being read: what's happening and how far along, shared by every place that shows it. */
export interface Reading {
  msg: string;
  pct: number;
}

let reading: Reading | null = null;
let readError: string | null = null;
const listeners = new Set<() => void>();
const set = (r: Reading | null, err: string | null = readError) => {
  reading = r;
  readError = err;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useReading(): { reading: Reading | null; error: string | null } {
  const r = useSyncExternalStore(subscribe, () => reading, () => null);
  const e = useSyncExternalStore(subscribe, () => readError, () => null);
  return { reading: r, error: e };
}

/** Reads a screenshot or scrolling video of the person's blog, keeps it, and matches its fonts. */
export async function readBlogCapture(file: File | null | undefined): Promise<void> {
  if (!file || reading) return;
  // Start fetching the font index while the page is read.
  fontIndex().catch(() => {});
  set({ msg: "Opening your file…", pct: 0.02 }, null);
  companionHold("site-capture", "think");
  try {
    const c = await readCapture(file, (msg, pct) => set({ msg, pct }));
    const kept = await keepCapture(c);
    set(null, null);
    companionReact("joy");
    const h = c.fonts?.head[0]?.f, b = c.fonts?.body[0]?.f;
    companionSay(
      !kept
        ? "Got it, but this browser has no room to keep it after you reload."
        : h && b
          ? `Matched your fonts: ${h} and ${b}. Tap another if it's off.`
          : !c.scrolled
            ? "I couldn't see the page scroll in that video, so I used the first frame."
            : "Got your page.",
      3400,
    );
  } catch (error) {
    console.warn("capture", error);
    set(null, error instanceof CaptureError ? error.message : "That file won't open here. Try a PNG or JPEG screenshot, or an MP4 screen recording.");
  } finally {
    companionHold("site-capture", null);
  }
}

/** Reads the person's website on the server and keeps what it found. Returns an error to show, or null. */
export async function connectWebsite(address: string): Promise<string | null> {
  try {
    const { site } = await api<{ site: SiteInfo }>("/api/site", jsonRequest("POST", { address }));
    const kept = saveSite({ site, view: "site" });
    companionReact("joy");
    companionSay(
      kept ? `Connected. Blog posts now preview on ${site.host}.` : `Connected to ${site.host}, but this browser can't keep it after you reload.`,
      kept ? 2600 : 3600,
    );
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "I couldn't open that site.";
  }
}

export function disconnectWebsite(): void {
  saveSite({ site: null, view: null });
}
