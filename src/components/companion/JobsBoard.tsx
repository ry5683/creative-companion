"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { LESS_FADE_MS, reduceMotion } from "@/lib/access";
import {
  answerTask,
  boardNow,
  boardOnServer,
  canUndo,
  clearDone,
  closeBoard,
  openBoard,
  running,
  subscribeJobs,
  undoJob,
  undoTask,
  type Job,
  type JobTask,
} from "@/lib/companion/jobs";
import { eyeColorFor } from "@/lib/companion/face";
import { shownMode } from "@/lib/companion/store";
import { CheckIcon, ChevronLeftIcon, CloseIcon, UndoIcon } from "../icons";

/**
 * He turns into a board while he works.
 *
 * Whenever he's doing something you asked (lib/companion/jobs.ts), he
 * stretches out of his square into a small rounded board above the bar,
 * eyes and all, showing what he's on. Tap it and the board opens: every
 * task with a moving bar while it runs and a check when it's done, Yes and
 * No on anything waiting for you, and "Done today" with Undo. Back, Esc or
 * (on a phone) a swipe down closes it. When he's finished the board shrinks
 * back into his square.
 *
 * On a phone the open board fills the screen; on a computer it's a tall
 * panel at the side, so you can still watch him tap through the page.
 * With Less motion it fades instead of stretching.
 */

/** How long the small board stays after the last job ends. */
const LINGER_MS = 4000;
/** A job this quick (one tap) doesn't need the board at all. */
const SHOW_AFTER_MS = 700;

const useBoard = () => useSyncExternalStore(subscribeJobs, boardNow, boardOnServer);

/** Where he is right now: his square in Lively, the bar's mark otherwise. */
function hisRect(): DOMRect | null {
  const lively = shownMode() === "lively" ? document.querySelector<HTMLElement>(".cc-lively-hit") : null;
  const el = lively ?? document.querySelector<HTMLElement>(".cc-voice-mark");
  const r = el?.getBoundingClientRect();
  return r && r.width > 0 ? r : null;
}

/** Stretches `el` out of `from` (or back into it), as if he grew into it. */
function morph(el: HTMLElement, from: DOMRect | null, back = false): Animation | null {
  if (typeof el.animate !== "function") return null;
  const to = el.getBoundingClientRect();
  if (reduceMotion() || !from || to.width < 1) {
    return el.animate([{ opacity: back ? 1 : 0 }, { opacity: back ? 0 : 1 }], { duration: 200, fill: "forwards" });
  }
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  const square = [
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: "30%", opacity: 0.6 },
    { transform: `translate(${dx * 0.15}px, ${dy * 0.15}px) scale(1.04, 0.96)`, borderRadius: "18px", opacity: 1, offset: 0.7 },
    { transform: "none", borderRadius: "16px", opacity: 1 },
  ];
  return el.animate(back ? [...square].reverse().map((k, i) => ({ ...k, offset: i === 1 ? 0.3 : undefined })) : square, {
    duration: back ? 380 : 520,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    fill: "forwards",
  });
}

/** His eyes, drawn small on the board. */
function Eyes({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 24 12" className="cc-board-eyes" aria-hidden>
      <rect x="4" y="1" width="5" height="10" rx="2.5" fill={color} />
      <rect x="15" y="1" width="5" height="10" rx="2.5" fill={color} />
    </svg>
  );
}

/** The time, ticking while `on` or until `until` (ms), so the small board knows when to come and go. */
function useNow(on: boolean, until: number): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(() => {
      tick();
      if (!on && Date.now() > until) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [on, until]);
  return now;
}

export function JobsBoard() {
  const { jobs, open } = useBoard();
  // For testing by hand: localStorage cc-debug = 1 puts the store on window.__jobs.
  useEffect(() => {
    try {
      if (localStorage.getItem("cc-debug")) void import("@/lib/companion/jobs").then((m) => ((window as unknown as { __jobs?: unknown }).__jobs = m));
    } catch {
      // No storage, no hook.
    }
  }, []);
  const active = jobs.filter(running);
  const lastEnd = Math.max(0, ...jobs.map((j) => j.endedAt ?? 0));
  const now = useNow(active.length > 0, lastEnd + LINGER_MS + 500);
  // The small board: while he works (after a moment), and a little after.
  const busy = now > 0 && active.some((j) => now - j.startedAt > SHOW_AFTER_MS || j.tasks.length > 1 || j.tasks.some((t) => t.state === "ask"));
  const lingering = now > 0 && !active.length && now - lastEnd < LINGER_MS && jobs.some((j) => j.endedAt === lastEnd && j.tasks.length > 1);
  const showMini = !open && (busy || lingering);

  // He's the board now: his square steps out while it shows.
  const boarded = showMini || open;
  useEffect(() => {
    if (!boarded) return;
    document.documentElement.setAttribute("data-cc-board", "");
    return () => document.documentElement.removeAttribute("data-cc-board");
  }, [boarded]);

  if (typeof document === "undefined" || !boarded) return null;
  // His eyes switch to whichever color reads on his color (as on him).
  const eyeColor = eyeColorFor(getComputedStyle(document.documentElement).getPropertyValue("--comp"));
  return createPortal(
    <>
      {showMini && <MiniBoard jobs={active.length ? active : jobs.slice(0, 1)} eyeColor={eyeColor} />}
      {open && <FullBoard jobs={jobs} eyeColor={eyeColor} />}
    </>,
    document.body,
  );
}

function MiniBoard({ jobs, eyeColor }: { jobs: Job[]; eyeColor: string }) {
  const el = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return;
    morph(node, hisRect());
    // Going away: shrink back into his square, from a copy (React removes the real one).
    return () => {
      const ghost = node.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("id");
      ghost.setAttribute("aria-hidden", "true");
      ghost.style.pointerEvents = "none";
      document.body.appendChild(ghost);
      const anim = morph(ghost, hisRect(), true);
      if (anim) anim.onfinish = () => ghost.remove();
      else ghost.remove();
    };
  }, []);
  const tasks = jobs.flatMap((j) => j.tasks);
  const doneCount = tasks.filter((t) => t.state === "done").length;
  const asking = tasks.find((t) => t.state === "ask");
  const allDone = jobs.every((j) => j.endedAt);
  const line = asking ? asking.note || "Waiting for your yes" : allDone ? (jobs[0]?.summary ?? "Done.") : (tasks.at(-1)?.label ?? jobs[0]?.title ?? "On it…");
  const progress = tasks.length ? doneCount / tasks.length : 0;
  return (
    <button ref={el} type="button" className="cc-board-mini" onClick={openBoard} aria-label={`What I'm doing: ${line}. Open the board.`} data-asking={asking ? "" : undefined}>
      <Eyes color={eyeColor} />
      <span className="cc-board-mini-text" style={{ color: eyeColor }}>
        <span className="cc-board-mini-line">{line}</span>
        <span className="cc-board-mini-bar" data-done={allDone ? "" : undefined}>
          <span style={{ width: `${Math.round((allDone ? 1 : Math.max(0.08, progress)) * 100)}%` }} />
        </span>
      </span>
      {allDone && <CheckIcon className="h-4 w-4 shrink-0" />}
    </button>
  );
}

function FullBoard({ jobs, eyeColor }: { jobs: Job[]; eyeColor: string }) {
  const panel = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ y: number; id: number } | null>(null);
  const [closing, setClosing] = useState(false);
  const active = jobs.filter(running);
  const done = jobs.filter((j) => !running(j));

  const close = () => {
    if (closing) return;
    setClosing(true);
    const node = panel.current;
    // Less motion: it still fades, just without sliding.
    const still = reduceMotion();
    const away = still ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(24px) scale(0.98)" }];
    const anim = node && typeof node.animate === "function" ? node.animate(away, { duration: still ? LESS_FADE_MS : 220, easing: "ease-in", fill: "forwards" }) : null;
    if (anim) anim.onfinish = () => closeBoard();
    else closeBoard();
  };

  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return;
    morph(node, document.querySelector(".cc-board-mini")?.getBoundingClientRect() ?? hisRect());
    const was = document.activeElement as HTMLElement | null;
    back.current?.focus({ preventScroll: true });
    return () => was?.focus?.({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <div className="cc-board-scrim" style={{ ["--cc-on-comp" as string]: eyeColor }} onClick={(event) => event.target === event.currentTarget && close()}>
      <div ref={panel} className="cc-board" role="dialog" aria-modal="true" aria-label="What I'm doing">
        <div
          className="cc-board-head"
          // A phone: swipe the top down to close it.
          onPointerDown={(event) => {
            if (event.pointerType === "touch") drag.current = { y: event.clientY, id: event.pointerId };
          }}
          onPointerMove={(event) => {
            const d = drag.current;
            if (!d || d.id !== event.pointerId || !panel.current) return;
            const dy = Math.max(0, event.clientY - d.y);
            panel.current.style.transform = `translateY(${dy}px)`;
            if (dy > 90) {
              drag.current = null;
              close();
            }
          }}
          onPointerUp={() => {
            drag.current = null;
            if (panel.current && !closing) panel.current.style.transform = "";
          }}
        >
          <button ref={back} type="button" onClick={close} className="cc-board-back" aria-label="Back">
            <ChevronLeftIcon className="h-5 w-5" />
            <span>Back</span>
          </button>
          <span className="cc-board-face" aria-hidden>
            <Eyes color={eyeColor} />
          </span>
          <h2 className="cc-board-title">What I&rsquo;m doing</h2>
        </div>

        <div className="cc-board-body">
          {active.length > 0 && (
            <section aria-label="Working on">
              <h3 className="cc-board-section">Working on</h3>
              {active.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </section>
          )}
          <section aria-label="Done today">
            <h3 className="cc-board-section">Done today</h3>
            {done.length === 0 ? (
              <p className="cc-board-empty">Nothing yet today. Ask me for something in the bar and you&rsquo;ll see me work on it here.</p>
            ) : (
              done.map((job) => <JobCard key={job.id} job={job} />)
            )}
            {done.length > 0 && (
              <button type="button" className="cc-board-clear" onClick={clearDone}>
                Clear the list
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function JobCard({ job }: { job: Job }) {
  const undoable = job.tasks.filter(canUndo).length;
  return (
    <article className="cc-board-job cc-rise">
      <header className="cc-board-job-head">
        <p className="cc-board-job-title">&ldquo;{job.title}&rdquo;</p>
        <span className="cc-board-job-time">{time(job.startedAt)}</span>
      </header>
      {job.tasks.length === 0 && !job.endedAt && <TaskRow jobId={job.id} task={{ id: "-", label: "Working out what to do", state: "running" }} />}
      <ul className="cc-board-tasks">
        {job.tasks.map((task) => (
          <TaskRow key={task.id} jobId={job.id} task={task} />
        ))}
      </ul>
      {job.endedAt && job.summary && <p className="cc-board-summary">{job.summary}</p>}
      {job.endedAt && undoable > 1 && (
        <button type="button" className="cc-board-undo-all" onClick={() => void undoJob(job.id)}>
          <UndoIcon className="h-4 w-4" /> Undo all of this
        </button>
      )}
    </article>
  );
}

function TaskRow({ jobId, task }: { jobId: string; task: JobTask }) {
  return (
    <li className="cc-board-task" data-state={task.state}>
      <span className="cc-board-task-mark" aria-hidden>
        {task.state === "done" ? <CheckIcon className="h-4 w-4" /> : task.state === "failed" ? <CloseIcon className="h-3.5 w-3.5" /> : task.state === "undone" ? <UndoIcon className="h-3.5 w-3.5" /> : null}
      </span>
      <span className="cc-board-task-text">
        <span className="cc-board-task-label">
          {task.label}
          <span className="sr-only">
            {task.state === "running" ? ", in progress" : task.state === "done" ? ", done" : task.state === "failed" ? ", not done" : task.state === "undone" ? ", undone" : ", waiting for you"}
          </span>
        </span>
        {task.state === "running" && <span className="cc-board-task-bar" aria-hidden />}
        {task.note && <span className="cc-board-task-note">{task.note}</span>}
        {task.state === "ask" && (
          <span className="cc-actions mt-2">
            <button type="button" className="cc-board-no" onClick={() => answerTask(jobId, task.id, false)}>
              No
            </button>
            <button type="button" className="cc-board-yes" onClick={() => answerTask(jobId, task.id, true)}>
              Yes, do it
            </button>
          </span>
        )}
      </span>
      {canUndo(task) && (
        <button type="button" className="cc-board-undo" onClick={() => void undoTask(jobId, task.id)} aria-label={`Undo: ${task.label}`}>
          <UndoIcon className="h-4 w-4" />
          <span>Undo</span>
        </button>
      )}
    </li>
  );
}
