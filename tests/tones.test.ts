import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import { buildSaidSection, getLearning, recordFeedback, updateLearning } from "@/lib/learning";
import { applyRevisions, planRevision, reviseDraft } from "@/lib/revise";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject } from "@/lib/store";
import { deleteProjectCompletely } from "@/lib/deletion";
import { answerTone, asksFor, offerTones, pickTones, rulesIn, setTone, teachVoice, toneById, toneViews } from "@/lib/tones";
import type { CreatorLearning, Project } from "@/lib/types";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const mock = new MockProvider();

async function shoot(name: string) {
  const project = await createProject(name);
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
  await applyPatch(project.id, { notes: [{ text: "The ceremony started late because the ring bearer hid." }] });
  await generateDraft(project.id, "narrative", { provider: mock });
  await applyPatch(project.id, { narrative: { approved: true } });
  await generateDraft(project.id, "carousel", { provider: mock });
  return generateDraft(project.id, "blog", { provider: mock });
}

/** A reviewed shoot moves the clock (rests count in shoots). */
async function reviewed(name: string) {
  const p = await shoot(name);
  await recordFeedback(p.id, { kind: "carousel", component: "whole", verdict: "approve" });
  return p;
}

describe("rules said straight out", () => {
  it("settle from plain words", () => {
    expect(rulesIn("Please never use the word stunning. No exclamation marks, and I like it short.")).toEqual([
      'Never use "stunning".',
      "No exclamation marks.",
      "Keep it short.",
    ]);
    expect(rulesIn("We had a lovely day at the lake.")).toEqual([]);
    // One rule for each, not a "Never use" copy as well.
    expect(rulesIn("I never use exclamation marks. Don't use emoji or hashtags.")).toEqual(["No exclamation marks.", "No emoji.", "No hashtags."]);
    expect(rulesIn("Please don't keep it short. I want more detail.")).toEqual([]);
  });
});

describe("tone offers", () => {
  useTempDataDir();

  it("offers at most two a shoot, one per open draft, and keeps them across reloads", async () => {
    const p = await shoot("Ana and Theo");
    const first = await offerTones(p.id);
    expect(first.length).toBe(2);
    expect(new Set(first.map((o) => o.kind)).size).toBe(2);
    expect(await offerTones(p.id)).toEqual(first);
  });

  it("rests a tone after Not now, retires it after three in a row, and lets your own words bring it back", async () => {
    let learning: CreatorLearning = { preferences: [], events: [] };
    const p = await shoot("Mia");
    const tone = (await offerTones(p.id))[0];
    await answerTone(p.id, tone.tone, tone.kind, "no");
    learning = await getLearning("studio");
    expect(toneViews(learning).find((t) => t.id === tone.tone)?.status).toBe("resting");

    // Not now to everything on later shoots, until it has been passed on three times in a row.
    for (let i = 0; i < 30 && toneViews(await getLearning("studio")).find((t) => t.id === tone.tone)?.status !== "retired"; i++) {
      const q = await reviewed(`Shoot ${i}`);
      for (const o of await offerTones(q.id)) await answerTone(q.id, o.tone, o.kind, "no");
    }
    learning = await getLearning("studio");
    expect(toneViews(learning).find((t) => t.id === tone.tone)?.status).toBe("retired");

    // Asking for it yourself three times brings it back, with a reason.
    const fresh = await shoot("Back");
    learning = await getLearning("studio");
    const asks: Record<string, string> = { punchier: "make it punchier", warmer: "warmer please", story: "tell the story", playful: "more playful", lens: "behind the scenes", understated: "tone it down" };
    const words = asks[tone.tone];
    const nudged: CreatorLearning = {
      ...learning,
      events: [...learning.events, ...[1, 2, 3].map((i) => ({ ...learning.events[0], id: `x${i}`, at: new Date(Date.now() + i * 1000).toISOString(), verdict: "comment" as const, text: words }))],
    };
    const back = pickTones(nudged, fresh as Project).find((o) => o.tone === tone.tone);
    expect(back?.why).toMatch(/yourself lately/);
  });

  it("settles a tone after yes on three shoots", async () => {
    let settledText = "";
    for (const name of ["One", "Two", "Three"]) {
      const p = await shoot(name);
      const r = await answerTone(p.id, "warmer", "blog", "yes");
      if (r.settled) settledText = r.settled.text;
    }
    expect(settledText).toMatch(/^Write it warmer/);
    const learning = await getLearning("studio");
    expect(toneViews(learning).find((t) => t.id === "warmer")?.status).toBe("settled");
    expect(learning.preferences.some((p) => p.text === settledText && p.strength === "established")).toBe(true);
  });

  it("counts an answered offer once, and leaves the tone's instruction on the draft", async () => {
    const p = await shoot("Twice");
    const r = await answerTone(p.id, "warmer", "blog", "yes");
    expect(r.project.instructions?.filter((i) => i.kind === "blog" && !i.usedAt).length).toBe(1);
    await answerTone(p.id, "warmer", "blog", "yes");
    await answerTone(p.id, "warmer", "blog", "no");
    const s = (await getLearning("studio")).tones?.warmer;
    expect(s?.liked).toBe(1);
    expect(s?.passed).toBe(0);
    // The companion's suggestion isn't your own feedback: no events, no habit.
    const learning = await getLearning("studio");
    expect(learning.events.some((e) => /warmer/i.test(e.text))).toBe(false);
  });

  it("unsettles a tone when its preference is stopped, and forgets deleted shoots", async () => {
    const ids: string[] = [];
    for (const name of ["A", "B", "C"]) {
      const p = await shoot(name);
      ids.push(p.id);
      await answerTone(p.id, "warmer", "blog", "yes");
    }
    let learning = await getLearning("studio");
    const s = learning.tones!.warmer!;
    const pref = learning.preferences.find((x) => x.id === s.settled)!;
    pref.status = "retired";
    expect(toneViews(learning).find((t) => t.id === "warmer")?.status).toBe("retired");
    pref.status = "active";

    await deleteProjectCompletely(ids[0]);
    learning = await getLearning("studio");
    expect(learning.tones?.warmer?.likedOn).toEqual(ids.slice(1));
    expect(learning.tones?.warmer?.settled).toBeUndefined();
    expect(learning.preferences.some((x) => x.id === pref.id)).toBe(false);
  });

  it("keeps a remembered tone when a shoot is deleted, and lifts a retirement whose Not nows are gone", async () => {
    const ids: string[] = [];
    for (const name of ["D", "E", "F"]) {
      const p = await shoot(name);
      ids.push(p.id);
      await answerTone(p.id, "warmer", "blog", "yes");
      await answerTone(p.id, "playful", "carousel", "no");
    }
    let learning = await getLearning("studio");
    expect(learning.tones?.playful?.retired).toBe(true);
    const id = learning.tones!.warmer!.settled!;
    await updateLearning("studio", (l) => {
      l.preferences.find((x) => x.id === id)!.origin = "explicit";
    });
    await deleteProjectCompletely(ids[0]);
    learning = await getLearning("studio");
    expect(learning.tones?.warmer?.settled).toBe(id);
    expect(learning.preferences.some((x) => x.id === id)).toBe(true);
    expect(learning.tones?.playful).toMatchObject({ streak: 2, retired: false });
  });

  it("rewrites only the words for a tone: photos and their order stay", async () => {
    const p = await shoot("Words");
    await answerTone(p.id, "punchier", "carousel", "yes");
    const after = await reviseDraft(p.id, "carousel", { provider: mock, wordsOnly: true });
    expect(after.carousel!.slides.map((x) => x.photoId)).toEqual(p.carousel!.slides.map((x) => x.photoId));
    expect(after.carousel!.version).toBe((p.carousel!.version ?? 1) + 1);
  });

  it("doesn't count an empty words-only reply as a revision", async () => {
    const p = await shoot("Empty");
    await answerTone(p.id, "punchier", "carousel", "yes");
    const { getProject } = await import("@/lib/store");
    const project = await getProject(p.id);
    const plan = planRevision(project, "carousel", true);
    const onlySlides = { ...plan, targets: plan.targets.filter((t) => t.id === "slides") };
    expect(() => applyRevisions(project, "carousel", onlySlides, JSON.stringify({ revisions: { slides: [] } }))).toThrow(/did not return/);
  });

  it("works out a decline streak in the order you answered", async () => {
    const shoots: Project[] = [];
    for (const name of ["G", "H", "I", "J"]) shoots.push(await shoot(name));
    // Offered on G first, answered last (yes); H, I, J were declined before that.
    await updateLearning("studio", (l) => {
      l.tones = { story: { liked: 0, likedOn: [], passed: 0, streak: 0, restUntil: 0, offered: shoots.map((p) => ({ projectId: p.id, kind: "blog" as const })) } };
    });
    for (const p of shoots.slice(1)) await answerTone(p.id, "story", "blog", "no");
    // Answers are ordered by time; make sure the yes lands on a later millisecond.
    await new Promise((r) => setTimeout(r, 5));
    await answerTone(shoots[0].id, "story", "blog", "yes");
    await deleteProjectCompletely(shoots[1].id);
    const s = (await getLearning("studio")).tones?.story;
    expect(s).toMatchObject({ streak: 0, retired: false });
  });

  it("adds a tone's instruction once, and not after Not now", async () => {
    const p = await shoot("Once");
    await answerTone(p.id, "warmer", "blog", "no");
    const r = await answerTone(p.id, "warmer", "blog", "yes");
    expect(r.project.instructions ?? []).toEqual([]);
    const q = await shoot("Again");
    await answerTone(q.id, "story", "blog", "yes");
    const again = await answerTone(q.id, "story", "blog", "yes");
    expect(again.project.instructions?.length).toBe(1);
  });

  it("doesn't count a negated mention as asking for a tone", () => {
    const warmer = toneById("warmer")!;
    expect(asksFor("Do not make it warmer.", warmer)).toBe(false);
    expect(asksFor("not so warm please", warmer)).toBe(false);
    expect(asksFor("Can it be a bit warmer?", warmer)).toBe(true);
    expect(asksFor("No hashtags. Make it warmer.", warmer)).toBe(true);
  });

  it("never offers a tone you turned off", async () => {
    for (const t of ["punchier", "warmer", "story", "playful", "lens"]) await setTone("studio", t, "off");
    const p = await shoot("Off");
    const offers = await offerTones(p.id);
    expect(offers.every((o) => o.tone === "understated")).toBe(true);
  });
});

describe("Teach me", () => {
  useTempDataDir();

  it("keeps what you said for the prompts and settles rules at once", async () => {
    const r = await teachVoice("studio", "Honestly the best part was the rain. Never use the word magical.", "said");
    expect(r.rules.map((p) => p.text)).toEqual(['Never use "magical".']);
    const learning = await getLearning("studio");
    expect(learning.said?.[0].how).toBe("said");
    expect(buildSaidSection(learning)).toContain("the best part was the rain");
    expect(buildSaidSection({ preferences: [], events: [] })).toBe("");
  });

  it("promotes a matching habit to a rule you stated, for all writing", async () => {
    await teachVoice("studio", "Keep it short.", "typed");
    let learning = await getLearning("studio");
    const pref = learning.preferences[0];
    expect(pref.text).toBe("Keep it short.");
    await updateLearning("studio", (l) => {
      Object.assign(l.preferences[0], { origin: "inferred", strength: "tentative", appliesTo: "carousel" });
    });
    const r = await teachVoice("studio", "I like it short, always.", "typed");
    expect(r.rules.map((p) => p.text)).toEqual(["Keep it short."]);
    learning = await getLearning("studio");
    expect(learning.preferences.length).toBe(1);
    expect(learning.preferences[0]).toMatchObject({ origin: "explicit", strength: "established", appliesTo: "all" });
    expect(learning.preferences[0].evidence.length).toBe(2);
  });
});
