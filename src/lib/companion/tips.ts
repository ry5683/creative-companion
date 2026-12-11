import { useSyncExternalStore } from "react";

/**
 * What the companion noticed, and whether he's saying it right now.
 *
 * A page hands over its list with `setTips(source, tips)`; the store keeps
 * every source's list, the count for his red badge, and the one tip that is
 * open. In Lively the open tip is a speech bubble beside him with a
 * spotlight on the spot it's about; in Calm and Quiet it's the in-page card
 * (`CompanionTipCard`), a flag in the bar, and a red dot on the mark.
 *
 * Browser only; on the server it is empty.
 */

export type TipAction = {
  label: string;
  /** Not a fix (Approve anyway): no "Fixed. Next one". */
  notFix?: boolean;
  /** The one action to take (shown filled). */
  primary?: boolean;
  /** A way out (End tour): shown as a plain link, apart from the others. */
  quiet?: boolean;
  run: () => void;
};

export type Tip = {
  /** Stable for the same finding, so "Not now" sticks while it's still true. */
  id: string;
  /** What he says first, in a few words. */
  title: string;
  /** One more line, if it helps. */
  text?: string;
  /**
   * Buttons explained (the tour, on what his suggestion buttons do): each
   * drawn the way the button looks, with what it does beside it.
   */
  legend?: { label: string; means: string; primary?: boolean }[];
  /**
   * The spot it's about: the spotlight sits on it and he hovers beside it.
   * CSS selectors, best first, joined with " || " (the exact words, then
   * the draft they're in); the first one on the page wins.
   */
  at?: string;
  actions: TipAction[];
  /** Only its own actions: no Not now or Shoo (a one-off question, like the approve warning). */
  only?: boolean;
  /** Not one of the fixes Fix all counts (an offer, like captions). */
  notFix?: boolean;
  /** Told when you pass on it with Not now, or Shoo the lot (for the suggestions log). */
  onQuiet?: (how: "notnow" | "shooed") => void;
  /**
   * Stays until answered (a tour stop): no countdown, touching the page
   * doesn't put it away, the page is already scrolled for it, and its
   * buttons leave the bubble to whoever showed it.
   */
  stay?: boolean;
  /**
   * Not a finding but what he's doing or just did (lib/companion/status.ts):
   * he goes straight to the bar and stretches into it, with no puzzled look,
   * no Not now or Shoo and no countdown. `progress` shows a bar filling
   * inside the box; `small` makes it a short toast in the middle.
   */
  status?: { progress?: "running" | "done"; small?: boolean };
};

/** One button that fixes every finding in a source at once. */
export type FixAll = {
  /** How many it fixes, for the label ("Fix all 3"). */
  count: number;
  run: () => void;
};

type Open = {
  source: string;
  /** The tip showing, so it stays the same one when the list changes. */
  id: string;
  /** Which of the source's tips is showing. */
  index: number;
  /** A short line above the tip ("Next one:"). */
  lead?: string;
  /** It opened by itself (news: he flags it), not because you asked. */
  auto?: boolean;
  /** Counts up so a re-open replays the entrance. */
  key: number;
};

type State = {
  lists: Record<string, Tip[]>;
  open: Open | null;
  /** A spot lit for a moment (hovering a finding in the card, or Calm's first notice). */
  spot: { sel: string; until: number } | null;
  /** Sources that can fix everything at once (two or more fixable findings). */
  fixAll: Record<string, FixAll>;
};

const EMPTY: State = { lists: {}, open: null, spot: null, fixAll: {} };
let state: State = EMPTY;
const listeners = new Set<() => void>();
/** Ids already brought up once; a list only opens by itself for something new. */
const announced = new Set<string>();
/** "Not now" on one tip, or "Shoo" on a whole source, until the page reloads. */
const muted = new Set<string>();
const shooed = new Set<string>();
let key = 0;

function emit(next: State) {
  state = next;
  listeners.forEach((fn) => fn());
}

function visible(source: string, tips: Tip[]): Tip[] {
  if (shooed.has(source)) return [];
  return tips.filter((tip) => !muted.has(`${source}:${tip.id}`));
}

/**
 * A page's current findings. With `announce`, anything not brought up
 * before opens the list (once per finding). An empty list clears it.
 */
export function setTips(source: string, tips: Tip[], options: { announce?: boolean; lead?: string; fixAll?: FixAll | null } = {}): void {
  const shown = visible(source, tips);
  const lists = { ...state.lists };
  if (shown.length) lists[source] = shown;
  else delete lists[source];
  const fixAll = { ...state.fixAll };
  if (shown.length && options.fixAll && options.fixAll.count > 1) fixAll[source] = options.fixAll;
  else delete fixAll[source];
  let open = state.open;
  if (open?.source === source) {
    const id = open.id;
    const at = shown.findIndex((tip) => tip.id === id);
    if (!shown.length) open = null;
    else if (at >= 0) open = at === open.index ? open : { ...open, index: at };
    // The one showing is gone (fixed, or another draft): the next one, aimed
    // afresh. While you're typing, it just closes and the rest wait.
    else open = options.announce ? { ...open, index: 0, id: shown[0].id, lead: undefined, auto: false, key: ++key } : null;
  }
  // Brought up once, and only when actually brought up (not while you're typing).
  const fresh = options.announce ? shown.filter((tip) => !announced.has(`${source}:${tip.id}`)) : [];
  fresh.forEach((tip) => announced.add(`${source}:${tip.id}`));
  if (fresh.length && !open) {
    open = { source, id: fresh[0].id, index: shown.indexOf(fresh[0]), lead: options.lead, auto: true, key: ++key };
  }
  emit({ ...state, lists, open, fixAll });
}

/** Opens the first waiting tip (tapping him, or a "Show me" button). False when nothing waits. */
export function openTips(lead?: string): boolean {
  const source = Object.keys(state.lists)[0];
  if (!source) return false;
  emit({ ...state, open: { source, id: state.lists[source][0].id, index: 0, lead, key: ++key } });
  return true;
}

/**
 * Shows exactly this one tip from `source`, opened as if you asked for it
 * (the tour, one stop at a time). `lead` is the small line above it.
 */
export function showTip(source: string, tip: Tip, lead?: string): void {
  emit({ ...state, lists: { ...state.lists, [source]: [tip] }, open: { source, id: tip.id, index: 0, lead, key: ++key } });
}

/** Puts the bubble away. What's left waits on his badge. */
export function closeTips(): void {
  if (state.open) emit({ ...state, open: null });
}

/** The next tip in the open list. */
export function nextTip(): void {
  const open = state.open;
  if (!open) return;
  const list = state.lists[open.source] ?? [];
  const index = (open.index + 1) % Math.max(1, list.length);
  // You asked for it, so it may scroll into view.
  emit({ ...state, open: { ...open, index, id: list[index]?.id ?? open.id, lead: undefined, auto: false, key: ++key } });
}

/** "Not now": this one stays quiet; the next one, if any, shows. */
export function notNow(source: string, id: string): void {
  muted.add(`${source}:${id}`);
  const passed = state.lists[source]?.find((tip) => tip.id === id);
  passed?.onQuiet?.("notnow");
  const lists = { ...state.lists };
  const left = (lists[source] ?? []).filter((tip) => tip.id !== id);
  if (left.length) lists[source] = left;
  else delete lists[source];
  const index = state.open ? state.open.index % Math.max(1, left.length) : 0;
  const open = state.open?.source === source && left.length ? { ...state.open, index, id: left[index].id, lead: undefined, key: ++key } : null;
  // Fix all leaves this one alone now; with one left it's just that one's button.
  const fixAll = { ...state.fixAll };
  const all = fixAll[source];
  if (passed?.notFix) {
    // Not one Fix all counts: it stays as it was.
  } else if (all && all.count - 1 > 1) fixAll[source] = { ...all, count: all.count - 1 };
  else delete fixAll[source];
  emit({ ...state, lists, fixAll, open: state.open?.source === source ? open : state.open });
}

/** Whether "Not now" or "Shoo" has quieted this tip (Fix all leaves those alone). */
export function isQuieted(source: string, id: string): boolean {
  return shooed.has(source) || muted.has(`${source}:${id}`);
}

/** Forgets that a source's tips were brought up or passed on, so the next one opens by itself. */
export function forgetSource(source: string): void {
  for (const set of [announced, muted]) for (const id of [...set]) if (id.startsWith(`${source}:`)) set.delete(id);
  shooed.delete(source);
}

/** "Use it after all" from the log: this one may come up again. */
export function unquiet(source: string, id: string): void {
  muted.delete(`${source}:${id}`);
}

/** Quiet on one tip without the Not now reaction (undone from the log, so it doesn't come straight back). */
export function quiet(source: string, id: string): void {
  muted.add(`${source}:${id}`);
}

/** "Shoo": quiet on everything from this source until the page reloads. */
export function shoo(source: string): void {
  shooed.add(source);
  for (const tip of state.lists[source] ?? []) tip.onQuiet?.("shooed");
  const lists = { ...state.lists };
  delete lists[source];
  const fixAll = { ...state.fixAll };
  delete fixAll[source];
  emit({ ...state, lists, fixAll, open: state.open?.source === source ? null : state.open });
}

/** After a fix: the next tip from the same source with a lead line, or nothing. */
export function afterFix(source: string, lead: string): void {
  const list = state.lists[source] ?? [];
  const open = state.open;
  if (open?.source === source && list.length) emit({ ...state, open: { source, id: list[0].id, index: 0, lead, key: ++key } });
}

/**
 * The element a tip's `at` points to: the first of its " || " choices
 * that's on screen, else the first that's on the page. So the spotlight
 * sits on the draft until the words themselves scroll into view.
 */
export function findSpot(at: string | null | undefined): Element | null {
  if (!at) return null;
  let first: Element | null = null;
  for (const sel of at.split(" || ")) {
    // Skips hidden copies (the same control can sit in the top bar on a computer and the bottom bar on a phone).
    const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > 1);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom > 60 && r.top < innerHeight - 80) return el;
    first ??= el;
  }
  return first;
}

/** Lights up a spot for a while (null puts it out). */
export function spotlight(sel: string | null, ms = 4000): void {
  emit({ ...state, spot: sel ? { sel, until: Date.now() + ms } : null });
}

/** How many things he noticed are waiting, for his badge (a tour stop isn't one). */
export function pendingCount(s: State = state): number {
  return Object.values(s.lists).reduce((n, list) => n + list.filter((tip) => !tip.stay).length, 0);
}

/** Whether anything at all waits to be said, a tour stop included (tapping him brings it back). */
export function anyTips(s: State = state): boolean {
  return Object.values(s.lists).some((list) => list.length > 0);
}

/** The tip that is open, with its place in the list. */
export function openTip(s: State = state): { source: string; tip: Tip; index: number; count: number; lead?: string; auto: boolean; key: number } | null {
  const open = s.open;
  if (!open) return null;
  const list = s.lists[open.source];
  const tip = list?.[open.index];
  if (!tip) return null;
  return { source: open.source, tip, index: open.index, count: list.length, lead: open.lead, auto: !!open.auto, key: open.key };
}

export function tipState(): State {
  return state;
}

export function subscribeTips(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The whole store, kept current in a component. */
export function useTips(): State {
  return useSyncExternalStore(subscribeTips, tipState, () => EMPTY);
}

/** For tests: back to a clean page. */
export function resetTips(): void {
  announced.clear();
  muted.clear();
  shooed.clear();
  key = 0;
  emit(EMPTY);
}
