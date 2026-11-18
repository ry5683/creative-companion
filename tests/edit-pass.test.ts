import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { listComponents } from "@/lib/components";
import { buildEditPrompt, editDraft, guardEdit } from "@/lib/editPass";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject } from "@/lib/store";
import type { Preference } from "@/lib/types";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const SOURCE = `Marcus had left the rings in the car. His best man went to get them, across a gravel lot, in dress shoes.
Lena and Marcus exchanged the rings. The morning was cold and bright.`;

describe("the fact guard", () => {
  it("accepts cuts, reordering and a one-word swap", () => {
    expect(guardEdit("His best man went to get them in dress shoes, across a gravel lot.", SOURCE).ok).toBe(true);
    expect(guardEdit("Lena and Marcus exchanged the rings.", SOURCE).ok).toBe(true);
    expect(guardEdit("The morning was cold and clear.", SOURCE)).toMatchObject({ ok: true, newWords: ["clear"] });
  });

  it("rejects an invented detail, from run 2 of the blind comparison", () => {
    expect(guardEdit("Lena and Marcus exchanged the rings. They were on the right fingers.", SOURCE)).toMatchObject({
      ok: false,
      newWords: ["right", "fingers"],
    });
  });

  it("rejects a new name even when it is the only new word", () => {
    expect(guardEdit("Marcus and his brother Theo went to get them.", SOURCE)).toMatchObject({ ok: false, newNames: ["Theo"] });
  });

  it("does not mistake a capital at the start of a sentence for a name", () => {
    expect(guardEdit("Cold and bright, the morning. Rings in the car.", SOURCE).ok).toBe(true);
  });
});

const pref = (id: string, text: string, appliesTo: Preference["appliesTo"] = "all"): Preference => ({
  id,
  text,
  appliesTo,
  origin: "explicit",
  strength: "established",
  status: "active",
  evidence: [],
  createdAt: "2026-11-18T00:00:00.000Z",
  updatedAt: "2026-11-18T00:00:00.000Z",
});

const THREE = JSON.stringify({
  paragraphs: [
    { text: "The morning was cold and bright. Lena's sisters did her hair.", basis: [] },
    { text: "Marcus had left the rings in the car.", basis: [] },
    { text: "Lena and Marcus exchanged the rings.", basis: [] },
  ],
});

function scripted(replies: Record<string, string>, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      if (request.revise) return replies.edit;
      return replies[request.kind] ?? new MockProvider().complete(request);
    },
  };
}

async function wedding() {
  const project = await createProject("Lena and Marcus (fictional)");
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "b.jpg" });
  return applyPatch(project.id, {
    notes: [{ text: "The morning was cold and bright. Lena's sisters did her hair. Marcus had left the rings in the car." }],
  });
}

describe("the editing pass", () => {
  useTempDataDir();

  it("makes no request when no preference applies", async () => {
    const project = await generateDraft((await wedding()).id, "narrative", { provider: scripted({ narrative: THREE }) });
    const seen: AIRequest[] = [];
    const { report } = await editDraft(project, "narrative", [pref("c", "Short captions", "carousel")], scripted({}, seen));
    expect(seen).toHaveLength(0);
    expect(report).toEqual({ changed: [], applied: {}, rejected: [], failed: false, before: {} });
  });

  it("changes only the parts it returns, at low effort and without images, and reports which preference each follows", async () => {
    const project = await generateDraft((await wedding()).id, "narrative", { provider: scripted({ narrative: THREE }) });
    const seen: AIRequest[] = [];
    const edit = JSON.stringify({
      revisions: { p1: "Lena's sisters did her hair. The morning was cold and bright.", p3: "Lena and Marcus exchanged the rings." },
      applied: { p1: [1] },
    });
    const { project: edited, report } = await editDraft(project, "narrative", [pref("w", "We never open with the weather.")], scripted({ edit }, seen));
    expect(seen[0]).toMatchObject({ effort: "low", images: [] });
    expect(seen[0].user).toContain("1. We never open with the weather.");
    expect(listComponents(edited, "narrative").map((c) => c.text)).toEqual([
      "Lena's sisters did her hair. The morning was cold and bright.",
      "Marcus had left the rings in the car.",
      "Lena and Marcus exchanged the rings.",
    ]);
    // p3 came back unchanged, so it does not count as changed.
    expect(report).toEqual({ changed: ["p1"], applied: { p1: ["w"] }, rejected: [], failed: false, before: { p1: "The morning was cold and bright. Lena's sisters did her hair." } });
  });

  it("throws away an edit that adds content and keeps the original part", async () => {
    const project = await generateDraft((await wedding()).id, "narrative", { provider: scripted({ narrative: THREE }) });
    const edit = JSON.stringify({
      revisions: { p3: "Lena and Marcus exchanged the rings. They were on the right fingers." },
      applied: { p3: [1] },
    });
    const { project: edited, report } = await editDraft(project, "narrative", [pref("x", "End on the couple.")], scripted({ edit }));
    expect(edited.narrative?.text).toBe(project.narrative?.text);
    expect(report.rejected).toEqual([{ part: "p3", newNames: [], newWords: ["right", "fingers"] }]);
    expect(report.changed).toEqual([]);
  });

  it("leaves the draft as written when the editor's reply cannot be read", async () => {
    const project = await generateDraft((await wedding()).id, "narrative", { provider: scripted({ narrative: THREE }) });
    const { project: edited, report } = await editDraft(project, "narrative", [pref("x", "Anything")], scripted({ edit: "Sorry, no." }));
    expect(edited).toEqual(project);
    expect(report.failed).toBe(true);
  });

  it("edits slide captions but never which photos the slides use", async () => {
    const base = await wedding();
    await generateDraft(base.id, "narrative", { provider: scripted({ narrative: THREE }) });
    await applyPatch(base.id, { narrative: { approved: true } });
    const project = await generateDraft(base.id, "carousel", { provider: new MockProvider() });
    const slides = project.carousel!.slides;
    expect(buildEditPrompt(project, "carousel", [pref("c", "Short captions")])).toContain(`Slide captions (${slides.length}, in order)`);
    const captions = slides.map((s) => s.caption.split(" ").slice(0, 3).join(" "));
    const { project: edited, report } = await editDraft(
      project,
      "carousel",
      [pref("c", "Short captions", "carousel")],
      scripted({ edit: JSON.stringify({ revisions: { slides: captions }, applied: { slides: [1] } }) }),
    );
    expect(edited.carousel!.slides.map((s) => s.photoId)).toEqual(slides.map((s) => s.photoId));
    expect(edited.carousel!.slides.map((s) => s.caption)).toEqual(captions);
    expect(report.changed).toEqual(["slides"]);

    // A list of the wrong length is ignored rather than guessed at.
    const short = await editDraft(project, "carousel", [pref("c", "Short", "carousel")], scripted({ edit: JSON.stringify({ revisions: { slides: ["One"] } }) }));
    expect(short.report.changed).toEqual([]);
  });
});
