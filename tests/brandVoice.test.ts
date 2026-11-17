import { readdir } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildSamplesSection, runComparison } from "../experiments/brand-voice/compare";
import { MockProvider } from "@/lib/ai/mock";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import {
  VOICE_SYSTEM_PROMPT,
  activeProfile,
  applyBrandVoicePatch,
  buildVoicePrompt,
  buildVoiceSection,
  deleteProfile,
  extractProfile,
  findSampleLeaks,
  getBrandVoice,
  parseProfile,
  sampleSpecifics,
} from "@/lib/brandVoice";
import { buildBlogPrompt, buildCarouselPrompt, buildNarrativePrompt } from "@/lib/prompts";
import { applyPatch, generateDraft } from "@/lib/service";
import { addPhoto, createProject, dataDir, getProject } from "@/lib/store";
import type { VoiceProfile } from "@/lib/types";
import { findUnconfirmedInProject } from "@/lib/verify";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

// Invented samples. No real studio's writing belongs in this repository.
const SAMPLES = [
  {
    kind: "blog",
    text: "We don't believe in a wedding rulebook. When Odalys and Bram asked whether a bowling alley in Fresno could work, we said yes before they finished the question. If you love it, it belongs at your wedding. Pull from what already makes you two laugh and work backwards from there.",
  },
  {
    kind: "caption",
    text: "In real time this was a thirty second joke. Bram's aunt saw an empty dance floor, heard Tambora start, and handed us her drink. 2031 is filling up, but we still have room for your kind of chaos 😉",
  },
];

const PROFILE: VoiceProfile = {
  tone: "Playful and direct. Writes as we. Talks to the reader as you.",
  vocabulary: "Everyday words, the occasional slang term.",
  sentences: "Short declaratives, then one long sentence that runs on purpose.",
  storytelling: "Starts from one small moment and widens out.",
  avoid: "timeless\nfairytale\nspecial day",
  blog: {
    conventions: "BLOG-ONLY: a question to the reader in the first lines.",
    openings: "When [couple] asked whether [idea] could work, we said yes.",
    closings: "If you love it, it belongs at your wedding.",
  },
  caption: {
    conventions: "CAPTION-ONLY: one winking emoji at most, at the very end.",
    openings: "In real time this was [small moment].",
    closings: "[year] is filling up, but we still have room.",
  },
};

const PROFILE_JSON = JSON.stringify({ ...PROFILE, avoid: ["timeless", "fairytale", "special day"] });

function scripted(replies: Record<string, string>, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return replies[request.kind];
    },
  };
}

const DRAFTS = {
  narrative: JSON.stringify({ paragraphs: [{ text: "Maya laughed through the vows.", basis: ["N1"] }] }),
  carousel: JSON.stringify({ concept: "The day.", slides: [{ photo: "P1", caption: "First look." }], postCaption: "A caption." }),
  blog: JSON.stringify({ title: "Maya and Jordan", body: "## The day\n\nMaya laughed through the vows." }),
};

async function approvedProject() {
  const project = await createProject("Maya and Jordan");
  await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "first-look.jpg" });
  await applyPatch(project.id, {
    details: [{ label: "Couple", value: "Maya and Jordan" }],
    notes: [{ text: "Maya laughed through the vows." }],
  });
  await generateDraft(project.id, "narrative", { provider: scripted(DRAFTS), voice: null });
  return applyPatch(project.id, { narrative: { approved: true } });
}

async function approvedVoice() {
  await applyBrandVoicePatch({ samples: SAMPLES });
  await extractProfile({ provider: scripted({ voice: PROFILE_JSON }) });
  return applyBrandVoicePatch({ approved: true });
}

describe("brand voice profile", () => {
  useTempDataDir();

  it("starts empty and leaves generation exactly as it was", async () => {
    expect(await getBrandVoice()).toMatchObject({ samples: [], profile: null, approved: false });
    expect(await activeProfile()).toBeNull();

    const project = await createProject("Maya and Jordan");
    await applyPatch(project.id, { notes: [{ text: "Maya laughed through the vows." }] });
    const seen: AIRequest[] = [];
    const drafted = await generateDraft(project.id, "narrative", { provider: scripted(DRAFTS, seen) });
    expect(seen[0].user).toBe(buildNarrativePrompt(await getProject(project.id).then((p) => ({ ...p, narrative: null }))));
    expect(seen[0].user).not.toContain("STUDIO VOICE");
    expect(drafted.narrative?.usedVoice).toBeUndefined();
  });

  it("needs at least two real samples before writing a profile", async () => {
    await applyBrandVoicePatch({ samples: [SAMPLES[0], { kind: "caption", text: "too short" }] });
    await expect(extractProfile({ provider: scripted({ voice: PROFILE_JSON }) })).rejects.toMatchObject({
      status: 400,
      code: "NOT_ENOUGH_SAMPLES",
    });
  });

  it("writes a profile from labelled samples and keeps it unapproved", async () => {
    await applyBrandVoicePatch({ samples: SAMPLES });
    const seen: AIRequest[] = [];
    const voice = await extractProfile({ provider: scripted({ voice: PROFILE_JSON }, seen) });

    expect(seen[0].kind).toBe("voice");
    expect(seen[0].system).toBe(VOICE_SYSTEM_PROMPT);
    expect(seen[0].user).toContain("SAMPLE 1 (BLOG)");
    expect(seen[0].user).toContain("SAMPLE 2 (CAPTION)");
    expect(seen[0].images).toEqual([]);

    expect(voice.profile).toEqual(PROFILE);
    expect(voice.generated).toEqual(PROFILE);
    expect(voice.approved).toBe(false);
    expect(voice.provider).toBe("scripted");
    // Unapproved means unused.
    expect(await activeProfile()).toBeNull();
    // Stored with the rest of the local data, in one file.
    expect(await readdir(dataDir())).toContain("studio.json");
  });

  it("tells the profile writer to strip facts and keep blog and caption habits apart", () => {
    expect(VOICE_SYSTEM_PROMPT).toMatch(/Never carry a fact over/);
    expect(VOICE_SYSTEM_PROMPT).toMatch(/placeholder/);
    expect(VOICE_SYSTEM_PROMPT).toMatch(/BLOG or CAPTION/);
    expect(buildVoicePrompt(SAMPLES.map((s, i) => ({ id: String(i), kind: s.kind as "blog", text: s.text })))).toContain('"caption":{');
  });

  it("rejects a reply it cannot read", () => {
    expect(() => parseProfile("Sorry, I cannot help.")).toThrowError(/could not read/);
    expect(() => parseProfile("{}")).toThrowError(/could not read/);
  });

  it("lets the photographer edit the profile, which withdraws approval", async () => {
    await approvedVoice();
    expect(await activeProfile()).toEqual(PROFILE);

    const edited = await applyBrandVoicePatch({ profile: { ...PROFILE, tone: "Dry. Writes as we." } });
    expect(edited.profile?.tone).toBe("Dry. Writes as we.");
    expect(edited.generated?.tone).toBe(PROFILE.tone);
    expect(edited.approved).toBe(false);
    expect(await activeProfile()).toBeNull();

    // Saving the same text again does not withdraw a fresh approval.
    await applyBrandVoicePatch({ approved: true });
    expect((await applyBrandVoicePatch({ profile: edited.profile })).approved).toBe(true);
  });

  it("will not overwrite an edited or approved profile without confirmation", async () => {
    await approvedVoice();
    const provider = scripted({ voice: PROFILE_JSON });
    await expect(extractProfile({ provider })).rejects.toMatchObject({ status: 409, code: "PROFILE_HAS_EDITS" });
    const replaced = await extractProfile({ provider, force: true });
    expect(replaced.approved).toBe(false);
  });

  it("removing the profile keeps the samples and returns to the default voice", async () => {
    await approvedVoice();
    const voice = await deleteProfile();
    expect(voice.profile).toBeNull();
    expect(voice.samples).toHaveLength(2);
    expect(await activeProfile()).toBeNull();
    await expect(applyBrandVoicePatch({ approved: true })).rejects.toMatchObject({ status: 400 });
  });

  it("guides drafts with the approved profile and never sends the samples", async () => {
    const project = await approvedProject();
    await approvedVoice();
    const seen: AIRequest[] = [];
    const provider = scripted(DRAFTS, seen);

    const withBlog = await generateDraft(project.id, "blog", { provider });
    const withCarousel = await generateDraft(project.id, "carousel", { provider });
    await generateDraft(project.id, "narrative", { provider, force: true });
    const [blog, carousel, narrative] = seen.map((request) => request.user);

    // The facts and the task are untouched; the style section comes after.
    const current = await getProject(project.id);
    expect(blog.startsWith(buildBlogPrompt(current, project.narrative!.text))).toBe(true);
    expect(carousel.startsWith(buildCarouselPrompt(current, project.narrative!.text))).toBe(true);

    for (const prompt of [blog, carousel, narrative]) {
      expect(prompt).toContain("STUDIO VOICE");
      expect(prompt).toContain("Playful and direct");
      expect(prompt).toContain("Avoid: timeless | fairytale | special day");
      expect(prompt).toContain("Nothing in it is a fact about this wedding");
      expect(prompt).toContain("never overrides rules 1, 2, 3, 5 and 6");
      expect(prompt).toContain("Do not add asides, opinions, compliments or jokes that are not in the notes");
      for (const sample of SAMPLES) expect(prompt).not.toContain(sample.text.slice(0, 40));
      expect(prompt).not.toMatch(/Odalys|Bram|Fresno|Tambora|2031/);
    }

    // Blog and caption conventions go only where they belong.
    expect(blog).toContain("BLOG-ONLY");
    expect(blog).not.toContain("CAPTION-ONLY");
    expect(carousel).toContain("CAPTION-ONLY");
    expect(carousel).not.toContain("BLOG-ONLY");
    expect(narrative).not.toMatch(/BLOG-ONLY|CAPTION-ONLY/);

    expect(withBlog.blog?.usedVoice).toBe(true);
    expect(withCarousel.carousel?.usedVoice).toBe(true);
  });

  it("leaves out empty profile fields and adds nothing for an empty profile", () => {
    const empty = { conventions: "", openings: "", closings: "" };
    const blank: VoiceProfile = { tone: "", vocabulary: "", sentences: "", storytelling: "", avoid: "", blog: empty, caption: empty };
    expect(buildVoiceSection(blank, "blog")).toBe("");
    const section = buildVoiceSection({ ...blank, tone: "Dry." }, "blog");
    expect(section).toContain("Tone: Dry.");
    expect(section).not.toMatch(/Vocabulary|opening patterns/);
  });

  it("finds names and years from the samples, not ordinary sentence openers", async () => {
    const voice = await applyBrandVoicePatch({ samples: SAMPLES });
    const specifics = sampleSpecifics(voice.samples);
    expect(specifics).toEqual(expect.arrayContaining(["Odalys", "Bram", "Fresno", "Tambora", "2031"]));
    for (const word of ["We", "When", "If", "In"]) expect(specifics).not.toContain(word);
    // "Pull" only ever opens a sentence in the samples, so it is not treated
    // as a name unless the text capitalises it as one.
    expect(findSampleLeaks(voice.samples, "Tells couples to pull from what they love.")).toEqual([]);

    expect(findSampleLeaks(voice.samples, "Opens like the Fresno post; mentions bram's aunt.")).toEqual(["Bram", "Fresno"]);
    expect(findSampleLeaks(voice.samples, "Opens from one small moment and widens out.")).toEqual([]);
    // A partial word is not a match.
    expect(findSampleLeaks(voice.samples, "Brambles lined the path.")).toEqual([]);
  });

  it("never treats the profile or samples as confirmed facts about a wedding", async () => {
    const project = await approvedProject();
    await approvedVoice();
    const flags = findUnconfirmedInProject(await getProject(project.id), "Maya danced with Bram in Fresno.");
    expect(flags.map((flag) => flag.phrase)).toEqual(expect.arrayContaining(["Bram", "Fresno"]));
  });

  it("the placeholder writer can stand in for the profile step", async () => {
    await applyBrandVoicePatch({ samples: SAMPLES });
    const voice = await extractProfile({ provider: new MockProvider() });
    expect(voice.profile?.tone).toMatch(/Placeholder/);
    expect(voice.provider).toBe("mock");
  });
});

describe("brand voice comparison experiment", () => {
  useTempDataDir();

  it("writes three blind versions of each piece from identical facts", async () => {
    const project = await approvedProject();
    await approvedVoice();
    const seen: AIRequest[] = [];
    const out = await runComparison({ projectId: project.id, provider: scripted(DRAFTS, seen), outDir: `${dataDir()}/out` });

    expect((await readdir(out)).sort()).toEqual([
      "blog-1.md", "blog-2.md", "blog-3.md", "carousel-1.md", "carousel-2.md", "carousel-3.md", "key.json", "review.md",
    ]);
    expect(seen).toHaveLength(6);

    const base = buildBlogPrompt(await getProject(project.id), project.narrative!.text);
    const blogs = seen.filter((request) => request.kind === "blog").map((request) => request.user);
    // Every version starts from the same facts and task.
    for (const prompt of blogs) expect(prompt.startsWith(base)).toBe(true);
    expect(blogs.filter((prompt) => prompt === base)).toHaveLength(1);
    expect(blogs.filter((prompt) => prompt.includes("STUDIO VOICE"))).toHaveLength(1);
    expect(blogs.filter((prompt) => prompt.includes("STUDIO WRITING SAMPLES"))).toHaveLength(1);

    // Nothing was saved to the project.
    expect((await getProject(project.id)).blog).toBeNull();
  });

  it("refuses to run without an approved narrative and an approved profile", async () => {
    const project = await approvedProject();
    const provider = scripted(DRAFTS);
    await expect(runComparison({ projectId: project.id, provider, outDir: `${dataDir()}/out` })).rejects.toThrow(/brand voice profile/);
    expect(buildSamplesSection([{ id: "1", kind: "blog", text: "x" }])).toMatch(/Never reuse a name/);
  });
});
