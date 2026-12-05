import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { listComponents, verdicts } from "@/lib/components";
import { buildExportMarkdown, isEdited, reelToText } from "@/lib/drafts";
import { recordFeedback } from "@/lib/learning";
import { buildReelPrompt } from "@/lib/prompts";
import { reviseDraft } from "@/lib/revise";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();
const scripted = (reply: string, seen: AIRequest[] = []): AIProvider => ({
  name: "scripted",
  async complete(request) {
    seen.push(request);
    return reply;
  },
});

async function ready(photos = 5) {
  const project = await createProject("Ana and Theo");
  for (let i = 0; i < photos; i++) {
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `p${i + 1}.jpg` });
  }
  await applyPatch(project.id, { details: [{ label: "Couple", value: "Ana and Theo" }], notes: [{ text: "Fog lifted before the vows." }] });
  await generateDraft(project.id, "narrative", { provider: mock });
  await applyPatch(project.id, { narrative: { approved: true } });
  return project.id;
}

describe("TikTok Reel script", () => {
  useTempDataDir();

  it("asks for a hook, shots tied to photos, a caption and music described without naming songs", async () => {
    const id = await ready();
    const prompt = buildReelPrompt(await getProject(id), "The story.");
    expect(prompt).toContain('"hook"');
    expect(prompt).toContain('"shots"');
    expect(prompt).toContain("Never name a song, artist or album.");
    expect(prompt).toContain("between 4 and 10 shots");
  });

  it("is written from the approved story with the photos, and needs both", async () => {
    const fresh = await createProject("No story yet");
    await expect(generateDraft(fresh.id, "reel", { provider: mock })).rejects.toMatchObject({ status: 400 });
    const id = await ready();
    const seen: AIRequest[] = [];
    const reply = JSON.stringify({
      hook: "Fog lifted just in time",
      shots: [
        { photo: "P2", seconds: 2.5, text: "", voiceover: "The vows." },
        { photo: "P9", seconds: 3, text: "made up", voiceover: "" },
        { photo: "P1", seconds: 40, text: "First look", voiceover: "" },
      ],
      caption: "Ana and Theo.",
      music: "Slow, warm acoustic guitar.",
    });
    const project = await generateDraft(id, "reel", { provider: scripted(reply, seen) });
    expect(seen[0].images).toHaveLength(5);
    const reel = project.reel!;
    // The made-up photo is dropped; hold times are kept between 1 and 6 seconds.
    expect(reel.shots.map((s) => s.photoId)).toEqual([project.photos[1].id, project.photos[0].id]);
    expect(reel.shots[1].seconds).toBe(6);
    expect(reel.narrativeSnapshot).toBe(project.narrative?.text);
    expect(verdicts(project, "reel")).toEqual({ writing: "waiting", photos: "waiting" });
    expect(listComponents(project, "reel").map((c) => c.id)).toEqual(["hook", "shots", "caption", "music"]);
  });

  it("refuses a reel without any real shots", async () => {
    const id = await ready();
    const reply = JSON.stringify({ hook: "H", shots: [{ photo: "P99" }], caption: "C", music: "M" });
    await expect(generateDraft(id, "reel", { provider: scripted(reply) })).rejects.toMatchObject({ code: "AI_UNREADABLE" });
  });

  it("no to the photos re-chooses the shots and keeps the hook, caption and music", async () => {
    const id = await ready();
    const first = (await generateDraft(id, "reel", { provider: mock })).reel!;
    await recordFeedback(id, { kind: "reel", component: "photos", verdict: "reject" });
    const revised = (await reviseDraft(id, "reel", { provider: mock })).reel!;
    expect(revised.hook).toBe(first.hook);
    expect(revised.caption).toBe(first.caption);
    expect(revised.music).toBe(first.music);
    expect(revised.shots.map((s) => s.photoId)).not.toEqual(first.shots.map((s) => s.photoId));
  });

  it("edits withdraw approval, count as edits, and approved reels are exported", async () => {
    const id = await ready();
    await generateDraft(id, "reel", { provider: mock });
    await applyPatch(id, { reel: { approved: true } });
    expect(buildExportMarkdown(await getProject(id))).toContain("## TikTok Reel script");
    const edited = await applyPatch(id, { reel: { hook: "A new hook" } });
    expect(edited.reel?.approved).toBe(false);
    expect(isEdited(edited, "reel")).toBe(true);
    const text = reelToText(edited);
    expect(text).toContain("Hook (on screen first): A new hook");
    expect(text).toContain("Sound to look for:");
  });

  it("keeps each beat's role, camera move and sound cue, and the cover and captions", async () => {
    const id = await ready();
    const reply = JSON.stringify({
      hook: "Fog lifted just in time",
      shots: [
        { photo: "P1", seconds: 1.5, role: "Hook", text: "Fog", voiceover: "It lifted.", camera: "punch in", sound: "Low rumble" },
        { photo: "P2", seconds: 3, role: "call to action", text: "", voiceover: "", camera: "panR", sound: "" },
        { photo: "P1", seconds: 2, role: "dance", text: "", voiceover: "", camera: "zoom", sound: "x".repeat(300) },
      ],
      cover: "P1 with “Fog lifted”",
      caption: "Ana and Theo.",
      music: "Slow, warm acoustic guitar.",
    });
    const project = await generateDraft(id, "reel", { provider: scripted(reply) });
    const [a, b, c] = project.reel!.shots;
    expect(a).toMatchObject({ role: "hook", camera: "punch", sound: "Low rumble" });
    expect(b).toMatchObject({ role: "cta", camera: "panRight" });
    // Unknown roles and moves are left out; a photo can come back for another beat.
    expect(c.role).toBeUndefined();
    expect(c.camera).toBeUndefined();
    expect(c.sound).toHaveLength(160);
    expect(c.photoId).toBe(a.photoId);
    expect(project.reel!.cover).toBe("P1 with “Fog lifted”");

    const edited = await applyPatch(id, {
      reel: { captions: true, shots: [{ ...a, role: "twist", camera: "pull", sound: "Record scratch" }, { ...b, role: "nonsense" }] },
    });
    expect(edited.reel!.captions).toBe(true);
    expect(edited.reel!.shots[0]).toMatchObject({ role: "twist", camera: "pull", sound: "Record scratch" });
    expect(edited.reel!.shots[1].role).toBeUndefined();
    expect(isEdited(edited, "reel")).toBe(true);
    const text = reelToText(edited);
    expect(text).toContain("(Twist)");
    expect(text).toContain("Camera and sound: Slow pull out. Record scratch");
    expect(text).toContain("Captions: burn the voiceover in");
  });
});
