import { api, jsonRequest } from "../client";
import { spotlight } from "../companion/tips";
import { RISKY, isNo, isYes, type Plan, type Step } from "./plan";
import { byRef, snapshot } from "./snapshot";
import { reduceMotion } from "@/lib/access";

/**
 * Carries out what you asked for, the way you'd do it by hand: each control
 * he uses scrolls into view and lights up for a moment, then he taps it or
 * types into it. Anything that deletes, signs out, publishes, sends or pays
 * waits for a spoken (or typed) yes. Going to another page plans the rest
 * there, up to a few pages deep. Browser only.
 */

export interface Hands {
  /** Opens an app page. */
  go: (path: string) => void;
  back: () => void;
  scroll: (to: "up" | "down" | "top" | "bottom") => void;
  /** A short line in the voice bar while he works ("working"), or when done. */
  signal: (label: string, tone: "working" | "ok" | "miss") => void;
  /** What he says, in his bubble (and out loud when Answer out loud is on). */
  say: (line: string) => void;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const still = () => typeof matchMedia !== "undefined" && reduceMotion();

/** A plan waiting on your yes, with what's left of it. */
let pending: { text: string; steps: Step[]; plan: Plan; label: string; after: string[]; hops: number } | null = null;

/** A yes or no to the question he just asked. True when it was one (and was handled). */
export async function answerPending(text: string, hands: Hands): Promise<boolean> {
  if (!pending) return false;
  const was = pending;
  if (isYes(text)) {
    pending = null;
    await carryOut(was.text, { ...was.plan, steps: was.steps }, hands, was.after, was.hops, true);
    return true;
  }
  pending = null;
  if (isNo(text)) {
    hands.say("Okay, I left it.");
    hands.signal("Left it.", "ok");
    return true;
  }
  // Something else entirely: the question lapses and this is a new request.
  return false;
}

/** Sets a box's text the way typing would, so the page's own handlers see it. */
function setText(el: HTMLElement, text: string): boolean {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  if (el.isContentEditable) {
    el.focus();
    el.textContent = text;
    el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    return true;
  }
  return false;
}

function choose(el: HTMLElement, option: string): boolean {
  if (!(el instanceof HTMLSelectElement)) return false;
  const want = option.toLowerCase();
  const found = [...el.options].find((o) => o.text.toLowerCase() === want) ?? [...el.options].find((o) => o.text.toLowerCase().includes(want));
  if (!found) return false;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(el, found.value);
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

const labelOf = (el: HTMLElement) => (el.getAttribute("aria-label") || el.innerText || "").replace(/\s+/g, " ").trim();

/** Shows the control he's about to use: it scrolls into view and lights up. */
async function point(el: HTMLElement, ref: string) {
  const r = el.getBoundingClientRect();
  if (r.top < 80 || r.bottom > innerHeight - 120) {
    el.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
    await wait(still() ? 60 : 420);
  }
  spotlight(`[data-cc-ref="${ref}"]`, 900);
  await wait(still() ? 80 : 380);
}

/** Waits for a new page to arrive and settle after going somewhere. */
async function arrived(from: string) {
  const end = Date.now() + 6000;
  while (Date.now() < end && location.pathname + location.search === from) await wait(100);
  await wait(900);
}

async function carryOut(text: string, plan: Plan, hands: Hands, after: string[], hops: number, confirmed = false): Promise<void> {
  const done: string[] = [...after];
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    if ("go" in step || "back" in step) {
      const from = location.pathname + location.search;
      if ("go" in step) hands.go(step.go);
      else hands.back();
      done.push("go" in step ? `opened ${step.go}` : "went back");
      await arrived(from);
      if (!plan.done && hops < 3) return ask(text, hands, done, hops + 1);
      break;
    }
    if ("scroll" in step) {
      hands.scroll(step.scroll);
      done.push(`scrolled ${step.scroll}`);
      await wait(350);
      continue;
    }
    const ref = "click" in step ? step.click : "fill" in step ? step.fill : step.choose;
    const el = byRef(ref);
    if (!el) continue;
    const label = labelOf(el);
    if ("click" in step && !confirmed && RISKY.test(label)) {
      pending = { text, steps: plan.steps.slice(i), plan, label, after: done, hops };
      hands.signal(`Say yes to ${label.toLowerCase()}.`, "miss");
      hands.say(`Should I ${label.toLowerCase()}? Say yes, or no.`);
      return;
    }
    await point(el, ref);
    if ("click" in step) {
      el.click();
      done.push(`pressed ${label}`);
    } else if ("fill" in step) {
      if (setText(el, step.text)) done.push(`typed into ${label}`);
    } else if (choose(el, step.option)) done.push(`chose ${step.option} in ${label}`);
    // The page reacts (a menu opens, a section unfolds) before the next tap.
    await wait(260);
  }
  if (plan.say) hands.say(plan.say);
  hands.signal(plan.say || (plan.steps.length ? "Done." : "I couldn't do that here."), plan.steps.length ? "ok" : "miss");
}

/** Asks Claude what to do on this page, then does it. */
async function ask(text: string, hands: Hands, after: string[] = [], hops = 0): Promise<void> {
  const page = snapshot();
  let plan: Plan;
  try {
    plan = await api<Plan>("/api/voice/act", jsonRequest("POST", { text, page, after }));
  } catch (cause) {
    hands.signal((cause as Error).message, "miss");
    return;
  }
  if (!plan.steps.length && hops > 0) {
    // Arrived where you wanted to be, with nothing more to do here.
    hands.say(plan.say || "Here we are.");
    hands.signal(plan.say || "Here we are.", "ok");
    return;
  }
  if (!plan.steps.length) {
    hands.say(plan.say || "I'm not sure how to do that here. Try saying it another way.");
    hands.signal(plan.say || "I'm not sure how to do that here.", "miss");
    return;
  }
  await carryOut(text, plan, hands, after, hops);
}

/** What you said, understood in the context of the page and carried out. */
export async function act(text: string, hands: Hands): Promise<void> {
  pending = null;
  hands.signal("On it…", "working");
  await ask(text, hands);
}

/** For tests: forget any question he asked. */
export function resetPending(): void {
  pending = null;
}
