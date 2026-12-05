import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import { buildSaidSection, getLearning, recordFeedback } from "@/lib/learning";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject } from "@/lib/store";
import { answerTone, offerTones, pickTones, rulesIn, setTone, teachVoice, toneViews } from "@/lib/tones";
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
});
