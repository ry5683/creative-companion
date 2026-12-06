import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { applyBrandVoicePatch } from "@/lib/brandVoice";
import { listComponents } from "@/lib/components";
import { createCreator } from "@/lib/creators";
import {
  addPreference,
  contradictPreference,
  creatorMetrics,
  editPreference,
  forgetPreference,
  getLearning,
  preferenceText,
  recordFeedback,
} from "@/lib/learning";
import { reviseDraft } from "@/lib/revise";
import { suggestScope } from "@/lib/scope";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, dataDir, getProject } from "@/lib/store";
import type { VoiceProfile } from "@/lib/types";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();

/** Records every request and replies with the mock writer. */
function recording(seen: AIRequest[]): AIProvider {
  return {
    name: "recording",
    async complete(request) {
      seen.push(request);
      return mock.complete(request);
    },
  };
}

function scripted(reply: string, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return reply;
    },
  };
}

/** A fictional wedding for a fictional creator. */
async function wedding(name: string, creatorId?: string, notes = ["The ceremony started late because the ring bearer hid."]) {
  const project = await createProject(name, creatorId);
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "ceremony.jpg" });
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "dance.jpg" });
  return applyPatch(project.id, {
    details: [{ label: "Couple", value: name }],
    notes: notes.map((text) => ({ text })),
  });
}

const THREE_PARAGRAPHS = JSON.stringify({
  paragraphs: [
    { text: "Opening paragraph about the morning.", basis: ["D1"] },
    { text: "A middle paragraph that sounds far too polished.", basis: ["N1"] },
    { text: "Closing paragraph about the last dance.", basis: [] },
  ],
});

const lastPrompt = (seen: AIRequest[]) => seen[seen.length - 1].user;

describe("knowledge kinds", () => {
  it("saves a remembered preference without the word remember", () => {
    expect(preferenceText("Remember: we never use exclamation marks")).toBe("We never use exclamation marks");
    expect(preferenceText("remember this for future captions - no emoji")).toBe("No emoji");
    expect(preferenceText("I don't use sentimental language")).toBe("I don't use sentimental language");
  });

  it("suggests where feedback belongs, as a guess the creator can change", () => {
    expect(suggestScope("That's the bride's sister", "narrative").scope).toBe("fact");
    expect(suggestScope("I don't use sentimental language", "blog").scope).toBe("creator");
    expect(suggestScope("Make this one more playful", "carousel").scope).toBe("draft");
    expect(suggestScope("Use this approach for this wedding only", "blog").scope).toBe("project");
    expect(suggestScope("Use this approach for this shoot only", "blog").scope).toBe("project");
    expect(suggestScope("Remember this for future captions: no exclamation marks", "blog")).toEqual({
      scope: "creator",
      appliesTo: "carousel",
    });
  });
});

describe("learning loop", () => {
  useTempDataDir();

  it("a remembered preference survives on disk and shapes a later draft on another wedding", async () => {
    const a = await wedding("Ana and Theo");
    await generateDraft(a.id, "narrative", { provider: mock });
    await recordFeedback(a.id, {
      kind: "narrative",
      component: "p1",
      verdict: "reject",
      text: "I don't use sentimental language",
      scope: "creator",
    });

    // A new session: nothing in memory, only what was written to disk.
    const saved = JSON.parse(await readFile(path.join(dataDir(), "creators", "studio", "learning.json"), "utf8"));
    expect(saved.preferences.map((p: { text: string }) => p.text)).toEqual(["I don't use sentimental language"]);

    const b = await wedding("Ivy and Sam");
    const seen: AIRequest[] = [];
    const drafted = await generateDraft(b.id, "narrative", { provider: recording(seen) });
    expect(lastPrompt(seen)).toContain("CREATOR PREFERENCES");
    expect(lastPrompt(seen)).toContain("- I don't use sentimental language");
    expect(drafted.narrative?.usedPreferences).toHaveLength(1);
    // Wedding A's facts and text do not travel with the lesson.
    expect(lastPrompt(seen)).not.toContain("Ana and Theo");
  });

  it("keeps draft and wedding instructions local", async () => {
    const a = await wedding("Ana and Theo");
    const b = await wedding("Ivy and Sam");
    await generateDraft(a.id, "narrative", { provider: mock });
    await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "comment", text: "Make this one more playful", scope: "draft" });
    await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "comment", text: "Lead with the ring bearer story for this couple", scope: "project" });

    const seen: AIRequest[] = [];
    await generateDraft(a.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).toContain("INSTRUCTIONS FOR THIS DRAFT ONLY\n- Make this one more playful");
    expect(lastPrompt(seen)).toContain("INSTRUCTIONS FOR THIS SHOOT ONLY\n- Lead with the ring bearer story");

    await applyPatch(a.id, { narrative: { approved: true } });
    await generateDraft(a.id, "blog", { provider: recording(seen) });
    expect(lastPrompt(seen)).toContain("Lead with the ring bearer story");
    expect(lastPrompt(seen)).not.toContain("more playful");

    await generateDraft(b.id, "narrative", { provider: recording(seen) });
    expect(lastPrompt(seen)).not.toContain("ring bearer story");
    expect(lastPrompt(seen)).not.toContain("more playful");
    expect((await getLearning("studio")).preferences).toEqual([]);
  });

  it("revises only rejected parts and keeps approved parts word for word", async () => {
    const a = await wedding("Ana and Theo");
    await generateDraft(a.id, "narrative", { provider: scripted(THREE_PARAGRAPHS) });
    await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "approve" });
    await recordFeedback(a.id, { kind: "narrative", component: "p3", verdict: "approve" });
    await recordFeedback(a.id, { kind: "narrative", component: "p2", verdict: "reject", text: "That sounds too polished.", scope: "draft" });

    // The model tries to rewrite everything; only p2 may change.
    const seen: AIRequest[] = [];
    const reply = JSON.stringify({ revisions: { p1: "CHANGED", p2: "The ring bearer hid, so we waited.", p3: "CHANGED" } });
    const revised = await reviseDraft(a.id, "narrative", { provider: scripted(reply, seen) });
    const parts = listComponents(revised, "narrative").map((c) => c.text);
    expect(parts).toEqual([
      "Opening paragraph about the morning.",
      "The ring bearer hid, so we waited.",
      "Closing paragraph about the last dance.",
    ]);
    expect(revised.narrative?.version).toBe(2);
    expect(revised.narrative?.approved).toBe(false);
    expect(seen[0].user).toContain('[p2] Paragraph 2: REVISE. The creator said: "That sounds too polished."');
    expect(seen[0].user).toContain("[p1] Paragraph 1: KEEP (approved by the creator)");
    // Approvals carry over to the new version; the rejection is used up.
    expect(Object.keys(revised.narrative?.marks ?? {}).sort()).toEqual(["p1", "p3"]);
    await expect(reviseDraft(a.id, "narrative", { provider: mock })).resolves.toBeTruthy();
  });

  it("keeps the writing and changes the photos", async () => {
    const a = await wedding("Ana and Theo");
    await generateDraft(a.id, "narrative", { provider: mock });
    await applyPatch(a.id, { narrative: { approved: true } });
    const first = await generateDraft(a.id, "carousel", { provider: mock });
    await recordFeedback(a.id, { kind: "carousel", component: "postCaption", verdict: "approve" });
    await recordFeedback(a.id, { kind: "carousel", component: "concept", verdict: "approve" });
    await recordFeedback(a.id, { kind: "carousel", component: "slides", verdict: "reject", text: "Yes to the writing, no to the photos", scope: "draft" });
    const revised = await reviseDraft(a.id, "carousel", { provider: mock });
    expect(revised.carousel?.postCaption).toBe(first.carousel?.postCaption);
    expect(revised.carousel?.concept).toBe(first.carousel?.concept);
    expect(revised.carousel?.slides.map((s) => s.photoId)).toEqual([...first.photos].reverse().map((p) => p.id));
  });

  it("logs a bare no without inventing a reason, and silence teaches nothing", async () => {
    const a = await wedding("Ana and Theo");
    await generateDraft(a.id, "narrative", { provider: mock });
    expect((await getLearning("studio")).events).toEqual([]);

    const { event, preference, project } = await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "reject" });
    expect(event).toMatchObject({ verdict: "reject", text: "", scope: null, version: 1 });
    expect(preference).toBeNull();
    expect(project.instructions ?? []).toEqual([]);
    expect(Object.values(project.narrative?.marks ?? {}).every((m) => m.verdict === "rejected" && m.note === "")).toBe(true);

    // The revision prompt says no reason was given rather than supplying one.
    const seen: AIRequest[] = [];
    await reviseDraft(a.id, "narrative", { provider: recording(seen) });
    expect(seen[0].user).toContain("The creator said no without giving a reason.");
  });

  it("files a fact as a confirmed detail on that wedding only", async () => {
    const a = await wedding("Ana and Theo");
    const b = await wedding("Ivy and Sam");
    await generateDraft(a.id, "narrative", { provider: mock });
    const { project } = await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "reject", text: "That's the bride's sister, Mila", scope: "fact" });
    expect(project.details.at(-1)).toMatchObject({ value: "That's the bride's sister, Mila", source: "conversation" });
    expect((await getLearning("studio")).preferences).toEqual([]);

    const seen: AIRequest[] = [];
    await generateDraft(a.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).toMatch(/CONFIRMED DETAILS[\s\S]*bride's sister, Mila/);
    await generateDraft(b.id, "narrative", { provider: recording(seen) });
    expect(lastPrompt(seen)).not.toContain("Mila");
  });

  it("keeps preferences, brand voice and facts apart between creators", async () => {
    const juniper = await createCreator({ name: "Juniper & Vale", fictional: true });
    const harbor = await createCreator({ name: "Harbor Light", fictional: true });
    const profile: VoiceProfile = {
      tone: "Dry and wry.",
      vocabulary: "Short words.",
      sentences: "Short.",
      storytelling: "Starts at the end.",
      avoid: "",
      blog: { conventions: "", openings: "", closings: "" },
      caption: { conventions: "", openings: "", closings: "" },
    };
    await applyBrandVoicePatch({ samples: [{ text: "x".repeat(100) }, { text: "y".repeat(100) }] }, juniper.id);
    // Write a profile directly, as extraction would, then approve it.
    const { writeJsonAtomic } = await import("@/lib/store");
    await writeJsonAtomic(path.join(dataDir(), "creators", juniper.id, "voice.json"), {
      samples: [],
      profile,
      generated: profile,
      approved: true,
      generatedAt: null,
      provider: "mock",
    });

    const a = await wedding("Ana and Theo", juniper.id);
    const b = await wedding("Ivy and Sam", harbor.id);
    await generateDraft(a.id, "narrative", { provider: mock });
    await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "comment", text: "We never use exclamation marks", scope: "creator" });

    const seen: AIRequest[] = [];
    await generateDraft(a.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).toContain("Dry and wry.");
    expect(lastPrompt(seen)).toContain("We never use exclamation marks");

    await generateDraft(b.id, "narrative", { provider: recording(seen) });
    expect(lastPrompt(seen)).not.toContain("Dry and wry.");
    expect(lastPrompt(seen)).not.toContain("exclamation");
    expect((await getLearning(harbor.id)).events).toEqual([]);
    expect((await getLearning("studio")).events).toEqual([]);
  });

  it("stops using a preference once it is corrected, retired or forgotten", async () => {
    const a = await wedding("Ana and Theo");
    const b = await wedding("Ivy and Sam");
    await generateDraft(a.id, "narrative", { provider: mock });
    const { preference } = await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "comment", text: "Always mention the weather", scope: "creator" });
    const seen: AIRequest[] = [];

    await editPreference("studio", preference!.id, { text: "Mention the weather only when the notes do" });
    await generateDraft(b.id, "narrative", { provider: recording(seen) });
    expect(lastPrompt(seen)).toContain("Mention the weather only when the notes do");
    expect(lastPrompt(seen)).not.toContain("Always mention the weather");
    const edited = (await getLearning("studio")).preferences[0];
    expect(edited.evidence.map((e) => e.type)).toEqual(["stated", "edited"]);

    await editPreference("studio", preference!.id, { retire: true });
    await generateDraft(b.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).not.toContain("weather");

    await editPreference("studio", preference!.id, { restore: true });
    await forgetPreference("studio", preference!.id);
    await generateDraft(b.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).not.toContain("weather");
    const learning = await getLearning("studio");
    expect(learning.preferences).toEqual([]);
    // The feedback that taught it is erased, so it cannot be inferred again.
    expect(JSON.stringify(learning)).not.toContain("weather");
  });

  it("infers a tentative preference only from the same instruction on two weddings, and a contradiction retires it", async () => {
    const a = await wedding("Ana and Theo");
    const b = await wedding("Ivy and Sam");
    const c = await wedding("Noor and Eli");
    for (const p of [a, b, c]) await generateDraft(p.id, "narrative", { provider: mock });

    const first = await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Cut the line about the dress", scope: "draft" });
    expect(first.preference).toBeNull();
    // The same wedding twice does not count as a pattern.
    expect((await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "reject", text: "cut the dress line", scope: "draft" })).preference).toBeNull();

    const second = await recordFeedback(b.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Cut the dress line please", scope: "draft" });
    expect(second.preference).toMatchObject({ origin: "inferred", strength: "tentative", appliesTo: "narrative" });

    const seen: AIRequest[] = [];
    await generateDraft(c.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).toContain("TENTATIVE PREFERENCES");
    expect(lastPrompt(seen)).toContain("Cut the dress line please");

    const contradicted = await contradictPreference(c.id, second.preference!.id, "narrative", "The dress matters for this couple");
    expect(contradicted.preference?.status).toBe("retired");
    await generateDraft(c.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).not.toContain("dress line");
  });

  it("keeps an explicit preference after a contradiction but flags it for review", async () => {
    const a = await wedding("Ana and Theo");
    await generateDraft(a.id, "narrative", { provider: mock });
    const { preference } = await recordFeedback(a.id, { kind: "narrative", component: "whole", verdict: "comment", text: "I never write about getting ready", scope: "creator" });
    const result = await contradictPreference(a.id, preference!.id, "narrative");
    expect(result.preference).toMatchObject({ origin: "explicit", status: "review" });
    // It no longer applies to this wedding, but still applies elsewhere.
    expect(result.project.excludedPreferences).toEqual([preference!.id]);
    const seen: AIRequest[] = [];
    await generateDraft(a.id, "narrative", { provider: recording(seen), force: true });
    expect(lastPrompt(seen)).not.toContain("getting ready");
    const b = await wedding("Ivy and Sam");
    await generateDraft(b.id, "narrative", { provider: recording(seen) });
    expect(lastPrompt(seen)).toContain("I never write about getting ready");
  });

  it("logs whole-draft approvals with version and whether the creator edited first", async () => {
    const a = await wedding("Ana and Theo");
    await generateDraft(a.id, "narrative", { provider: mock });
    await applyPatch(a.id, { narrative: { approved: true } });
    const current = await getProject(a.id);
    await applyPatch(a.id, { narrative: { text: current.narrative!.text + "\n\nOne more line." } });
    await applyPatch(a.id, { narrative: { approved: true } });
    const approvals = (await getLearning("studio")).events.filter((e) => e.verdict === "approve");
    expect(approvals.map((e) => [e.version, e.edited])).toEqual([
      [1, false],
      [1, true],
    ]);
  });

  it("measures repeated corrections, first-draft approvals and effort to approval", async () => {
    const a = await wedding("Ana and Theo");
    const b = await wedding("Ivy and Sam");
    for (const p of [a, b]) await generateDraft(p.id, "narrative", { provider: mock });
    await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "reject", text: "Too many adjectives", scope: "draft" });
    await recordFeedback(a.id, { kind: "narrative", component: "p1", verdict: "reject", text: "This never happened", scope: "draft", reason: "facts" });
    await reviseDraft(a.id, "narrative", { provider: mock });
    await applyPatch(a.id, { narrative: { approved: true } });
    await recordFeedback(b.id, { kind: "narrative", component: "p1", verdict: "reject", text: "too many adjectives again", scope: "draft" });
    await applyPatch(b.id, { narrative: { approved: true } });

    const metrics = await creatorMetrics("studio");
    expect(metrics.shoots.map((w) => [w.name, w.corrections, w.repeatedCorrections, w.factFlags])).toEqual([
      ["Ana and Theo", 2, 0, 1],
      ["Ivy and Sam", 1, 1, 0],
    ]);
    expect(metrics.shoots[0].approvals[0]).toMatchObject({ kind: "narrative", version: 2, feedbackBefore: 2 });
    expect(metrics.totals).toMatchObject({ approvals: 2, firstDraftApproved: 0, repeatedCorrections: 1, factFlags: 1 });
  });
});

describe("adding a habit yourself", () => {
  useTempDataDir();

  it("settles at once, and writing it again confirms it rather than copying it", async () => {
    const first = await addPreference("studio", "  Always name the venue  ", "blog");
    expect(first).toMatchObject({ text: "Always name the venue", appliesTo: "blog", origin: "explicit", strength: "established", status: "active" });
    await editPreference("studio", first.id, { retire: true });
    const again = await addPreference("studio", "always name the venue", "blog");
    expect(again.id).toBe(first.id);
    expect(again.status).toBe("active");
    const { preferences } = await getLearning("studio");
    expect(preferences.filter((p) => p.text.toLowerCase() === "always name the venue")).toHaveLength(1);
  });

  it("applies to all writing unless told otherwise, and refuses an empty habit", async () => {
    expect((await addPreference("studio", "Short sentences", "nonsense")).appliesTo).toBe("all");
    await expect(addPreference("studio", "   ", "all")).rejects.toThrow(/Write the habit/);
  });
});
