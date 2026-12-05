"use client";

/**
 * The person's own website, for previewing blog posts as they'll look there.
 *
 * - Connected site (address, name, menu, colors and fonts read from it) and
 *   the chosen fonts: localStorage "cc-site".
 * - A capture (screenshot or scrolling video) of a post on their blog: kept
 *   in this browser's IndexedDB at full quality, never uploaded.
 *
 * Like the rest of Settings, this lives in the browser until the storage
 * migration moves settings to the account.
 */

import { useEffect, useSyncExternalStore } from "react";
import type { Capture, PageMeasure } from "./capture";
import type { FontMatch } from "./fonts";
import type { SiteInfo } from "./read";

export type SiteView = "site" | "shot" | "plain";

export interface SiteFonts {
  head: string | null;
  headWeight: number;
  headItalic: boolean;
  body: string | null;
  bodyWeight: number;
  bodyItalic: boolean;
}

export interface SiteState {
  site: SiteInfo | null;
  /** Which page the blog preview shows; null picks the best one there is. */
  view: SiteView | null;
  fonts: SiteFonts;
  /** When a capture was kept (ISO), or null when there is none. */
  capturedAt: string | null;
}

const KEY = "cc-site";
const EVENT = "cc-site";
const NO_FONTS: SiteFonts = { head: null, headWeight: 700, headItalic: false, body: null, bodyWeight: 400, bodyItalic: false };
export const EMPTY_SITE: SiteState = { site: null, view: null, fonts: NO_FONTS, capturedAt: null };

let cached: { raw: string | null; state: SiteState } | null = null;
/** Settings this browser refused to keep: they still apply until the page is reloaded. */
let unsaved: SiteState | null = null;

export function readSite(): SiteState {
  if (typeof window === "undefined") return EMPTY_SITE;
  if (unsaved) return unsaved;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY_SITE;
  }
  if (cached && cached.raw === raw) return cached.state;
  let state = EMPTY_SITE;
  try {
    const v = raw ? (JSON.parse(raw) as Partial<SiteState>) : null;
    if (v && typeof v === "object") {
      state = {
        site: v.site && typeof v.site === "object" && typeof v.site.host === "string" ? v.site : null,
        view: v.view === "site" || v.view === "shot" || v.view === "plain" ? v.view : null,
        fonts: { ...NO_FONTS, ...(v.fonts ?? {}) },
        capturedAt: typeof v.capturedAt === "string" ? v.capturedAt : null,
      };
    }
  } catch {
    // A damaged entry reads as nothing set.
  }
  cached = { raw, state };
  return state;
}

/** Changes the site settings. False when this browser couldn't keep them. */
export function saveSite(change: Partial<SiteState>): boolean {
  const next = { ...readSite(), ...change };
  let kept = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    unsaved = null;
  } catch {
    kept = false;
    unsaved = next;
  }
  window.dispatchEvent(new Event(EVENT));
  return kept;
}

function subscribe(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSite(): SiteState {
  return useSyncExternalStore(subscribe, readSite, () => EMPTY_SITE);
}

/** The page the blog preview opens on: what the person picked, else a capture, else their site, else a simple page. */
export function siteView(state: SiteState): SiteView {
  if (state.view === "shot" || state.view === "plain") return state.view;
  if (state.view === "site") return "site";
  if (state.capturedAt) return "shot";
  if (state.site) return "site";
  return "plain";
}

/* -------------------------------------------------------------- capture */

const DB = "cc-site";
const STORE = "capture";
const ID = "current";

interface StoredCapture extends Capture {
  at: string;
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB"));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error ?? new Error("indexedDB"));
      t.onabort = () => reject(t.error ?? new Error("indexedDB"));
    });
  } finally {
    d.close();
  }
}

/** A capture ready to show: its measures, font matches and object URLs for its images. */
export interface LoadedCapture {
  at: string;
  measure: PageMeasure;
  fonts: FontMatch | null;
  head: string;
  foot: string | null;
  full: string[];
  hcrop: string | null;
  bcrop: string | null;
}

let loaded: LoadedCapture | null = null;
let loadingAt: string | null = null;
/** A capture this browser couldn't read back (storage off or cleared). */
let failedAt: string | null = null;
/** What the hook reads: a new object whenever the capture or its failure changes, so React notices both. */
let snap: { loaded: LoadedCapture | null; failedAt: string | null } = { loaded: null, failedAt: null };
const captureListeners = new Set<() => void>();
const ping = () => {
  snap = { loaded, failedAt };
  captureListeners.forEach((l) => l());
};

function release(c: LoadedCapture | null) {
  if (!c) return;
  for (const u of [c.head, c.foot, c.hcrop, c.bcrop, ...c.full]) if (u) URL.revokeObjectURL(u);
}

function open(c: StoredCapture): LoadedCapture {
  const url = (b: Blob | null) => (b ? URL.createObjectURL(b) : null);
  return {
    at: c.at,
    measure: c.measure,
    fonts: c.fonts,
    head: URL.createObjectURL(c.images.head),
    foot: url(c.images.foot),
    full: c.images.full.map((b) => URL.createObjectURL(b)),
    hcrop: url(c.images.hcrop),
    bcrop: url(c.images.bcrop),
  };
}

/**
 * Keeps a new capture (replacing any earlier one) and picks its closest
 * fonts. False when the browser had no room to keep it; it still shows
 * until the page is reloaded.
 */
export async function keepCapture(c: Capture): Promise<boolean> {
  const at = new Date().toISOString();
  let kept = true;
  try {
    await tx("readwrite", (s) => s.put({ ...c, at } satisfies StoredCapture, ID));
  } catch {
    kept = false;
  }
  release(loaded);
  loaded = open({ ...c, at });
  const h = c.fonts?.head[0], b = c.fonts?.body[0];
  const saved = saveSite({
    capturedAt: at,
    view: "shot",
    fonts: { head: h?.f ?? null, headWeight: h?.w ?? 700, headItalic: !!h?.i, body: b?.f ?? null, bodyWeight: b?.w ?? 400, bodyItalic: !!b?.i },
  });
  ping();
  return kept && saved;
}

export async function forgetCapture(): Promise<void> {
  try {
    await tx("readwrite", (s) => s.delete(ID));
  } catch {
    // Nothing kept, or storage is off: either way it's gone from view.
  }
  release(loaded);
  loaded = null;
  const s = readSite();
  saveSite({ capturedAt: null, view: s.view === "shot" ? null : s.view, fonts: NO_FONTS });
  ping();
}

async function loadCapture(at: string) {
  if (loadingAt === at) return;
  loadingAt = at;
  try {
    const c = (await tx("readonly", (s) => s.get(ID))) as StoredCapture | undefined;
    if (c && c.at === at) {
      release(loaded);
      loaded = open(c);
    } else if (!c) {
      // Kept somewhere this browser can't see any more (cleared site data).
      saveSite({ capturedAt: null });
    } else failedAt = at;
  } catch {
    // Storage is off; the preview offers a new capture.
    failedAt = at;
  } finally {
    loadingAt = null;
    ping();
  }
}

/** The kept capture: undefined while it loads, null when there is none. */
export function useCapture(): LoadedCapture | null | undefined {
  const { capturedAt } = useSite();
  const current = useSyncExternalStore(
    (l) => {
      captureListeners.add(l);
      return () => captureListeners.delete(l);
    },
    () => snap,
    () => null,
  );
  useEffect(() => {
    if (capturedAt && capturedAt !== failedAt && (!loaded || loaded.at !== capturedAt)) void loadCapture(capturedAt);
  }, [capturedAt]);
  if (!capturedAt) return null;
  if (!current) return undefined;
  if (capturedAt === current.failedAt) return null;
  return current.loaded && current.loaded.at === capturedAt ? current.loaded : undefined;
}
