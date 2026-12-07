/**
 * Wake-word parsing for Always-On hands-free voice mode ("Hey Companion").
 * Pure and safe in tests and browsers.
 */

/**
 * Always on ("Hey Companion" at any time) is still being worked on, so
 * customers never see it. It only switches on in a build made with
 * NEXT_PUBLIC_CC_ALWAYS_ON=on in .env.local. Off, the Hands-free setting
 * keeps working the plain way: after one tap, the mic opens again after
 * each thing you say, with no wake word.
 */
export const ALWAYS_ON_ENABLED = process.env.NEXT_PUBLIC_CC_ALWAYS_ON === "on";

const WAKE_RE = /^(?:(?:hey|ok(?:ay)?|hi|hello|a)\s*,?\s*companions?)\b[\s,.:;!?-]*/i;
const SLEEP_RE = /^(?:stop listening|pause listening|pause voice|hands[- ]?free off|go to sleep|mute mic(?:rophone)?)$/i;

export interface WakeResult {
  matched: boolean;
  command: string;
  /** True when only "Hey Companion" was spoken with no command after it yet. */
  bare: boolean;
  /** True when the user asked to pause/turn off always-on listening. */
  sleep: boolean;
}

/**
 * Checks whether a spoken transcript starts with "Hey Companion" (or arrives
 * within the active follow-up window right after saying "Hey Companion").
 */
export function parseWakeWord(input: string, awakeUntilMs: number, nowMs = Date.now()): WakeResult {
  const trimmed = input.trim();
  if (!trimmed) return { matched: false, command: "", bare: false, sleep: false };

  const m = WAKE_RE.exec(trimmed);
  if (m) {
    const rest = trimmed.slice(m[0].length).trim();
    if (!rest) return { matched: true, command: "", bare: true, sleep: false };
    if (SLEEP_RE.test(rest.replace(/[.!?]+$/, ""))) {
      return { matched: true, command: rest, bare: false, sleep: true };
    }
    return { matched: true, command: rest, bare: false, sleep: false };
  }

  if (nowMs < awakeUntilMs) {
    const clean = trimmed.replace(/[.!?]+$/, "").trim();
    if (SLEEP_RE.test(clean)) return { matched: true, command: clean, bare: false, sleep: true };
    return { matched: true, command: trimmed, bare: false, sleep: false };
  }

  return { matched: false, command: "", bare: false, sleep: false };
}
