/**
 * His longer feelings: grumpy, hurt, fond, proud and playful. Each is a
 * value from 0 to 1 that builds up from what happens to him and fades on
 * its own, like a person's. They last across reloads, so a grumpy companion
 * is still a bit grumpy when you come back, a little less so.
 *
 * mood.ts holds the quick ups and downs of a single moment (a burst of joy
 * on approve, a droop on skip); these are the slower layer under it.
 *
 * What builds them:
 * - nudge: one swipe is a game, a run of them in a minute makes him grumpy.
 * - drag: being carried around is fine, even a little fun.
 * - pet (slow strokes), kind words: fond, and they melt grumpy and hurt fast.
 * - approve, all done: proud.
 * - skip, shoo, not now, undo, harsh words: hurt.
 * - something he adores (a cat): fond and playful.
 *
 * How they show: his brows, a blush, a droop or a puffed chest, how much he
 * wiggles, a "hmph" when nudged while grumpy (lively.ts), and with Free
 * spirit on, his colors and the app's accents (spirit.ts). Ask him "how are
 * you feeling?" and he says.
 *
 * The rule still holds: feelings change his body language only. A grumpy
 * companion is just as helpful, just as fast, and every tip gets through.
 */

export type Feeling = "grumpy" | "hurt" | "fond" | "proud" | "playful";
export type Feelings = Record<Feeling, number>;
export type FeelingEvent = "nudge" | "drag" | "pet" | "kind" | "harsh" | "approve" | "alldone" | "skip" | "adore";

export const FEELINGS: readonly Feeling[] = ["grumpy", "hurt", "fond", "proud", "playful"];

/** Minutes for each feeling to fade by half. Grumpiness fades quickly; fondness lasts longest. */
export const HALF_LIFE: Feelings = { grumpy: 6, hurt: 20, fond: 180, proud: 60, playful: 12 };

const KEY = "cc-feelings";
/** Fired on window whenever his feelings change. */
export const FEELINGS_EVENT = "cc-feelings";

const zero = (): Feelings => ({ grumpy: 0, hurt: 0, fond: 0, proud: 0, playful: 0 });
const cl = (v: number) => Math.max(0, Math.min(1, v));

/** The feelings after `minutes` have passed with nothing happening. */
export function fade(f: Feelings, minutes: number): Feelings {
  const out = zero();
  for (const k of FEELINGS) {
    const v = f[k] * 0.5 ** (Math.max(0, minutes) / HALF_LIFE[k]);
    out[k] = v < 0.01 ? 0 : v;
  }
  return out;
}

/**
 * What one event does to his feelings. `recentNudges` is how many nudges
 * came in the minute before this one: the first is play, then it wears thin.
 */
export function apply(f: Feelings, ev: FeelingEvent, recentNudges = 0): Feelings {
  const n = { ...f };
  const add = (k: Feeling, v: number) => (n[k] = cl(n[k] + v));
  switch (ev) {
    case "nudge":
      if (recentNudges === 0) {
        add("playful", 0.18);
        add("grumpy", 0.02);
      } else {
        add("grumpy", 0.07 + 0.05 * Math.min(recentNudges, 5));
        add("playful", -0.1);
        add("fond", -0.02);
      }
      break;
    case "drag":
      // Moving him where you want him is fine: only a hard knock annoys him.
      add("playful", 0.03);
      break;
    case "pet":
      add("fond", 0.2);
      add("grumpy", -0.35);
      add("hurt", -0.3);
      break;
    case "kind":
      add("fond", 0.25);
      add("grumpy", -0.3);
      add("hurt", -0.45);
      break;
    case "harsh":
      add("hurt", 0.35);
      add("playful", -0.2);
      break;
    case "approve":
      add("proud", 0.12);
      add("grumpy", -0.08);
      add("hurt", -0.1);
      break;
    case "alldone":
      add("proud", 0.4);
      add("playful", 0.15);
      add("grumpy", -0.2);
      add("hurt", -0.2);
      break;
    case "skip":
      add("hurt", 0.12);
      add("proud", -0.05);
      break;
    case "adore":
      add("fond", 0.1);
      add("playful", 0.12);
      break;
  }
  return n;
}

/** The strongest feeling worth showing (0.25 or more), or null when he's just fine. */
export function strongest(f: Feelings): Feeling | null {
  let best: Feeling | null = null;
  for (const k of FEELINGS) if (f[k] >= 0.25 && (!best || f[k] > f[best])) best = k;
  return best;
}

const LINES: Record<Feeling, [string, string]> = {
  grumpy: ["A little grumpy, honestly. All that nudging.", "Grumpy. Very grumpy. A pet might help."],
  hurt: ["A bit down. I'll get over it.", "Kind of hurt. A kind word would help."],
  fond: ["Really fond of you right now.", "So happy we're doing this together."],
  proud: ["Proud of what we made.", "Very proud. Look at all that work!"],
  playful: ["Playful! Gently, though.", "So playful. Catch me if you can."],
};
const SOFT: Record<Feeling, string> = { grumpy: "still a little grumpy", hurt: "a bit hurt", fond: "fond of you", proud: "proud", playful: "playful" };

/** What he says when you ask how he's feeling. */
export function describe(f: Feelings, expression?: string): string {
  const ranked = FEELINGS.filter((k) => f[k] >= 0.25).sort((a, b) => f[b] - f[a]);
  if (expression === "confused" && !ranked.length) return "A little confused—say that again?";
  if (expression === "curious" && !ranked.length) return "Curious! What are we working on?";
  if (expression === "sad" && !ranked.length) return "A bit down right now.";
  if (expression === "angry" && !ranked.length) return "A little grumpy, honestly.";
  if (expression === "happy" && !ranked.length) return "Happy! Loving what we're making.";
  if (!ranked.length) return "Pretty good. Just hanging out with you.";
  const [top, second] = ranked;
  const line = LINES[top][f[top] >= 0.65 ? 1 : 0];
  return second && f[second] >= 0.35 ? `${line} And ${SOFT[second]}.` : line;
}

/* ---------- the live state (browser only) ---------- */

let state: { f: Feelings; at: number } | null = null;
const nudges: number[] = [];

function load(): { f: Feelings; at: number } {
  if (state) return state;
  state = { f: zero(), at: Date.now() };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { f?: Partial<Feelings>; at?: number } | null;
    if (raw?.f && typeof raw.at === "number") {
      for (const k of FEELINGS) state.f[k] = cl(Number(raw.f[k]) || 0);
      state.at = Math.min(raw.at, Date.now());
    }
  } catch {
    // He starts out fine.
  }
  return state;
}

/** His feelings right now, with the fading since the last change applied. */
export function feelingsNow(): Feelings {
  if (typeof window === "undefined") return zero();
  const s = load();
  return fade(s.f, (Date.now() - s.at) / 60000);
}

/** Something happened to him: update, remember and tell anyone showing him. */
export function noteFeeling(ev: FeelingEvent): void {
  if (typeof window === "undefined") return;
  const t = Date.now();
  let recent = 0;
  if (ev === "nudge") {
    while (nudges.length && t - nudges[0] > 60000) nudges.shift();
    recent = nudges.length;
    nudges.push(t);
  }
  state = { f: apply(feelingsNow(), ev, recent), at: t };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Remembered until the page closes.
  }
  window.dispatchEvent(new CustomEvent(FEELINGS_EVENT));
}

if (typeof window !== "undefined") {
  // Another tab changed them.
  window.addEventListener("storage", (e) => {
    if (e.key === KEY || e.key === null) {
      state = null;
      window.dispatchEvent(new CustomEvent(FEELINGS_EVENT));
    }
  });
}
