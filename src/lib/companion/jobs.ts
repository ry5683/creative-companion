/**
 * What he's working on, and what he did today: the jobs board's store.
 *
 * A job is one thing you asked for ("make Thursday's post warmer"); its
 * tasks are the steps he took for it ("Opened the Smith wedding", "Rewrote
 * the caption"). While any job runs he turns into a small board
 * (components/companion/JobsBoard.tsx) that you can open to watch each task
 * fill and tick off. Finished jobs stay on the board under "Done today",
 * each task with Undo where it can be undone, and the list is kept in this
 * browser until the day ends.
 *
 * Undo is a function kept in memory (undos below), so it works until the
 * page reloads; after a reload the tasks are still listed, without Undo.
 * Pure apart from localStorage and window events; browser only.
 */

export type TaskState =
  /** Being done right now: a moving bar. */
  | "running"
  /** Done: a check mark. */
  | "done"
  /** Couldn't be done: a small cross, with why. */
  | "failed"
  /** Waiting for your yes (anything that deletes, posts, sends or pays). */
  | "ask"
  /** Undone from the board. */
  | "undone";

export interface JobTask {
  id: string;
  label: string;
  state: TaskState;
  /** Why it failed, or what the question is. */
  note?: string;
}

export interface Job {
  id: string;
  /** What you asked for, in your words. */
  title: string;
  startedAt: number;
  endedAt?: number;
  tasks: JobTask[];
  /** His last line about it ("Switched to Calm."). */
  summary?: string;
}

export interface BoardState {
  jobs: Job[];
  /** The full board is open. */
  open: boolean;
}

const KEY = "cc-jobs";
const EVENT = "cc-jobs";
/** Keeps the board short: older finished jobs fall off. */
const KEEP = 30;

let jobs: Job[] = [];
let open = false;
let loaded = false;
/** Undo for a task, while this page lives. */
const undos = new Map<string, () => boolean | Promise<boolean>>();
/** Answers for a task waiting on your yes. */
const answers = new Map<string, (yes: boolean) => void>();
let snapshotCache: BoardState = { jobs, open };

const newId = () => Math.random().toString(36).slice(2, 10);
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "[]") as Job[];
    const today = startOfToday();
    // A job that was still running when the page went away didn't finish: say so.
    jobs = (Array.isArray(saved) ? saved : [])
      .filter((j) => j && typeof j.id === "string" && (j.endedAt ?? j.startedAt) >= today)
      .map((j) =>
        j.endedAt
          ? j
          : {
              ...j,
              endedAt: Date.now(),
              tasks: j.tasks.map((t) => (t.state === "running" || t.state === "ask" ? { ...t, state: "failed" as const, note: "Stopped when the page closed." } : t)),
            },
      );
  } catch {
    jobs = [];
  }
  snapshotCache = { jobs, open };
}

function changed() {
  jobs = [...jobs];
  snapshotCache = { jobs, open };
  try {
    localStorage.setItem(KEY, JSON.stringify(jobs.filter((j) => j.tasks.length || j.endedAt).slice(0, KEEP)));
  } catch {
    // Without storage the board still works for this page.
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

function update(jobId: string, fn: (job: Job) => Job) {
  jobs = jobs.map((j) => (j.id === jobId ? fn(j) : j));
  changed();
}

/** Starts a job and returns its id. Newest first. */
export function startJob(title: string): string {
  load();
  const id = newId();
  jobs = [{ id, title: title.trim().slice(0, 140) || "Something you asked", startedAt: Date.now(), tasks: [] }, ...jobs].slice(0, KEEP);
  changed();
  return id;
}

/** Adds a step to a job. With `undo`, the board offers Undo once it's done. */
export function addTask(jobId: string, label: string, options: { state?: TaskState; undo?: () => boolean | Promise<boolean> } = {}): string {
  const id = newId();
  if (options.undo) undos.set(id, options.undo);
  update(jobId, (j) => ({ ...j, tasks: [...j.tasks, { id, label: label.slice(0, 120), state: options.state ?? "running" }] }));
  return id;
}

export function setTask(jobId: string, taskId: string, patch: Partial<Pick<JobTask, "label" | "state" | "note">>): void {
  update(jobId, (j) => ({ ...j, tasks: j.tasks.map((t) => (t.id === taskId ? { ...t, ...patch } : t)) }));
}

/**
 * A step that needs your yes: the board shows Yes and No on it, and
 * `answer` is called with what you picked (the voice bar's yes or no
 * settles it too, through answerTask).
 */
export function askTask(jobId: string, label: string, question: string, answer: (yes: boolean) => void): string {
  const id = addTask(jobId, label, { state: "ask" });
  setTask(jobId, id, { note: question });
  answers.set(id, answer);
  return id;
}

/** Your Yes or No on a waiting step. */
export function answerTask(jobId: string, taskId: string, yes: boolean): void {
  const answer = answers.get(taskId);
  answers.delete(taskId);
  setTask(jobId, taskId, yes ? { state: "running", note: undefined } : { state: "failed", note: "You said no, so I left it." });
  answer?.(yes);
}

/** Forgets any open question (a new request came in): its step says it was left. */
export function dropQuestions(): void {
  if (!answers.size) return;
  for (const job of jobs) {
    for (const task of job.tasks) {
      if (task.state === "ask" && answers.has(task.id)) {
        answers.delete(task.id);
        setTask(job.id, task.id, { state: "failed", note: "Left when you asked for something else." });
      }
    }
  }
}

/** Ends a job: anything still running is marked done (or failed, with `failed`). */
export function endJob(jobId: string, summary?: string, failed = false): void {
  update(jobId, (j) => ({
    ...j,
    endedAt: Date.now(),
    summary: summary?.slice(0, 160),
    tasks: j.tasks.map((t) => (t.state === "running" ? { ...t, state: failed ? "failed" : "done" } : t)),
  }));
}

/** Whether a task can still be undone from here. */
export function canUndo(task: JobTask): boolean {
  return task.state === "done" && undos.has(task.id);
}

/** Undoes one step. False when it couldn't be (the page it was on is gone). */
export async function undoTask(jobId: string, taskId: string): Promise<boolean> {
  const undo = undos.get(taskId);
  if (!undo) return false;
  let ok = false;
  try {
    ok = await undo();
  } catch {
    ok = false;
  }
  if (ok) {
    undos.delete(taskId);
    setTask(jobId, taskId, { state: "undone" });
  } else setTask(jobId, taskId, { note: "Couldn't undo this from here." });
  return ok;
}

/** Undoes every step of a job that can be, newest first. */
export async function undoJob(jobId: string): Promise<void> {
  const job = jobs.find((j) => j.id === jobId);
  if (!job) return;
  for (const task of [...job.tasks].reverse()) if (canUndo(task)) await undoTask(jobId, task.id);
}

export function openBoard(): void {
  load();
  open = true;
  changed();
}

export function closeBoard(): void {
  open = false;
  changed();
}

/** Clears the finished jobs from the board (what's running stays). */
export function clearDone(): void {
  jobs = jobs.filter((j) => !j.endedAt);
  changed();
}

export function running(job: Job): boolean {
  return !job.endedAt;
}

/** For useSyncExternalStore. */
export function subscribeJobs(listener: () => void): () => void {
  load();
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

export function boardNow(): BoardState {
  load();
  return snapshotCache;
}

const EMPTY: BoardState = { jobs: [], open: false };
export function boardOnServer(): BoardState {
  return EMPTY;
}

/** For tests: start empty. */
export function resetJobs(): void {
  jobs = [];
  open = false;
  loaded = true;
  undos.clear();
  answers.clear();
  snapshotCache = { jobs, open };
}
