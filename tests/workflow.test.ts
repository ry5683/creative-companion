import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { approvedCount, buildExportMarkdown, isEdited, isStale } from "@/lib/drafts";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { findUnconfirmedInProject } from "@/lib/verify";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();

/** A provider that returns whatever the test tells it to. */
function scripted(reply: string, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return reply;
    },
  };
}

async function projectWithContext() {
  const project = await createProject("Maya and Jordan");
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "first-look.jpg" });
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "ceremony.jpg" });
  return applyPatch(project.id, {
    details: [
      { label: "Venue", value: "Rosewood Barn, Temecula" },
      { label: "Florist", value: "Wild Poppy Floral" },
    ],
    notes: [{ text: "Jordan cried during the first look." }],
  });
}

describe("workflow", () => {
  useTempDataDir();

  it("runs end to end: context, narrative, edit, approve, content, edit, approve, export", async () => {
    const project = await projectWithContext();
    expect(project.details.every((d) => d.id && d.source === "manual")).toBe(true);

    // Generate and review the narrative.
    let current = await generateDraft(project.id, "narrative", { provider: mock });
    expect(current.narrative?.text).toContain("Jordan cried during the first look.");
    expect(current.narrative?.approved).toBe(false);
    expect(current.narrative?.provider).toBe("mock");
    expect(current.narrative?.generated.paragraphs[0].basis).toEqual(["Venue", "Florist"]);

    // Edit it; the edit is saved and the original is kept for comparison.
    const edited = current.narrative!.text + "\n\nIt was the calmest morning I have photographed.";
    current = await applyPatch(project.id, { narrative: { text: edited } });
    expect(isEdited(current, "narrative")).toBe(true);
    expect((await getProject(project.id)).narrative?.text).toBe(edited);

    // Drafts are written straight from the story: no approval needed first.
    expect(current.narrative?.approved).toBe(false);

    // Generate both pieces from the story.
    current = await generateDraft(project.id, "carousel", { provider: mock });
    current = await generateDraft(project.id, "blog", { provider: mock });
    expect(current.carousel?.slides).toHaveLength(2);
    expect(current.carousel?.slides[0].photoId).toBe(current.photos[0].id);
    expect(current.blog?.body).toContain("calmest morning");
    expect(current.blog?.narrativeSnapshot).toBe(edited);

    // Edit and approve them.
    current = await applyPatch(project.id, {
      carousel: { postCaption: "My caption.", approved: true },
      blog: { title: "A morning at Rosewood Barn", approved: true },
    });
    expect(current.carousel).toMatchObject({ postCaption: "My caption.", approved: true });
    expect(current.blog).toMatchObject({ title: "A morning at Rosewood Barn", approved: true });
    expect(approvedCount(current)).toBe(2);

    // Export contains the edited, approved text.
    const exported = buildExportMarkdown(current);
    expect(exported).toContain("# A morning at Rosewood Barn");
    expect(exported).toContain("My caption.");
    expect(exported).toContain("calmest morning");
  });

  it("needs confirmed context before generating anything", async () => {
    const project = await createProject("Empty");
    await expect(generateDraft(project.id, "narrative", { provider: mock })).rejects.toMatchObject({
      code: "NO_CONTEXT",
    });
  });

  it("needs the photographer's own words, not photos alone, and counts who is in a photo", async () => {
    const project = await createProject("Photos only");
    const withPhoto = await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    await expect(generateDraft(project.id, "narrative", { provider: mock })).rejects.toMatchObject({ code: "NO_CONTEXT" });
    await applyPatch(project.id, { photos: [{ id: withPhoto.photos[0].id, description: "Maya and Jordan at the altar" }] });
    const written = await generateDraft(project.id, "narrative", { provider: mock });
    expect(written.narrative?.text.trim()).toBeTruthy();
  });

  it("never overwrites an edited or approved draft unless told to", async () => {
    const project = await projectWithContext();
    await generateDraft(project.id, "narrative", { provider: mock });

    // Untouched drafts can be regenerated freely.
    await generateDraft(project.id, "narrative", { provider: mock });

    await applyPatch(project.id, { narrative: { text: "My own version." } });
    await expect(generateDraft(project.id, "narrative", { provider: mock })).rejects.toMatchObject({
      status: 409,
      code: "DRAFT_HAS_EDITS",
    });
    expect((await getProject(project.id)).narrative?.text).toBe("My own version.");

    const replaced = await generateDraft(project.id, "narrative", { provider: mock, force: true });
    expect(replaced.narrative?.text).not.toBe("My own version.");

    await applyPatch(project.id, { narrative: { approved: true } });
    await expect(generateDraft(project.id, "narrative", { provider: mock })).rejects.toMatchObject({
      code: "DRAFT_HAS_EDITS",
    });
  });

  it("withdraws approval when an approved draft is edited", async () => {
    const project = await projectWithContext();
    await generateDraft(project.id, "narrative", { provider: mock });
    await applyPatch(project.id, { narrative: { approved: true } });
    const afterEdit = await applyPatch(project.id, { narrative: { text: "Changed after approval." } });
    expect(afterEdit.narrative?.approved).toBe(false);
  });

  it("marks content as out of date when the narrative changes afterwards", async () => {
    const project = await projectWithContext();
    await generateDraft(project.id, "narrative", { provider: mock });
    await applyPatch(project.id, { narrative: { approved: true } });
    let current = await generateDraft(project.id, "blog", { provider: mock });
    expect(isStale(current, "blog")).toBe(false);
    current = await applyPatch(project.id, { narrative: { text: "A different story." } });
    expect(isStale(current, "blog")).toBe(true);
  });

  it("sends the system rules, the context and the photos to the provider", async () => {
    const project = await projectWithContext();
    const seen: AIRequest[] = [];
    await generateDraft(project.id, "narrative", {
      provider: scripted('{"paragraphs":[{"text":"A quiet day.","basis":["D1","N1","P2","X9"]}]}', seen),
    });
    expect(seen[0].system).toMatch(/Never invent/);
    expect(seen[0].user).toContain("D1. Venue: Rosewood Barn, Temecula");
    expect(seen[0].images.map((i) => i.label)).toEqual(["P1", "P2"]);
    const saved = await getProject(project.id);
    expect(saved.narrative?.generated.paragraphs[0].basis).toEqual(["Venue", "Your note 1", "Photo 2"]);
  });

  it("flags details the AI invented so they can be reviewed", async () => {
    const project = await projectWithContext();
    const current = await generateDraft(project.id, "narrative", {
      provider: scripted(
        'Here you go:\n{"paragraphs":[{"text":"Maya and Jordan married at Rosewood Barn. Dinner by Olive Branch Catering fed 140 guests.","basis":[]}]}',
      ),
    });
    expect(findUnconfirmedInProject(current, current.narrative!.text)).toEqual([
      { phrase: "Olive Branch Catering", kind: "name" },
      { phrase: "140", kind: "number" },
    ]);
  });

  it("lets the photographer ignore a flag without turning it into a fact", async () => {
    const project = await projectWithContext();
    const draft = "Dinner was by Olive Branch Catering.";
    expect(findUnconfirmedInProject(project, draft)).toHaveLength(1);
    const current = await applyPatch(project.id, { ignoredFlags: ["Olive Branch Catering", "olive branch catering", ""] });
    expect(current.ignoredFlags).toEqual(["Olive Branch Catering", "olive branch catering"]);
    expect(findUnconfirmedInProject(current, draft)).toEqual([]);
    // Ignored phrases are not confirmed details, so they never reach the AI.
    expect(current.details.map((d) => d.value)).not.toContain("Olive Branch Catering");
  });

  it("reports unreadable AI output without saving anything", async () => {
    const project = await projectWithContext();
    for (const reply of ["I could not do that.", "{not json}", '{"paragraphs":[]}']) {
      await expect(
        generateDraft(project.id, "narrative", { provider: scripted(reply) }),
      ).rejects.toMatchObject({ status: 502, code: "AI_UNREADABLE" });
    }
    expect((await getProject(project.id)).narrative).toBeNull();
  });

  it("ignores slide references to photos that do not exist", async () => {
    const project = await projectWithContext();
    await generateDraft(project.id, "narrative", { provider: mock });
    await applyPatch(project.id, { narrative: { approved: true } });
    const current = await generateDraft(project.id, "carousel", {
      provider: scripted(
        '{"concept":"c","slides":[{"photo":"P2","caption":"two"},{"photo":"P9","caption":"ghost"}],"postCaption":"p"}',
      ),
    });
    expect(current.carousel?.slides).toEqual([
      { photoId: current.photos[1].id, caption: "two" },
      { photoId: null, caption: "ghost" },
    ]);
  });
});
