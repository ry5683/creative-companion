"use client";

/**
 * The person's own website, for previewing blog posts as they'll look there.
 *
 * - Connected site (address, name, menu, colors and fonts read from it) and
 *   the chosen fonts: localStorage "cc-site".
 * - A capture (screenshot or scrolling video) of a post on their blog: kept
 *   in this browser's IndexedDB at full quality, and in the account
 *   (lib/siteCapture.ts) so other browsers can show it too.
 *
 * Both are kept in the account as well (lib/prefsSync.ts for "cc-site").
 */

import { useEffect, useSyncExternalStore } from "react";
import type { Capture, PageMeasure } from "./capture";
import type { FontMatch } from "./fonts";
import type { SiteInfo } from "./read";
import { sendDirect } from "@/lib/client";
import { prefsTouched } from "@/lib/prefsSync";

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
    const was = localStorage.getItem(KEY);
    localStorage.setItem(KEY, JSON.stringify(next));
    unsaved = null;
    if (was !== localStorage.getItem(KEY)) prefsTouched();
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
  void sendCapture({ ...c, at }).catch(() => undefined);
  return kept && saved;
}

/* The account's copy (lib/siteCapture.ts). */

type Part = { name: string; blob: Blob };

function partsOf(c: Capture): Part[] {
  const parts: Part[] = [{ name: "head", blob: c.images.head }];
  if (c.images.foot) parts.push({ name: "foot", blob: c.images.foot });
  if (c.images.hcrop) parts.push({ name: "hcrop", blob: c.images.hcrop });
  if (c.images.bcrop) parts.push({ name: "bcrop", blob: c.images.bcrop });
  c.images.full.forEach((blob, i) => parts.push({ name: `full-${i}`, blob }));
  return parts;
}

const typeOf = (b: Blob) => (b.type === "image/jpeg" || b.type === "image/webp" ? b.type : "image/png");

/** Sends a capture to the account, straight to storage. */
async function sendCapture(c: StoredCapture): Promise<void> {
  const parts = partsOf(c);
  const described = parts.map((p) => ({ name: p.name, type: typeOf(p.blob), size: p.blob.size }));
  const started = await fetch("/api/site/capture", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ at: c.at, parts: described }),
  });
  if (!started.ok) return;
  const { targets } = (await started.json()) as { targets: Record<string, { url: string; headers: Record<string, string> }> };
  for (const p of parts) await sendDirect(targets[p.name], p.blob.type === typeOf(p.blob) ? p.blob : new Blob([p.blob], { type: typeOf(p.blob) }));
  await fetch("/api/site/capture", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ at: c.at, measure: c.measure, fonts: c.fonts, parts: described.map(({ name, type }) => ({ name, type })) }),
  });
}

interface CaptureDoc {
  at: string;
  measure: PageMeasure;
  fonts: FontMatch | null;
  parts: { name: string; type: string }[];
}

async function accountCapture(): Promise<CaptureDoc | null> {
  try {
    const res = await fetch("/api/site/capture", { cache: "no-store" });
    if (!res.ok) return null;
    return ((await res.json()) as { capture: CaptureDoc | null }).capture;
  } catch {
    return null;
  }
}

/** Brings the account's capture into this browser. Null when it isn't the one wanted. */
async function fetchCapture(at: string): Promise<StoredCapture | null> {
  const doc = await accountCapture();
  if (!doc || Date.parse(doc.at) !== Date.parse(at)) return null;
  const blobs = new Map<string, Blob>();
  for (const part of doc.parts) {
    const res = await fetch(`/api/site/capture/${encodeURIComponent(part.name)}`, { cache: "no-store" });
    if (!res.ok) return null;
    blobs.set(part.name, new Blob([await res.blob()], { type: part.type }));
  }
  const head = blobs.get("head");
  if (!head) return null;
  const full: Blob[] = [];
  for (let i = 0; blobs.has(`full-${i}`); i++) full.push(blobs.get(`full-${i}`)!);
  return {
    at,
    measure: doc.measure,
    fonts: doc.fonts,
    images: { head, foot: blobs.get("foot") ?? null, hcrop: blobs.get("hcrop") ?? null, bcrop: blobs.get("bcrop") ?? null, full },
  };
}

/**
 * After signing in: a capture kept only in this browser (made before
 * captures went to the account, or while offline) is sent up.
 */
export async function syncCapture(): Promise<void> {
  const at = readSite().capturedAt;
  if (!at) return;
  let here: StoredCapture | undefined;
  try {
    here = (await tx("readonly", (s) => s.get(ID))) as StoredCapture | undefined;
  } catch {
    return;
  }
  if (!here || here.at !== at) return;
  const doc = await accountCapture();
  if (doc && Date.parse(doc.at) >= Date.parse(at)) return;
  await sendCapture(here).catch(() => undefined);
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
  void fetch("/api/site/capture", { method: "DELETE" }).catch(() => undefined);
}

async function loadCapture(at: string) {
  if (loadingAt === at) return;
  loadingAt = at;
  try {
    let c: StoredCapture | null | undefined;
    try {
      c = (await tx("readonly", (s) => s.get(ID))) as StoredCapture | undefined;
    } catch {
      // Storage is off here: the account's copy can still be shown.
      c = undefined;
    }
    if (!c || c.at !== at) {
      // Made in another browser, or this one's site data was cleared: the account has it.
      c = await fetchCapture(at);
      if (c) await tx("readwrite", (s) => s.put(c, ID)).catch(() => undefined);
    }
    if (c) {
      release(loaded);
      loaded = open(c);
    } else failedAt = at;
  } catch {
    // The preview offers a new capture.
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
