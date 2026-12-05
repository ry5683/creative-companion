import { useEffect, useState } from "react";
import type { CompanionState } from "./face";
import { prefsTouched } from "@/lib/prefsSync";

/**
 * The companion's mode, what he's doing, and what he says, shared by the
 * whole app in the browser.
 *
 * - Calm: he lives in the voice bar, watches, blinks and reacts in place.
 * - Quiet: just the mark. His eyes are closed; the idea still listens,
 *   thinks and celebrates.
 * - Lively: he flies around the app (lib/companion/lively.ts).
 *
 * The mode is remembered in this browser until Settings moves it to the account.
 */

export type CompanionMode = "lively" | "calm" | "quiet";

export const COMPANION_MODES: readonly CompanionMode[] = ["lively", "calm", "quiet"];
export const DEFAULT_MODE: CompanionMode = "lively";
export const MODE_LABEL: Record<CompanionMode, string> = { lively: "Lively", calm: "Calm", quiet: "Quiet" };

const MODE_KEY = "cc-companion";
const MODE_EVENT = "cc-companion-mode";
const REACT_EVENT = "cc-companion-react";
const HOLD_EVENT = "cc-companion-hold";
const SAY_EVENT = "cc-companion-say";
const SHOWN_EVENT = "cc-companion-shown";

export function readMode(): CompanionMode {
  try {
    const saved = window.localStorage.getItem(MODE_KEY) as CompanionMode | null;
    return saved && COMPANION_MODES.includes(saved) ? saved : DEFAULT_MODE;
  } catch {
    return DEFAULT_MODE;
  }
}

export function setCompanionMode(mode: CompanionMode): void {
  if (!COMPANION_MODES.includes(mode)) return;
  try {
    if (window.localStorage.getItem(MODE_KEY) !== mode) {
      window.localStorage.setItem(MODE_KEY, mode);
      prefsTouched();
    }
  } catch {
    // Not remembered this time; still applies until the page closes.
  }
  window.dispatchEvent(new CustomEvent(MODE_EVENT, { detail: mode }));
}

/** The companion's mode, kept current when it is switched anywhere. */
export function useCompanionMode(): CompanionMode {
  // The default until the browser says otherwise, so the server and first render agree.
  const [mode, setMode] = useState<CompanionMode>(DEFAULT_MODE);
  useEffect(() => {
    const update = (event?: Event) => setMode(event instanceof CustomEvent ? (event.detail as CompanionMode) : readMode());
    update();
    window.addEventListener(MODE_EVENT, update);
    return () => window.removeEventListener(MODE_EVENT, update);
  }, []);
  return mode;
}

/** The next mode in the account menu's switch. */
export function nextMode(mode: CompanionMode): CompanionMode {
  const at = COMPANION_MODES.indexOf(mode);
  return COMPANION_MODES[(at + 1) % COMPANION_MODES.length];
}

/** With less motion asked for, Lively shows as Calm. */
export function effectiveMode(mode: CompanionMode): CompanionMode {
  return mode === "lively" && prefersReducedMotion() ? "calm" : mode;
}

/*
 * The mode on screen. It trails the chosen mode while he changes: waking up
 * in the bar before flying out, or gliding home and docking before the bar
 * mark takes over.
 */
let shown: CompanionMode | null = null;

export function shownMode(): CompanionMode {
  if (shown === null) shown = effectiveMode(readMode());
  return shown;
}

export function setShownMode(mode: CompanionMode): void {
  shown = mode;
  window.dispatchEvent(new CustomEvent(SHOWN_EVENT, { detail: mode }));
}

/** The mode on screen; null until the browser has said (the server can't know). */
export function useShownMode(): CompanionMode | null {
  const [mode, setMode] = useState<CompanionMode | null>(null);
  useEffect(() => {
    const update = () => setMode(shownMode());
    update();
    window.addEventListener(SHOWN_EVENT, update);
    return () => window.removeEventListener(SHOWN_EVENT, update);
  }, []);
  return mode;
}

/**
 * A one-off reaction: a nod on approve, joy when everything's done, a droop
 * on skip. "stage" sends the pair to center stage in Lively (everything
 * approved); elsewhere it plays as usual.
 */
export function companionReact(state: CompanionState, kind?: "stage"): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(REACT_EVENT, { detail: { state, kind } }));
}

/**
 * A state that lasts while something is going on, such as thinking while a
 * draft is written. Each source holds its own; pass null to let go.
 */
const holds = new Map<string, "listen" | "think">();

/** What is held right now, from every source. */
export function currentHold(): "listen" | "think" | null {
  return heldState(holds);
}

export function companionHold(source: string, state: "listen" | "think" | null): void {
  if (typeof window === "undefined") return;
  if (state) holds.set(source, state);
  else holds.delete(source);
  window.dispatchEvent(new CustomEvent(HOLD_EVENT, { detail: { source, state } }));
}

/** A short line from him, beside the bar. */
export function companionSay(text: string, ms = 2200): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SAY_EVENT, { detail: { text, ms } }));
}

export function onCompanionReact(listener: (state: CompanionState, kind?: "stage") => void): () => void {
  const handler = (event: Event) => {
    const { state, kind } = (event as CustomEvent<{ state: CompanionState; kind?: "stage" }>).detail;
    listener(state, kind);
  };
  window.addEventListener(REACT_EVENT, handler);
  return () => window.removeEventListener(REACT_EVENT, handler);
}

export function onCompanionHold(listener: (source: string, state: "listen" | "think" | null) => void): () => void {
  const handler = (event: Event) => {
    const { source, state } = (event as CustomEvent<{ source: string; state: "listen" | "think" | null }>).detail;
    listener(source, state);
  };
  window.addEventListener(HOLD_EVENT, handler);
  return () => window.removeEventListener(HOLD_EVENT, handler);
}

export function onCompanionSay(listener: (text: string, ms: number) => void): () => void {
  const handler = (event: Event) => {
    const { text, ms } = (event as CustomEvent<{ text: string; ms: number }>).detail;
    listener(text, ms);
  };
  window.addEventListener(SAY_EVENT, handler);
  return () => window.removeEventListener(SAY_EVENT, handler);
}

/** Listening wins over thinking when both are held. */
export function heldState(holds: ReadonlyMap<string, "listen" | "think">): "listen" | "think" | null {
  let state: "listen" | "think" | null = null;
  for (const held of holds.values()) {
    if (held === "listen") return "listen";
    state = held;
  }
  return state;
}

/** Whether the person asked for less motion. Read once per mount. */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/* You: your name (asked by the welcome) and an optional photo, both set in Settings. */
const PROFILE_KEY = "cc-profile";
const PROFILE_EVENT = "cc-profile";

export interface Profile {
  name: string;
  /** A small square JPEG as a data URL, or "". */
  photo: string;
}

export function readProfile(): Profile {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PROFILE_KEY) ?? "{}") as { name?: unknown; photo?: unknown };
    return {
      name: typeof saved.name === "string" ? saved.name.slice(0, 24) : "",
      photo: typeof saved.photo === "string" && saved.photo.startsWith("data:image/") ? saved.photo : "",
    };
  } catch {
    return { name: "", photo: "" };
  }
}

export function readProfileName(): string {
  return readProfile().name;
}

/** False when this browser couldn't keep it (storage full or off). */
export function saveProfile(profile: Partial<Profile>): boolean {
  let kept = true;
  try {
    const saved = JSON.parse(window.localStorage.getItem(PROFILE_KEY) ?? "{}") as Record<string, unknown>;
    const next = { ...saved, ...profile };
    if (typeof next.name === "string") next.name = next.name.trim().slice(0, 24);
    if (!next.photo) delete next.photo;
    const was = window.localStorage.getItem(PROFILE_KEY);
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
    if (was !== window.localStorage.getItem(PROFILE_KEY)) prefsTouched();
  } catch {
    // Asked again next time (a photo can be too big for this browser's storage).
    kept = false;
  }
  window.dispatchEvent(new CustomEvent(PROFILE_EVENT));
  return kept;
}

export function saveProfileName(name: string): void {
  void saveProfile({ name });
}

/** Your name and photo, kept current when Settings changes them. */
export function useProfile(): Profile {
  const [profile, setProfile] = useState<Profile>({ name: "", photo: "" });
  useEffect(() => {
    const update = () => setProfile(readProfile());
    update();
    window.addEventListener(PROFILE_EVENT, update);
    return () => window.removeEventListener(PROFILE_EVENT, update);
  }, []);
  return profile;
}

/* The welcome hands the pair to Lively where it drew them. */
const WELCOME_EVENT = "cc-companion-welcome";

export function announceWelcome(detail: { phase: "start" } | { phase: "handoff"; rect: DOMRect }): void {
  window.dispatchEvent(new CustomEvent(WELCOME_EVENT, { detail }));
}

export function onWelcome(listener: (detail: { phase: "start" } | { phase: "handoff"; rect: DOMRect }) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent).detail);
  window.addEventListener(WELCOME_EVENT, handler);
  return () => window.removeEventListener(WELCOME_EVENT, handler);
}

/* The helper pet (Lively): shapes you ask for, things you mention, a heart on approve. */
const PET_EVENT = "cc-companion-pet";

export type PetRequest =
  | { type: "shape"; noun: string }
  | { type: "parade"; all: boolean }
  | { type: "mention"; text: string }
  | { type: "approved" };

export function companionPet(request: PetRequest): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PET_EVENT, { detail: request }));
}

export function onCompanionPet(listener: (request: PetRequest) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<PetRequest>).detail);
  window.addEventListener(PET_EVENT, handler);
  return () => window.removeEventListener(PET_EVENT, handler);
}

/** "turn into a giraffe", "become a whale" -> "giraffe"; null otherwise. */
export function shapeAsk(text: string): string | null {
  const t = text.trim();
  const lead = "^(?:(?:can|could|will) you |please |hey |go )?";
  const tail = "([a-z][a-z \\-]{1,24}?)[.!?]*$";
  // "be" only with "a" or "an" ("be a cactus"), so "be quiet" or "be shorter" aren't taken for shapes.
  const m =
    new RegExp(`${lead}(?:turn into|turn yourself into|become|change into|shift into|transform into|morph into)\\s+(?:an? |the |some )?${tail}`, "i").exec(t) ??
    new RegExp(`${lead}be\\s+an?\\s+${tail}`, "i").exec(t);
  return m ? m[1] : null;
}

/** "show me your shapes" (and "all your shapes"). */
export function paradeAsk(text: string): { all: boolean } | null {
  const t = text.trim();
  return /^(?:(?:can you |please )?show (?:me )?)?(?:all )?(?:of )?(?:your )?(?:shapes|costumes|disguises)[.!?]*$/i.test(t) ? { all: /\ball\b/i.test(t) } : null;
}
