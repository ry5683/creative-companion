import { describe, expect, it } from "vitest";
import { cleanPlan, describePage, describeShoots, isNo, isYes, readSnapshot, RISKY, type PageSnapshot } from "../src/lib/voiceAgent/plan";
import { mockPlan, planVoice } from "../src/lib/voiceAgent/agent";
import type { AIProvider, AIRequest } from "../src/lib/ai/provider";
import { useTempDataDir } from "./helpers";

const page: PageSnapshot = {
  path: "/settings",
  title: "Settings",
  context: ["h1: Settings"],
  controls: [
    { ref: "e1", kind: "toggle", name: "Lively", state: "on", section: "Companion › Mode" },
    { ref: "e2", kind: "toggle", name: "Calm", state: "off", section: "Companion › Mode" },
    { ref: "e3", kind: "text", name: "Companion name", state: "empty", section: "Companion › Name" },
    { ref: "e4", kind: "button", name: "Delete the Work mix" },
  ],
};
const refs = new Set(page.controls.map((c) => c.ref));

describe("voice plans are checked before anything is done", () => {
  it("keeps real steps and drops made-up refs, pages and junk", () => {
    const plan = cleanPlan(
      { steps: [{ click: "e2" }, { click: "e99" }, { fill: "e3", text: "Pip" }, { go: "https://evil.example" }, { go: "/admin" }, { scroll: "sideways" }, "x"], say: "Switched to Calm.", done: true },
      refs,
    );
    expect(plan.steps).toEqual([{ click: "e2" }, { fill: "e3", text: "Pip" }]);
    expect(plan.say).toBe("Switched to Calm.");
  });

  it("stops at a page change and plans the rest on the new page", () => {
    const plan = cleanPlan({ steps: [{ go: "/calendar" }, { click: "e2" }], done: true }, refs);
    expect(plan.steps).toEqual([{ go: "/calendar" }]);
    expect(plan.done).toBe(false);
    expect(cleanPlan({ steps: [{ go: "/projects/abc-123" }] }, refs).steps).toHaveLength(1);
  });

  it("is done when it doesn't go anywhere, whatever the model said", () => {
    expect(cleanPlan({ steps: [{ click: "e1" }], done: false }, refs).done).toBe(true);
    expect(cleanPlan(null, refs)).toEqual({ steps: [], say: "", done: true });
  });

  it("asks first for anything that can't be undone with a tap", () => {
    for (const label of ["Delete the Work mix", "Sign out", "Publish now", "Send", "Post it", "Upgrade to Studio", "Disconnect Instagram", "Try again now", "Approve and invite", "Make tester"]) expect(RISKY.test(label)).toBe(true);
    for (const said of ["ok never mind", "okay wait", "yeah no don't", "sure, not now"]) expect(isYes(said), said).toBe(false);
    for (const said of ["yes", "yeah do it", "go ahead", "ok"]) expect(isYes(said), said).toBe(true);
    for (const label of ["Calm", "Approve", "Edit the caption", "Next"]) expect(RISKY.test(label)).toBe(false);
    expect(isYes("yeah do it")).toBe(true);
    expect(isYes("go ahead")).toBe(true);
    expect(isNo("never mind")).toBe(true);
    expect(isYes("make it shorter")).toBe(false);
  });
});

describe("the page as sent by the browser", () => {
  it("is trimmed and checked", () => {
    const got = readSnapshot({ path: "/settings", title: "Settings", controls: [...page.controls, { ref: "bad", kind: "button", name: "x" }, { ref: "e9", kind: "nope", name: "y" }], context: ["a"] });
    expect(got?.controls.map((c) => c.ref)).toEqual(["e1", "e2", "e3", "e4"]);
    expect(readSnapshot({ path: "javascript:alert(1)", controls: [] })).toBeNull();
    expect(readSnapshot("nope")).toBeNull();
  });

  it("is described to the model with every control, its state and section, and the app's pages", () => {
    const text = describePage(page);
    expect(text).toContain("e2 | toggle | Calm | off | Companion › Mode");
    expect(text).toContain("/calendar Calendar");
  });
});

describe("asking what was meant", () => {
  it("sends what was said with the page, and returns only the checked plan", async () => {
    let seen: AIRequest | null = null;
    const provider: AIProvider = {
      name: "fake",
      complete: async (request) => {
        seen = request;
        return '```json\n{"steps":[{"click":"e2"},{"click":"e42"}],"say":"Calm it is.","done":true}\n```';
      },
    };
    const plan = await planVoice("chill him out a bit", page, { provider });
    expect(seen!.kind).toBe("act");
    expect(seen!.user).toContain('THEY SAID: "chill him out a bit"');
    expect(seen!.user).toContain("e2 | toggle | Calm");
    expect(plan.steps).toEqual([{ click: "e2" }]);
  });

  it("offline, goes to a page it names or presses the closest control", () => {
    const user = `THEY SAID: "show me my calendar"\n\n${describePage(page)}`;
    expect(JSON.parse(mockPlan(user)).steps).toEqual([{ go: "/calendar" }]);
    const press = JSON.parse(mockPlan(`THEY SAID: "calm"\n\n${describePage(page)}`));
    expect(press.steps).toEqual([{ click: "e2" }]);
  });
});

describe("whole jobs across your shoots", () => {
  const shoots = new Set(["s1", "s2"]);

  it("keeps shoot steps only for shoots you have", () => {
    const plan = cleanPlan(
      {
        steps: [
          { write: "s1", kinds: ["carousel", "blog", "poem"] },
          { approve: "s2", kinds: ["reel"] },
          { write: "nope", kinds: ["blog"] },
          { week: "s1", startsOn: "2026-12-14" },
          { week: "s2", startsOn: "next monday" },
        ],
      },
      refs,
      shoots,
    );
    expect(plan.steps).toEqual([
      { write: "s1", kinds: ["carousel", "blog"] },
      { approve: "s2", kinds: ["reel"] },
      { week: "s1", startsOn: "2026-12-14" },
    ]);
  });

  it("drops a write or approve with nothing to do", () => {
    expect(cleanPlan({ steps: [{ write: "s1", kinds: [] }, { approve: "s1", kinds: ["poem"] }] }, refs, shoots).steps).toEqual([]);
  });

  it("lists your shoots for the plan", () => {
    expect(describeShoots([])).toBe("YOUR SHOOTS: none yet");
    expect(describeShoots([{ id: "s1", name: "Maya", updated: "2026-12-08", drafts: ["blog: approved"] }])).toContain("s1 | Maya | 2026-12-08 | blog: approved");
  });
});

describe("Answers about your work", () => {
  useTempDataDir();

  it("tells him each shoot's date and when it was made, newest first, without the sample", async () => {
    const { createProject, updateProject } = await import("@/lib/store");
    const { applyPatch } = await import("@/lib/service");
    const { shootFacts } = await import("@/lib/voiceAgent/shootFacts");
    const lee = await createProject("Lee engagement");
    await applyPatch(lee.id, { details: [{ label: "Date", value: "October 12, 2026" }] });
    const sample = await createProject("Sample");
    await updateProject(sample.id, (p) => {
      p.sample = true;
    });
    await new Promise((r) => setTimeout(r, 5));
    await createProject("Smith wedding");
    const facts = await shootFacts();
    expect(facts.map((f) => f.name)).toEqual(["Smith wedding", "Lee engagement"]);
    expect(facts[1]).toMatchObject({ date: "October 12, 2026", made: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    const text = describeShoots(facts);
    expect(text).toContain("| made | shoot date | went out");
    expect(text).toMatch(/Lee engagement \| \S+ \| carousel: not written, blog: not written \| \S+ \| October 12, 2026$/m);
  });
});
