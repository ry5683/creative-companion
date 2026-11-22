import { readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DELETE as deleteCreatorRoute } from "@/app/api/creators/[creatorId]/route";
import { DELETE as deleteProjectRoute } from "@/app/api/projects/[id]/route";
import { MockProvider } from "@/lib/ai/mock";
import { applyBrandVoicePatch } from "@/lib/brandVoice";
import { createCreator, creatorDir, listCreators } from "@/lib/creators";
import { deleteCreator, deleteProjectCompletely } from "@/lib/deletion";
import { getLearning, recordFeedback, withoutProjects } from "@/lib/learning";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, dataDir, getProject } from "@/lib/store";
import type { CreatorLearning, Preference } from "@/lib/types";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();

async function wedding(name: string, creatorId?: string) {
  const project = await createProject(name, creatorId);
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "ceremony.jpg" });
  await applyPatch(project.id, {
    details: [{ label: "Couple", value: name }],
    notes: [{ text: "The ceremony started late because the ring bearer hid." }],
  });
  await generateDraft(project.id, "narrative", { provider: mock });
  return getProject(project.id);
}

/** Everything on disk for one creator's learning, as text. */
async function learningText(creatorId = "studio"): Promise<string> {
  return readFile(path.join(creatorDir(creatorId), "learning.json"), "utf8");
}

const preference = (over: Partial<Preference>): Preference => ({
  id: "p",
  text: "Cut the dress line",
  appliesTo: "narrative",
  origin: "inferred",
  strength: "tentative",
  status: "active",
  evidence: [],
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  ...over,
});

const ev = (projectId: string, type: "stated" | "repeated" | "contradicted" = "repeated") => ({
  eventId: `e-${projectId}`,
  at: "2026-11-01T00:00:00.000Z",
  projectId,
  type,
  text: "Cut the dress line",
});

describe("forgetting deleted weddings (pure)", () => {
  it("drops the weddings' events and evidence and re-judges inferred preferences", () => {
    const learning: CreatorLearning = {
      events: [
        { id: "1", at: "", projectId: "a", kind: "narrative", component: "p1", version: 1, verdict: "reject", text: "secret words", scope: "draft", source: "manual", snapshot: "draft text" },
        { id: "2", at: "", projectId: "b", kind: "narrative", component: "p1", version: 1, verdict: "approve", text: "", scope: null, source: "manual", snapshot: "" },
      ],
      preferences: [
        preference({ id: "two", evidence: [ev("a"), ev("b")] }),
        preference({ id: "three", strength: "established", evidence: [ev("a"), ev("b"), ev("c")] }),
        preference({ id: "four", strength: "established", evidence: [ev("a"), ev("b"), ev("c"), ev("d")] }),
        preference({ id: "said", origin: "explicit", strength: "established", evidence: [ev("a", "stated")] }),
      ],
    };
    const after = withoutProjects(learning, new Set(["a"]));

    expect(after.events.map((e) => e.id)).toEqual(["2"]);
    expect(JSON.stringify(after)).not.toContain("secret words");
    const byId = new Map(after.preferences.map((p) => [p.id, p]));
    // Inferred from two weddings, one deleted: no basis left.
    expect(byId.has("two")).toBe(false);
    // Three weddings, one deleted: still a pattern, no longer established.
    expect(byId.get("three")?.strength).toBe("tentative");
    // Four weddings, one deleted: still established.
    expect(byId.get("four")?.strength).toBe("established");
    // What the creator asked to remember stays, without the deleted wedding's evidence.
    expect(byId.get("said")?.evidence).toEqual([]);
    // The input is not changed.
    expect(learning.events).toHaveLength(2);
  });
});

describe("deleting completely", () => {
  useTempDataDir();

  it("deleting a wedding removes its feedback text from the creator's learning", async () => {
    const keep = await wedding("Ana and Theo");
    const gone = await wedding("Ivy and Sam");
    await recordFeedback(keep.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Kept wedding comment", scope: "draft" });
    await recordFeedback(gone.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Deleted wedding comment", scope: "draft" });
    expect(await learningText()).toContain("Deleted wedding comment");

    await deleteProjectCompletely(gone.id);

    const text = await learningText();
    expect(text).not.toContain("Deleted wedding comment");
    expect(text).not.toContain("Ivy and Sam");
    expect(text).toContain("Kept wedding comment");
    await expect(getProject(gone.id)).rejects.toMatchObject({ status: 404 });
    expect(existsSync(path.join(dataDir(), "uploads", gone.id))).toBe(false);
  });

  it("retires an inferred preference whose second wedding was deleted", async () => {
    const a = await wedding("Ana and Theo");
    const b = await wedding("Ivy and Sam");
    await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Cut the line about the dress", scope: "draft" });
    const inferred = await recordFeedback(b.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Cut the dress line please", scope: "draft" });
    expect(inferred.preference?.origin).toBe("inferred");

    await deleteProjectCompletely(b.id);
    expect((await getLearning("studio")).preferences).toEqual([]);
  });

  it("keeps a preference the creator asked to remember", async () => {
    const a = await wedding("Ana and Theo");
    await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Remember: we never use the word magical", scope: "creator" });
    await deleteProjectCompletely(a.id);
    const { preferences, events } = await getLearning("studio");
    expect(preferences.map((p) => p.text)).toEqual(["We never use the word magical"]);
    expect(events).toEqual([]);
  });

  it("also clears leftovers from weddings deleted before this existed", async () => {
    const old = await wedding("Old Couple");
    const next = await wedding("Next Couple");
    await recordFeedback(old.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Leftover comment", scope: "draft" });
    // The old way: only the project file and photos were removed.
    await rm(path.join(dataDir(), "projects", `${old.id}.json`));
    expect(await learningText()).toContain("Leftover comment");

    await deleteProjectCompletely(next.id);
    expect(await learningText()).not.toContain("Leftover comment");
  });

  it("the project route deletes completely and still answers 404 for a missing wedding", async () => {
    const gone = await wedding("Ivy and Sam");
    await recordFeedback(gone.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Route comment", scope: "draft" });
    const context = { params: Promise.resolve({ id: gone.id }) };
    const ok = await deleteProjectRoute(new Request("http://localhost/api", { method: "DELETE" }), context);
    expect(ok.status).toBe(200);
    expect(await learningText()).not.toContain("Route comment");
    const again = await deleteProjectRoute(new Request("http://localhost/api", { method: "DELETE" }), context);
    expect(again.status).toBe(404);
  });

  it("deletes a creator with no weddings, including their voice and learning", async () => {
    const creator = await createCreator({ name: "Juniper & Vale" });
    await applyBrandVoicePatch({ samples: [{ kind: "blog", text: "A sample of their writing." }] }, creator.id);
    const project = await wedding("Ana and Theo", creator.id);
    await recordFeedback(project.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Juniper comment", scope: "draft" });

    await expect(deleteCreator(creator.id)).rejects.toMatchObject({ status: 409, code: "CREATOR_HAS_PROJECTS" });
    await deleteProjectCompletely(project.id);
    await deleteCreator(creator.id);

    expect(existsSync(creatorDir(creator.id))).toBe(false);
    expect((await listCreators()).map((c) => c.id)).toEqual(["studio"]);
  });

  it("refuses to delete the studio itself, through the route too", async () => {
    await expect(deleteCreator("studio")).rejects.toMatchObject({ status: 400 });
    const response = await deleteCreatorRoute(new Request("http://localhost/api", { method: "DELETE" }), {
      params: Promise.resolve({ creatorId: "studio" }),
    });
    expect(response.status).toBe(400);
  });
});
