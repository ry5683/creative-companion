import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { recordFeedback } from "@/lib/learning";
import { applyPatch, generateDraft } from "@/lib/service";
import { getSettings, updateSettings } from "@/lib/settings";
import { createProject, getProject } from "@/lib/store";
import { useTempDataDir } from "./helpers";

const DRAFT = JSON.stringify({
  paragraphs: [
    { text: "The morning was cold and bright. Lena's sisters did her hair.", basis: [] },
    { text: "Marcus had left the rings in the car.", basis: [] },
  ],
});
const EDIT = JSON.stringify({
  revisions: { p1: "Lena's sisters did her hair. The morning was cold and bright." },
  applied: { p1: [1] },
});

function scripted(seen: AIRequest[], edit = EDIT): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return request.revise ? edit : DRAFT;
    },
  };
}

/** A wedding whose creator has one remembered preference and one instruction for this wedding. */
async function setup() {
  const project = await createProject("Lena and Marcus (fictional)");
  await applyPatch(project.id, {
    notes: [{ text: "The morning was cold and bright. Lena's sisters did her hair. Marcus had left the rings in the car." }],
  });
  await generateDraft(project.id, "narrative", { provider: scripted([]) });
  await recordFeedback(project.id, { kind: "narrative", component: "whole", verdict: "comment", text: "We never open with the weather.", scope: "creator" });
  await recordFeedback(project.id, { kind: "narrative", component: "whole", verdict: "comment", text: "Mention the rings for this couple", scope: "project" });
  return project.id;
}

describe("learning mode", () => {
  useTempDataDir();

  it("defaults to the original behaviour: preferences in the drafting prompt, no editor", async () => {
    expect((await getSettings()).learningMode).toBe("prompt");
    const id = await setup();
    const seen: AIRequest[] = [];
    await generateDraft(id, "narrative", { provider: scripted(seen), force: true });
    expect(seen).toHaveLength(1);
    expect(seen[0].user).toContain("We never open with the weather.");
  });

  it("in edit mode, writes without preferences, keeps instructions, then edits and records what was applied", async () => {
    const id = await setup();
    await updateSettings({ learningMode: "edit" });
    const seen: AIRequest[] = [];
    const usage: unknown[] = [];
    const result = await generateDraft(id, "narrative", { provider: scripted(seen), force: true, onUsage: (u) => usage.push(u) });

    expect(seen).toHaveLength(2);
    const [writer, editor] = seen;
    expect(writer.revise).toBeUndefined();
    expect(writer.user).not.toContain("We never open with the weather.");
    expect(writer.user).toContain("INSTRUCTIONS FOR THIS WEDDING ONLY\n- Mention the rings for this couple");
    expect(editor).toMatchObject({ effort: "low", images: [] });
    expect(editor.user).toContain("1. We never open with the weather.");

    const draft = result.narrative!;
    expect(draft.text).toBe("Lena's sisters did her hair. The morning was cold and bright.\n\nMarcus had left the rings in the car.");
    expect(draft.considered).toHaveLength(1);
    expect(draft.usedPreferences).toEqual(draft.considered);
    expect(draft.edit).toMatchObject({ changed: ["p1"], rejected: [], failed: false });
    expect(draft.version).toBe(2);
    expect((await getProject(id)).narrative?.text).toBe(draft.text);
    expect(usage).toHaveLength(0); // the scripted provider does not report usage; the request carried the callback
    expect(writer.onUsage).toBeTypeOf("function");
  });

  it("makes one call when the creator has no preferences, even in edit mode", async () => {
    const project = await createProject("Ana and Theo (fictional)");
    await applyPatch(project.id, { notes: [{ text: "It rained." }] });
    const seen: AIRequest[] = [];
    const result = await generateDraft(project.id, "narrative", { provider: scripted(seen), learningMode: "edit" });
    expect(seen).toHaveLength(1);
    expect(result.narrative?.edit).toBeUndefined();
  });

  it("keeps the natural draft when the editor fails, and says so", async () => {
    const id = await setup();
    const seen: AIRequest[] = [];
    const result = await generateDraft(id, "narrative", { provider: scripted(seen, "no json"), force: true, learningMode: "edit" });
    expect(result.narrative?.text).toBe("The morning was cold and bright. Lena's sisters did her hair.\n\nMarcus had left the rings in the car.");
    expect(result.narrative?.edit?.failed).toBe(true);
    expect(result.narrative?.usedPreferences).toEqual([]);
  });

  it("rejects an unknown mode", async () => {
    await expect(updateSettings({ learningMode: "both" })).rejects.toMatchObject({ status: 400 });
  });
});
