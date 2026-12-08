import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const ls = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
vi.stubGlobal("localStorage", ls);
vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage: ls }));

const jobs = await import("@/lib/companion/jobs");

describe("his jobs board", () => {
  beforeEach(() => {
    store.clear();
    jobs.resetJobs();
  });

  it("lists each step as he takes it, and ticks off what's still running when the job ends", () => {
    const id = jobs.startJob("make him calmer");
    const a = jobs.addTask(id, "Opened Settings", { state: "done" });
    jobs.addTask(id, "Pressing Calm");
    expect(jobs.boardNow().jobs[0].tasks.map((t) => t.state)).toEqual(["done", "running"]);
    jobs.endJob(id, "Switched to Calm.");
    const job = jobs.boardNow().jobs[0];
    expect(job.tasks.map((t) => t.state)).toEqual(["done", "done"]);
    expect(job.summary).toBe("Switched to Calm.");
    expect(jobs.running(job)).toBe(false);
    expect(a).toBeTruthy();
    // Kept in this browser.
    expect(JSON.parse(store.get("cc-jobs") ?? "[]")).toHaveLength(1);
  });

  it("undoes a step that can be undone, once", async () => {
    const id = jobs.startJob("type a caption");
    let text = "new";
    const task = jobs.addTask(id, "Typed into Caption", { undo: () => ((text = "old"), true) });
    jobs.setTask(id, task, { state: "done" });
    const shown = () => jobs.boardNow().jobs[0].tasks[0];
    expect(jobs.canUndo(shown())).toBe(true);
    expect(await jobs.undoTask(id, task)).toBe(true);
    expect(text).toBe("old");
    expect(shown().state).toBe("undone");
    expect(jobs.canUndo(shown())).toBe(false);
  });

  it("says so when a step can't be undone any more", async () => {
    const id = jobs.startJob("x");
    const task = jobs.addTask(id, "Pressed Calm", { undo: () => false });
    jobs.setTask(id, task, { state: "done" });
    expect(await jobs.undoTask(id, task)).toBe(false);
    expect(jobs.boardNow().jobs[0].tasks[0].note).toMatch(/couldn't undo/i);
  });

  it("asks before risky steps, and a yes or no from the board settles it", () => {
    const id = jobs.startJob("delete the test shoot");
    const said: boolean[] = [];
    const task = jobs.askTask(id, "Press Delete shoot", "Should I delete shoot?", (yes) => said.push(yes));
    expect(jobs.boardNow().jobs[0].tasks[0]).toMatchObject({ state: "ask", note: "Should I delete shoot?" });
    jobs.answerTask(id, task, false);
    expect(said).toEqual([false]);
    expect(jobs.boardNow().jobs[0].tasks[0].state).toBe("failed");
  });

  it("drops an open question when you ask for something else", () => {
    const id = jobs.startJob("delete it");
    jobs.askTask(id, "Press Delete", "Should I delete?", () => undefined);
    jobs.dropQuestions();
    expect(jobs.boardNow().jobs[0].tasks[0]).toMatchObject({ state: "failed" });
  });

  it("undoes a whole job newest first", async () => {
    const id = jobs.startJob("two things");
    const order: string[] = [];
    for (const name of ["first", "second"]) {
      const t = jobs.addTask(id, name, { undo: () => (order.push(name), true) });
      jobs.setTask(id, t, { state: "done" });
    }
    await jobs.undoJob(id);
    expect(order).toEqual(["second", "first"]);
  });

  it("opens and closes, and clears only what's finished", () => {
    jobs.openBoard();
    expect(jobs.boardNow().open).toBe(true);
    jobs.closeBoard();
    expect(jobs.boardNow().open).toBe(false);
    const done = jobs.startJob("done one");
    jobs.endJob(done);
    jobs.startJob("still going");
    jobs.clearDone();
    expect(jobs.boardNow().jobs.map((j) => j.title)).toEqual(["still going"]);
  });
});
