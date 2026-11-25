import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { listComponents, verdicts } from "@/lib/components";
import { blogToMarkdown } from "@/lib/drafts";
import { recordFeedback } from "@/lib/learning";
import { reviseDraft } from "@/lib/revise";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();

function recording(seen: AIRequest[]): AIProvider {
  return {
    name: "recording",
    async complete(request) {
      seen.push(request);
      return mock.complete(request);
    },
  };
}

/** A wedding with four photos and an approved story. */
async function ready() {
  const project = await createProject("Ana and Theo");
  for (const name of ["first-look.jpg", "ceremony.jpg", "dinner.jpg", "dance.jpg"]) {
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: name });
  }
  await applyPatch(project.id, {
    details: [{ label: "Couple", value: "Ana and Theo" }],
    notes: [{ text: "They wrote their own vows." }],
  });
  await generateDraft(project.id, "narrative", { provider: mock });
  await applyPatch(project.id, { narrative: { approved: true } });
  return project.id;
}

describe("yes or no to the writing and the photos", () => {
  useTempDataDir();

  it("waits for both, and says yes to a group only when every part in it is approved", async () => {
    const id = await ready();
    await generateDraft(id, "carousel", { provider: mock });
    expect(verdicts(await getProject(id), "carousel")).toEqual({ writing: "waiting", photos: "waiting" });

    await recordFeedback(id, { kind: "carousel", component: "writing", verdict: "approve" });
    const afterWriting = await getProject(id);
    expect(verdicts(afterWriting, "carousel")).toEqual({ writing: "yes", photos: "waiting" });
    expect(afterWriting.carousel?.marks?.slides).toBeUndefined();

    await recordFeedback(id, { kind: "carousel", component: "photos", verdict: "reject" });
    const afterPhotos = await getProject(id);
    expect(verdicts(afterPhotos, "carousel")).toEqual({ writing: "yes", photos: "no" });
    expect(afterPhotos.carousel?.marks?.slides?.verdict).toBe("rejected");
    expect(afterPhotos.carousel?.marks?.postCaption?.verdict).toBe("approved");
  });

  it("no to the photos chooses new ones and keeps the writing word for word", async () => {
    const id = await ready();
    const first = (await generateDraft(id, "carousel", { provider: mock })).carousel!;
    await recordFeedback(id, { kind: "carousel", component: "writing", verdict: "approve" });
    await recordFeedback(id, { kind: "carousel", component: "photos", verdict: "reject" });
    const seen: AIRequest[] = [];
    const revised = (await reviseDraft(id, "carousel", { provider: recording(seen) })).carousel!;
    expect(seen[0].revise).toEqual(["slides"]);
    expect(seen[0].images.length).toBeGreaterThan(0);
    expect(revised.postCaption).toBe(first.postCaption);
    expect(revised.concept).toBe(first.concept);
    expect(revised.slides.map((s) => s.photoId)).not.toEqual(first.slides.map((s) => s.photoId));
    // The writing is still a yes; the new photos wait for an answer.
    expect(verdicts(await getProject(id), "carousel")).toEqual({ writing: "yes", photos: "waiting" });
  });

  it("an approved draft counts as yes to both", async () => {
    const id = await ready();
    await generateDraft(id, "carousel", { provider: mock });
    await applyPatch(id, { carousel: { approved: true } });
    expect(verdicts(await getProject(id), "carousel")).toEqual({ writing: "yes", photos: "yes" });
  });

  it("a draft without photos has no photo verdict, and refuses a yes or no to photos", async () => {
    const id = await ready();
    expect(verdicts(await getProject(id), "narrative").photos).toBeNull();
    await expect(recordFeedback(id, { kind: "narrative", component: "photos", verdict: "reject" })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("photos for the blog post", () => {
  useTempDataDir();

  it("are chosen when the post is written, shown as their own part, and listed in the export", async () => {
    const id = await ready();
    const seen: AIRequest[] = [];
    const project = await generateDraft(id, "blog", { provider: recording(seen) });
    expect(seen[0].images.length).toBe(4);
    expect(seen[0].user).toContain('"photos"');
    expect(project.blog?.photoIds).toEqual(project.photos.slice(0, 4).map((p) => p.id));
    expect(listComponents(project, "blog").at(-1)).toMatchObject({ id: "photos", label: "Photos" });
    expect(verdicts(project, "blog")).toEqual({ writing: "waiting", photos: "waiting" });
    expect(blogToMarkdown(project)).toContain("Photos to use, in order:\n1. first-look.jpg");
  });

  it("no to the photos re-chooses them with the images, and leaves the title and text alone", async () => {
    const id = await ready();
    const first = (await generateDraft(id, "blog", { provider: mock })).blog!;
    await recordFeedback(id, { kind: "blog", component: "photos", verdict: "reject" });
    const seen: AIRequest[] = [];
    const revised = (await reviseDraft(id, "blog", { provider: recording(seen) })).blog!;
    expect(seen[0].revise).toEqual(["photos"]);
    expect(seen[0].images.length).toBe(4);
    expect(revised.title).toBe(first.title);
    expect(revised.body).toBe(first.body);
    expect(revised.photoIds).not.toEqual(first.photoIds);
  });

  it("revising only the blog's writing does not send the images", async () => {
    const id = await ready();
    await generateDraft(id, "blog", { provider: mock });
    await recordFeedback(id, { kind: "blog", component: "writing", verdict: "reject", text: "Shorter." });
    const seen: AIRequest[] = [];
    await reviseDraft(id, "blog", { provider: recording(seen) });
    expect(seen[0].revise).not.toContain("photos");
    expect(seen[0].images).toEqual([]);
  });

  it("ignores photo labels the AI made up or repeated", async () => {
    const id = await ready();
    const reply = JSON.stringify({ title: "T", body: "## A\n\nText.", photos: ["P2", "P9", "P2", "P1", 7] });
    const project = await generateDraft(id, "blog", { provider: { name: "scripted", complete: async () => reply } });
    expect(project.blog?.photoIds).toEqual([project.photos[1].id, project.photos[0].id]);
  });
});
