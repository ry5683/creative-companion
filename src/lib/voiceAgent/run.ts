import { api, jsonRequest } from "../client";
import { spotlight } from "../companion/tips";
import { addTask, askTask, boardNow, dropQuestions, endJob, setTask, startJob } from "../companion/jobs";
import { APP_PAGES, RISKY, isNo, isYes, shootStep, type Plan, type Step } from "./plan";
import type { OutputKind, Project } from "../types";
import { MAX_BULK_CHANGES, reversed, type BulkChange } from "../bulkEdit";
import { reviewBulk } from "../companion/bulkReview";
import { byRef, snapshot } from "./snapshot";
import { fillTheWeek } from "./fillWeekJob";
import { reduceMotion } from "@/lib/access";
import { featureOnNow } from "@/lib/useFeatures";
import { MAX_FEEDBACK_CHARS } from "@/lib/feedback";

/**
 * Carries out what you asked for, the way you'd do it by hand: each control
 * he uses scrolls into view and lights up for a moment, then he taps it or
 * types into it. Anything that deletes, signs out, publishes, sends or pays
 * waits for a spoken (or typed) yes. Going to another page plans the rest
 * there, up to a few pages deep. Browser only.
 *
 * Each request is a job on his jobs board (lib/companion/jobs.ts): every
 * step he takes is listed as he takes it, ticked off when done, and can be
 * undone from the board where that makes sense (text he typed, a switch he
 * flipped, a choice he picked). A step waiting for your yes shows Yes and
 * No on the board too.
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

/** A plan waiting on your yes, with what's left of it, and its step on the board. */
let pending: {
  text: string;
  steps: Step[];
  plan: Plan;
  label: string;
  after: string[];
  hops: number;
  job: string;
  task: string;
  /** Not something to do on the page: what you said, offered to the team as feedback. */
  feedback?: boolean;
} | null = null;
/** The job on the board that what he's doing belongs to. */
let job = "";

/** Your yes or no, said in the bar or tapped on the board. */
async function settle(yes: boolean, hands: Hands, fromBoard: boolean): Promise<void> {
  const was = pending;
  if (!was) return;
  pending = null;
  // A tap on the board has already marked the step itself.
  if (!fromBoard) setTask(was.job, was.task, yes ? { state: "done", note: undefined } : { state: "failed", note: "You said no, so I left it." });
  else if (yes) setTask(was.job, was.task, { state: "done" });
  if (yes && was.feedback) {
    await sendFeedback(was.text, was.job, was.task, hands);
    return;
  }
  if (yes) {
    job = was.job;
    await carryOut(was.text, { ...was.plan, steps: was.steps }, hands, was.after, was.hops, true);
    return;
  }
  hands.say("Okay, I left it.");
  hands.signal("Left it.", "ok");
  endJob(was.job, "Left it.");
}

/** Sends what you said to the team, the same way the Feedback box does, with the page you're on. */
async function sendFeedback(text: string, jobId: string, task: string, hands: Hands): Promise<void> {
  try {
    await api("/api/feedback", jsonRequest("POST", { message: text.slice(0, MAX_FEEDBACK_CHARS), page: window.location.pathname }));
    setTask(jobId, task, { state: "done", label: "Sent as feedback" });
    hands.say("Sent. Thank you, the team reads every note.");
    hands.signal("Sent as feedback.", "ok");
    endJob(jobId, "Sent as feedback.");
  } catch (cause) {
    setTask(jobId, task, { state: "failed", note: (cause as Error).message });
    hands.signal((cause as Error).message, "miss");
    endJob(jobId, (cause as Error).message, true);
  }
}

/** Words that sound like a note for the team: lost, stuck, broken, a wish or an idea. */
export const NOTE_FOR_TEAM =
  /\b(confus\w*|lost|stuck|can'?t find|cannot find|broken|bug|crash\w*|doesn'?t work|isn'?t working|not working|wish|(it|this|you|app) should|would be (nice|great|better)|idea|suggest\w*|annoy\w*|hate|frustrat\w*|feedback|hard to)\b/i;

/**
 * Nothing on the page matches what you said ("this is confusing", "I can't
 * find my calendar"): rather than lose your words, he offers to send them
 * to the team as feedback. Yes (said, typed or tapped on the board) sends
 * them; anything else lets them go. Only once notes can reach the team.
 */
function offerFeedback(text: string, plan: Plan, hands: Hands): boolean {
  if (!featureOnNow("feedback") || text.trim().split(/\s+/).length < 3) return false;
  // He answered a question ("what does Approve do?"): only offer when what you said sounds like a note for the team.
  if (plan.say && !NOTE_FOR_TEAM.test(text)) return false;
  const question = "Send what you said to the team as feedback?";
  const jobId = job;
  const task = askTask(jobId, "Send as feedback", question, (yes) => void settle(yes, hands, true));
  pending = { text: text.trim(), steps: [], plan, label: "Send as feedback", after: [], hops: 0, job: jobId, task, feedback: true };
  hands.say(`${plan.say ? `${plan.say} ` : "I can't do that one here. "}I can send what you said to the team as feedback, though. Send it? Say yes, or no.`);
  hands.signal("Say yes to send as feedback.", "miss");
  return true;
}

/** A yes or no to the question he just asked. True when it was one (and was handled). */
export async function answerPending(text: string, hands: Hands): Promise<boolean> {
  if (!pending) return false;
  if (isYes(text)) {
    await settle(true, hands, false);
    return true;
  }
  if (isNo(text)) {
    await settle(false, hands, false);
    return true;
  }
  // Something else entirely: the question lapses and this is a new request.
  endJob(pending.job, "Left the question.", true);
  setTask(pending.job, pending.task, { state: "failed", note: "Left when you asked for something else." });
  pending = null;
  return false;
}

/** Where a path goes, in words ("Settings", "a shoot"). */
function pageName(path: string): string {
  const bare = path.split(/[?#]/)[0];
  return APP_PAGES.find((p) => p.path === bare)?.name ?? (bare.startsWith("/projects/") ? "the shoot" : bare);
}

/** What each post is called on the board. */
const POST_NAME: Record<OutputKind, string> = { carousel: "social post", blog: "blog post", reel: "TikTok" };

const COULDNT = { Writing: "write", Approving: "approve", Planning: "plan" } as const;

/** You asked for a fresh version of something already written. */
const SAID_AGAIN = /\b(re-?write|redo|again|fresh|new (one|version)|start over)\b/i;

/** You said to approve (he never approves on his own). */
const SAID_APPROVE = /\bapprov/i;

/**
 * Works on a shoot directly, through the app's own API, so the same checks,
 * limits and plans apply as when you press the buttons yourself. Each post
 * is its own step on the board, with a moving bar while it's written.
 * Returns what was done, for the next plan.
 */
async function onShoot(step: Extract<Step, { write: string } | { approve: string } | { week: string }>, said: string): Promise<string> {
  const id = "write" in step ? step.write : "approve" in step ? step.approve : step.week;
  const load = async () => (await api<{ project: Project }>(`/api/projects/${id}`)).project;
  let project: Project;
  try {
    project = await load();
  } catch (cause) {
    addTask(job, "Finding the shoot", { state: "failed" });
    return `couldn't open the shoot: ${(cause as Error).message}`;
  }
  const name = project.name;
  // "Writing X" becomes "Couldn't write X", with the app's own reason ("Add at least one photo first.").
  const failed = (task: string, cause: unknown) => {
    const label = boardNow().jobs.find((j) => j.id === job)?.tasks.find((t) => t.id === task)?.label ?? "";
    const verb = /^(Writing|Approving|Planning) /.exec(label)?.[1] as keyof typeof COULDNT | undefined;
    const couldnt = verb ? `Couldn't ${COULDNT[verb]} ${label.slice(verb.length + 1)}` : label;
    setTask(job, task, { state: "failed", label: couldnt, note: (cause as Error).message });
  };

  if ("write" in step) {
    const wrote: string[] = [];
    // Posts are written from the shoot's story, so it comes first.
    if (!project.narrative?.text.trim()) {
      const task = addTask(job, `Writing the story of ${name}`);
      try {
        project = (await api<{ project: Project }>(`/api/projects/${id}/generate`, jsonRequest("POST", { kind: "narrative" }))).project;
        setTask(job, task, { state: "done", label: `Wrote the story of ${name}` });
      } catch (cause) {
        failed(task, cause);
        return `couldn't write ${name}'s story`;
      }
    }
    for (const kind of step.kinds) {
      const existing = project[kind];
      // A post that's already written stays as it is unless you asked for a fresh one,
      // so nothing is written twice by accident (and your credits aren't spent on it).
      if (existing?.approved || (existing && !SAID_AGAIN.test(said))) {
        addTask(job, `${name}'s ${POST_NAME[kind]} was already written`, { state: "done" });
        continue;
      }
      const task = addTask(job, `Writing ${name}'s ${POST_NAME[kind]}`);
      try {
        project = (await api<{ project: Project }>(`/api/projects/${id}/generate`, jsonRequest("POST", { kind }))).project;
        setTask(job, task, { state: "done", label: `Wrote ${name}'s ${POST_NAME[kind]}` });
        wrote.push(POST_NAME[kind]);
      } catch (cause) {
        // Your own edits are never written over.
        if ((cause as { code?: string }).code === "DRAFT_HAS_EDITS") setTask(job, task, { state: "done", label: `Kept your edits on ${name}'s ${POST_NAME[kind]}` });
        else failed(task, cause);
      }
    }
    return `wrote ${wrote.join(", ") || "nothing new"} for ${name}`;
  }

  if ("approve" in step) {
    // Approving is yours to ask for: never on a guess.
    if (!SAID_APPROVE.test(said)) return `didn't approve ${name}'s posts (you didn't say approve)`;
    const approved: string[] = [];
    for (const kind of step.kinds) {
      if (!project[kind]) {
        addTask(job, `${name}'s ${POST_NAME[kind]} isn't written yet`, { state: "failed" });
        continue;
      }
      if (project[kind]?.approved) continue;
      const task = addTask(job, `Approving ${name}'s ${POST_NAME[kind]}`, {
        undo: async () => {
          await api(`/api/projects/${id}`, jsonRequest("PATCH", { [kind]: { approved: false } }));
          return true;
        },
      });
      try {
        await api(`/api/projects/${id}`, jsonRequest("PATCH", { [kind]: { approved: true } }));
        setTask(job, task, { state: "done", label: `Approved ${name}'s ${POST_NAME[kind]}` });
        approved.push(POST_NAME[kind]);
      } catch (cause) {
        failed(task, cause);
      }
    }
    return `approved ${approved.join(", ") || "nothing"} for ${name}`;
  }

  // A week of posts. Undo takes the plan away again, if there wasn't one before.
  const hadPlan = Boolean(project.weekPlan);
  const task = addTask(job, `Planning a week of posts from ${name}`, {
    undo: hadPlan
      ? undefined
      : async () => {
          await api(`/api/projects/${id}/week`, { method: "DELETE" });
          return true;
        },
  });
  try {
    await api(`/api/projects/${id}/week`, jsonRequest("POST", { startsOn: step.startsOn }));
    setTask(job, task, { state: "done", label: `Planned a week of posts from ${name}` });
    return `planned a week from ${step.startsOn} for ${name}`;
  } catch (cause) {
    failed(task, cause);
    return `couldn't plan ${name}'s week`;
  }
}

/** A control that flips on and off: pressing it again undoes it. */
function flips(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement && el.type === "checkbox") return true;
  return el.getAttribute("role") === "switch" || el.hasAttribute("aria-pressed") || el.getAttribute("role") === "checkbox";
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

/** Keeps a standing ask (lib/standingAsks.ts), on the board with Undo; Teach me lists it. */
async function remember(step: Extract<Step, { remember: string }>): Promise<string> {
  let id: string | null = null;
  const task = addTask(job, `Remembering: ${step.remember}`, {
    undo: async () => {
      if (!id) return false;
      await api(`/api/standing?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      return true;
    },
  });
  try {
    const { ask } = await api<{ ask: { id: string } }>("/api/standing", jsonRequest("POST", { text: step.remember, make: step.make, match: step.match }));
    id = ask.id;
    setTask(job, task, { state: "done", label: `Remembered: ${step.remember}` });
    return `remembered "${step.remember}" (see Teach me)`;
  } catch (cause) {
    setTask(job, task, { state: "failed", note: (cause as Error).message });
    return "couldn't remember that";
  }
}

/**
 * A bulk edit (lib/bulkEdit.ts): he works out every change, you see them as
 * a before/after list (components/BulkReview.tsx), and only the ones you
 * keep are saved, on the board with Undo.
 */
async function bulkEdit(step: Extract<Step, { swap: string } | { rewrite: string }>, hands: Hands): Promise<string> {
  const title = "swap" in step ? `Swap ${step.swap} for ${step.with || "nothing"}` : `Rewrite captions: ${step.rewrite}`;
  const task = addTask(job, "swap" in step ? `Finding ${step.swap}` : "Rewriting the captions");
  let preview: { changes?: BulkChange[]; tooMany?: number };
  try {
    preview = await api("/api/bulk", jsonRequest("POST", { action: "preview", ...("swap" in step ? { find: step.swap, replace: step.with } : { rewrite: step.rewrite }), shoots: step.shoots }));
  } catch (cause) {
    setTask(job, task, { state: "failed", note: (cause as Error).message });
    return "couldn't work out the changes";
  }
  if (preview.tooMany) {
    // More than one go should change: ask to narrow it down instead.
    setTask(job, task, { state: "failed", label: `That's ${preview.tooMany} posts`, note: `I change up to ${MAX_BULK_CHANGES} at once. Name the shoots, or say "this week".` });
    hands.say(`That would change ${preview.tooMany} posts. Which shoots should I start with?`);
    return `stopped: ${preview.tooMany} posts is too many at once`;
  }
  const changes = preview.changes ?? [];
  if (changes.length === 0) {
    setTask(job, task, { state: "done", label: "swap" in step ? `No ${step.swap} anywhere` : "Nothing to change" });
    return "nothing to change";
  }
  setTask(job, task, { state: "done", label: `Found ${changes.length} ${changes.length === 1 ? "change" : "changes"}` });
  // Running, not "ask": the list itself has Keep and Don't change.
  const ask = addTask(job, "Waiting for you to check the list");
  const kept = await reviewBulk(changes, title);
  if (!kept) {
    setTask(job, ask, { state: "done", label: "You kept things as they were" });
    return "you didn't keep the changes";
  }
  try {
    const { saved } = await api<{ saved: BulkChange[] }>("/api/bulk", jsonRequest("POST", { action: "apply", changes: kept }));
    setTask(job, ask, { state: "done", label: `Changed ${saved.length} ${saved.length === 1 ? "post" : "posts"}` });
    addTask(job, `Kept your ${saved.length === 1 ? "change" : "changes"}`, {
      state: "done",
      undo: async () => {
        await api("/api/bulk", jsonRequest("POST", { action: "apply", changes: reversed(saved) }));
        return true;
      },
    });
    // The top bar's count and any open lists refresh (components/NavTabs.tsx's SHOOTS_CHANGED).
    window.dispatchEvent(new Event("cc-shoots-changed"));
    return `changed ${saved.length} posts`;
  } catch (cause) {
    setTask(job, ask, { state: "failed", note: (cause as Error).message });
    return "couldn't save the changes";
  }
}

async function carryOut(text: string, plan: Plan, hands: Hands, after: string[], hops: number, confirmed = false): Promise<void> {
  const done: string[] = [...after];
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    if ("go" in step || "back" in step) {
      const from = location.pathname + location.search;
      const task = addTask(job, "go" in step ? `Opening ${pageName(step.go)}` : "Going back");
      if ("go" in step) hands.go(step.go);
      else hands.back();
      done.push("go" in step ? `opened ${step.go}` : "went back");
      setTask(job, task, { state: "done", label: "go" in step ? `Opened ${pageName(step.go)}` : "Went back" });
      await arrived(from);
      if (!plan.done && hops < 3) return ask(text, hands, done, hops + 1);
      break;
    }
    if (shootStep(step)) {
      done.push(await onShoot(step, text));
      continue;
    }
    if ("fillWeek" in step) {
      done.push(await fillTheWeek(job, step.fillWeek, hands.say));
      continue;
    }
    if ("remember" in step) {
      done.push(await remember(step));
      continue;
    }
    if ("swap" in step || "rewrite" in step) {
      done.push(await bulkEdit(step, hands));
      continue;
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
      const question = `Should I ${label.toLowerCase()}?`;
      const jobId = job;
      const task = askTask(jobId, `Press ${label}`, question, (yes) => void settle(yes, hands, true));
      pending = { text, steps: plan.steps.slice(i), plan, label, after: done, hops, job: jobId, task };
      hands.signal(`Say yes to ${label.toLowerCase()}.`, "miss");
      hands.say(`${question} Say yes, or no.`);
      return;
    }
    // Already said yes to this one (its step is on the board): carry on.
    if ("click" in step && confirmed && RISKY.test(label)) confirmed = false;
    await point(el, ref);
    if ("click" in step) {
      const undo = flips(el) ? () => (el.isConnected ? (el.click(), true) : false) : undefined;
      const task = addTask(job, `Pressed ${label}`, { undo });
      el.click();
      done.push(`pressed ${label}`);
      setTask(job, task, { state: "done" });
    } else if ("fill" in step) {
      const before = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? "");
      const task = addTask(job, `Typing into ${label || "a box"}`, { undo: () => el.isConnected && setText(el, before) });
      if (setText(el, step.text)) {
        done.push(`typed into ${label}`);
        setTask(job, task, { state: "done", label: `Typed into ${label || "a box"}` });
      } else setTask(job, task, { state: "failed", note: "That box wouldn't take text." });
    } else {
      const before = el instanceof HTMLSelectElement ? el.value : "";
      const task = addTask(job, `Choosing ${step.option}`, {
        undo: () => {
          if (!el.isConnected || !(el instanceof HTMLSelectElement)) return false;
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(el, before);
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        },
      });
      if (choose(el, step.option)) {
        done.push(`chose ${step.option} in ${label}`);
        setTask(job, task, { state: "done", label: `Chose ${step.option}${label ? ` in ${label}` : ""}` });
      } else setTask(job, task, { state: "failed", note: `There's no ${step.option} to pick.` });
    }
    // The page reacts (a menu opens, a section unfolds) before the next tap.
    await wait(260);
  }
  if (plan.say) hands.say(plan.say);
  hands.signal(plan.say || (plan.steps.length ? "Done." : "I couldn't do that here."), plan.steps.length ? "ok" : "miss");
  endJob(job, plan.say || (plan.steps.length ? "Done." : "I couldn't do that here."), !plan.steps.length);
}

/** Asks Claude what to do on this page, then does it. */
async function ask(text: string, hands: Hands, after: string[] = [], hops = 0): Promise<void> {
  const page = snapshot();
  let plan: Plan;
  try {
    // Today as you see it, so "this week" starts on your calendar's day.
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    plan = await api<Plan>("/api/voice/act", jsonRequest("POST", { text, page, after, today }));
  } catch (cause) {
    hands.signal((cause as Error).message, "miss");
    endJob(job, (cause as Error).message, true);
    return;
  }
  if (!plan.steps.length && hops > 0) {
    // Arrived where you wanted to be, with nothing more to do here.
    hands.say(plan.say || "Here we are.");
    hands.signal(plan.say || "Here we are.", "ok");
    endJob(job, plan.say || "Here we are.");
    return;
  }
  if (!plan.steps.length) {
    if (offerFeedback(text, plan, hands)) return;
    hands.say(plan.say || "I'm not sure how to do that here. Try saying it another way.");
    hands.signal(plan.say || "I'm not sure how to do that here.", "miss");
    endJob(job, plan.say || "I'm not sure how to do that here.", true);
    return;
  }
  await carryOut(text, plan, hands, after, hops);
}

/** What you said, understood in the context of the page and carried out. */
export async function act(text: string, hands: Hands): Promise<void> {
  if (pending) {
    setTask(pending.job, pending.task, { state: "failed", note: "Left when you asked for something else." });
    endJob(pending.job, "Left the question.", true);
  }
  pending = null;
  dropQuestions();
  job = startJob(text);
  hands.signal("On it…", "working");
  await ask(text, hands);
}

/** For tests: forget any question he asked. */
export function resetPending(): void {
  pending = null;
}
