/**
 * Voice control for the whole app: what the companion is told about the
 * page you're on, and the steps he may take on it. Pure, so the server
 * (which asks Claude what you meant) and the browser (which carries the
 * steps out) share one checked shape, and it can be tested on its own.
 *
 * How it fits together:
 * - snapshot.ts (browser) lists the page's controls, each with a short ref.
 * - /api/voice/act sends what you said plus that list to Claude (agent.ts),
 *   which answers with a plan in this file's shape.
 * - run.ts (browser) carries the plan out, tapping each control visibly,
 *   and asks before anything that deletes, signs out, publishes or sends.
 */

import { DIRECT_POSTING } from "../social/directPosting";
import { OUTPUT_KINDS, type OutputKind } from "../types";

/** One control on the page, as the companion is told about it. */
export interface Control {
  /** Short id, also set on the element as data-cc-ref. */
  ref: string;
  kind: "button" | "link" | "tab" | "menuitem" | "text" | "textarea" | "checkbox" | "radio" | "switch" | "select" | "color" | "toggle";
  /** What it says, or its accessible name. */
  name: string;
  /** Its current value or state: "on", "off", "selected", the text in a box, or a select's choice. */
  state?: string;
  /** A select's choices. */
  options?: string[];
  /** The heading or group it sits under. */
  section?: string;
  /** Off screen right now (it can still be used; the page scrolls to it). */
  hidden?: boolean;
}

export interface PageSnapshot {
  path: string;
  /** The page's main heading. */
  title: string;
  controls: Control[];
  /** A few lines of what the page says, for context (headings, the open dialog). */
  context: string[];
}

/** The app's pages he can go to, with what's on each, so "where's my calendar?" can be answered. */
export const APP_PAGES: { path: string; name: string; what: string }[] = [
  { path: "/", name: "Home", what: "shoots waiting for review, New shoot button, this week, recently approved" },
  { path: "/new", name: "New shoot", what: "upload photos or videos, pick what to write, tell him about the shoot" },
  { path: "/shoots", name: "Shoots", what: "every shoot in your groups (#all), shoots to review (#review), approved posts with search and copy (#approved), planned posts (#planned); move a shoot to a group or delete it" },
  { path: "/approved", name: "Approved", what: "same as /shoots#approved" },
  { path: "/learning", name: "Teach me", what: "writing samples, habits he learned from edits, Talk to me" },
  { path: "/calendar", name: "Calendar", what: "scheduled and published posts by day (Studio); same as /shoots#planned" },
  // Replies and Results read connected accounts, so they wait for direct posting (social/directPosting.ts).
  ...(DIRECT_POSTING
    ? [
        { path: "/replies", name: "Replies", what: "comments and messages from followers with drafted answers" },
        { path: "/results", name: "Results", what: "how posts did: reach, saves, best time" },
      ]
    : []),
  { path: "/report", name: "Monthly report", what: "the month's story in numbers" },
  { path: "/you", name: "Your account", what: "You, the last tab: Teach me, Settings, What I did, plan, the tour, help, feedback, sign out" },
  { path: "/settings", name: "Settings", what: "profile, companion name, color mix, mode, personality, colors, Free spirit, appearance, editing app, set up again, accessibility (text size, read aloud, answer out loud, less motion, how long bubbles stay), connected accounts, plan, website" },
  { path: "/setup", name: "Setup", what: "step-by-step setup of every preference: your name and photo, his name, mode, personality, colors, appearance, text size and other accessibility, your voice" },
];

/**
 * One of your shoots, as he's told about it, so he can work on shoots that
 * aren't on screen ("write the Smith wedding's posts and plan its week").
 */
export interface ShootInfo {
  id: string;
  name: string;
  /** "2026-12-08" */
  updated: string;
  /** Each post it should have and where it stands: "carousel: approved". */
  drafts: string[];
  /** When it was made in the app, "2026-11-02". */
  made?: string;
  /** The shoot's own date, as the photographer gave it ("October 12, 2026"). */
  date?: string;
  /** What went out from the Calendar: "Instagram 2026-11-20". */
  posted?: string[];
}

export type Step =
  | { click: string }
  // Work on a shoot directly, wherever you are (run.ts calls the app's own API for each):
  /** Writes these drafts for the shoot (its story first, if it has none). */
  | { write: string; kinds: OutputKind[] }
  /** Approves these drafts, only when you said approve. Nothing is posted. */
  | { approve: string; kinds: OutputKind[] }
  /** Plans a week of posts from the shoot, starting that day (Studio). */
  | { week: string; startsOn: string }
  /** Spreads approved social posts from every shoot over the empty days from then (lib/fillWeek.ts, Studio). */
  | { fillWeek: string }
  /** Keeps a standing ask: which posts to always make, for shoots holding `match` (lib/standingAsks.ts). */
  | { remember: string; make: OutputKind[]; match: string }
  /** A bulk edit, shown as a before/after list to keep or not (lib/bulkEdit.ts): swap words everywhere… */
  | { swap: string; with: string; shoots: string[] }
  /** …or rewrite every caption as asked ("shorter"). `shoots` empty means every shoot. */
  | { rewrite: string; shoots: string[] }
  | { fill: string; text: string }
  | { choose: string; option: string }
  | { go: string }
  | { scroll: "up" | "down" | "top" | "bottom" }
  | { back: true };

export interface Plan {
  steps: Step[];
  /** What he says about it, short and in his own voice. */
  say: string;
  /** False when he went to another page and has more to do there. */
  done: boolean;
}

const MAX_STEPS = 8;
const PATHS = new Set(APP_PAGES.map((p) => p.path));

/** Only app pages, and a shoot's own page. */
export function allowedPath(path: string): boolean {
  const bare = path.split(/[?#]/)[0];
  return PATHS.has(bare) || /^\/projects\/[\w-]{1,64}$/.test(bare) || (DIRECT_POSTING && /^\/results\/[\w-]{1,40}$/.test(bare));
}

/**
 * Checks a plan as it came back from the model: unknown refs, made-up
 * paths and anything malformed are dropped, never acted on.
 */
export function cleanPlan(raw: unknown, refs: Set<string>, shoots: Set<string> = new Set()): Plan {
  const out: Plan = { steps: [], say: "", done: true };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  // Room for a short answer to a question about their work, not only "Switched to Calm."
  if (typeof r.say === "string") out.say = r.say.trim().slice(0, 240);
  out.done = r.done !== false;
  const steps = Array.isArray(r.steps) ? r.steps : [];
  for (const s of steps.slice(0, MAX_STEPS)) {
    if (!s || typeof s !== "object") continue;
    const step = s as Record<string, unknown>;
    if (typeof step.click === "string" && refs.has(step.click)) out.steps.push({ click: step.click });
    else if (typeof step.fill === "string" && refs.has(step.fill) && typeof step.text === "string") out.steps.push({ fill: step.fill, text: step.text.slice(0, 2000) });
    else if (typeof step.choose === "string" && refs.has(step.choose) && typeof step.option === "string") out.steps.push({ choose: step.choose, option: step.option.slice(0, 200) });
    else if (typeof step.go === "string" && allowedPath(step.go)) out.steps.push({ go: step.go });
    else if (typeof step.scroll === "string" && ["up", "down", "top", "bottom"].includes(step.scroll)) out.steps.push({ scroll: step.scroll as "up" | "down" | "top" | "bottom" });
    else if (step.back === true) out.steps.push({ back: true });
    else if (typeof step.write === "string" && shoots.has(step.write) && kindsOf(step.kinds).length) out.steps.push({ write: step.write, kinds: kindsOf(step.kinds) });
    else if (typeof step.approve === "string" && shoots.has(step.approve) && kindsOf(step.kinds).length) out.steps.push({ approve: step.approve, kinds: kindsOf(step.kinds) });
    else if (typeof step.remember === "string" && step.remember.trim() && kindsOf(step.make).length)
      out.steps.push({ remember: step.remember.replace(/\s+/g, " ").trim().slice(0, 160), make: kindsOf(step.make), match: typeof step.match === "string" ? step.match.trim().toLowerCase().slice(0, 40) : "" });
    else if (typeof step.swap === "string" && step.swap.trim() && typeof step.with === "string")
      out.steps.push({ swap: step.swap.trim().slice(0, 100), with: step.with.slice(0, 100), shoots: knownShoots(step.shoots, shoots) });
    else if (typeof step.rewrite === "string" && step.rewrite.trim())
      out.steps.push({ rewrite: step.rewrite.trim().slice(0, 200), shoots: knownShoots(step.shoots, shoots) });
    else if (typeof step.fillWeek === "string" && /^\d{4}-\d{2}-\d{2}$/.test(step.fillWeek)) out.steps.push({ fillWeek: step.fillWeek });
    else if (typeof step.week === "string" && shoots.has(step.week) && typeof step.startsOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(step.startsOn)) out.steps.push({ week: step.week, startsOn: step.startsOn });
  }
  // Going somewhere ends this page's steps: the rest is planned on the new page.
  const go = out.steps.findIndex((s) => "go" in s || "back" in s);
  if (go >= 0 && go < out.steps.length - 1) {
    out.steps = out.steps.slice(0, go + 1);
    out.done = false;
  }
  if (!out.steps.some((s) => "go" in s || "back" in s)) out.done = true;
  return out;
}

/** Shoot ids the model named that are really yours. */
function knownShoots(raw: unknown, shoots: Set<string>): string[] {
  return (Array.isArray(raw) ? raw : []).filter((id): id is string => typeof id === "string" && shoots.has(id));
}

/** Known post kinds from a model's list, each once. */
function kindsOf(raw: unknown): OutputKind[] {
  const list = Array.isArray(raw) ? raw : [];
  return OUTPUT_KINDS.filter((k) => list.includes(k));
}

/** Whether a step works on a shoot directly (rather than tapping the page). */
export function shootStep(step: Step): step is Extract<Step, { write: string } | { approve: string } | { week: string }> {
  return "write" in step || "approve" in step || "week" in step;
}

/** Your shoots as the model reads them: one per line, newest first. */
export function describeShoots(shoots: ShootInfo[]): string {
  if (!shoots.length) return "YOUR SHOOTS: none yet";
  return [
    "YOUR SHOOTS (id | name | last changed | posts | made | shoot date | went out):",
    ...shoots.map((s) =>
      [s.id, s.name, s.updated, s.drafts.join(", ") || "no posts yet", s.made ?? "", s.date ?? "", s.posted?.join(", ") ?? ""].join(" | ").replace(/( \| )+$/, ""),
    ),
  ].join("\n");
}

/**
 * Buttons whose effect can't be undone with a tap. run.ts asks first and goes
 * ahead on a spoken yes; lib/pressButton.ts (a button's name said outright)
 * never presses them itself. "Try again now" publishes a post that failed; the last three let people in.
 */
export const RISKY = /\b(delete|remove|sign out|log out|forget|clear|discard|publish|post now|post it|try again now|send|pay|buy|upgrade|subscribe|cancel (?:my )?plan|disconnect|invite|approve after all|make tester)\b/i;

/** "Yes", "yeah do it", "go ahead": a spoken go-ahead. Never with a "no" or "wait" in it ("ok, never mind"). */
export function isYes(text: string): boolean {
  if (/\b(?:no|not|nope|nah|never ?mind|cancel|stop|don'?t|wait|hold on)\b/i.test(text)) return false;
  return /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|do it|go ahead|confirm|please do|that'?s right|correct)\b/i.test(text.trim());
}

/** "No", "never mind", "cancel": a spoken stop. */
export function isNo(text: string): boolean {
  return /^(?:no|nope|nah|never ?mind|cancel|stop|don'?t|wait)\b/i.test(text.trim());
}

/** The snapshot as the model reads it: one control per line. */
export function describePage(page: PageSnapshot): string {
  const lines = [`PATH: ${page.path}`, `TITLE: ${page.title || "(none)"}`];
  if (page.context.length) lines.push("ON THE PAGE:", ...page.context.map((c) => `- ${c}`));
  lines.push("CONTROLS (ref | kind | name | state | section):");
  for (const c of page.controls) {
    const bits = [c.ref, c.kind, c.name, c.state ?? "", c.section ?? ""];
    let line = bits.join(" | ");
    if (c.options?.length) line += ` | options: ${c.options.join(", ")}`;
    if (c.hidden) line += " | off screen";
    lines.push(line);
  }
  lines.push("APP PAGES:", ...APP_PAGES.map((p) => `${p.path} ${p.name}: ${p.what}`));
  return lines.join("\n");
}

const KINDS = new Set<Control["kind"]>(["button", "link", "tab", "menuitem", "text", "textarea", "checkbox", "radio", "switch", "select", "color", "toggle"]);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A page snapshot as sent by the browser, checked and trimmed; null when it isn't one. */
export function readSnapshot(raw: unknown): PageSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const path = str(r.path, 200);
  if (!path.startsWith("/")) return null;
  const controls: Control[] = [];
  for (const c of Array.isArray(r.controls) ? r.controls.slice(0, 250) : []) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const ref = str(o.ref, 8);
    const kind = o.kind as Control["kind"];
    if (!/^e\d{1,4}$/.test(ref) || !KINDS.has(kind)) continue;
    const control: Control = { ref, kind, name: str(o.name, 120) };
    const state = str(o.state, 200);
    if (state) control.state = state;
    const section = str(o.section, 80);
    if (section) control.section = section;
    if (Array.isArray(o.options)) control.options = o.options.slice(0, 30).map((x) => str(x, 60)).filter(Boolean);
    if (o.hidden === true) control.hidden = true;
    controls.push(control);
  }
  const context = Array.isArray(r.context) ? r.context.slice(0, 24).map((x) => str(x, 200)).filter(Boolean) : [];
  return { path, title: str(r.title, 120), controls, context };
}
