import { describe, expect, it } from "vitest";
import { MAX_BULK_CHANGES, patchFor, reversed, swapEverywhere } from "@/lib/bulkEdit";
import { applyBulk, previewBulk, readBulkRequest } from "@/lib/bulkEditServer";
import { createProject, getProject, updateProject } from "@/lib/store";
import { cleanPlan } from "@/lib/voiceAgent/plan";
import { mockPlan } from "@/lib/voiceAgent/agent";
import type { Project } from "@/lib/types";
import { useTempDataDir } from "./helpers";

/** A shoot with a written social post and TikTok script. */
async function withPosts(name: string, caption: string, approved = false): Promise<Project> {
  const project = await createProject(name);
  return updateProject(project.id, (p) => {
    p.carousel = { approved, generatedAt: "", provider: "mock", concept: "", slides: [{ photoId: null, caption: "Vows at #WeddingPhotography dusk" }], postCaption: caption } as unknown as Project["carousel"];
    p.reel = { approved: false, generatedAt: "", provider: "mock", hook: "Hook", shots: [], caption: "Watch. #weddingphotography", music: "" } as unknown as Project["reel"];
  });
}

describe("Bulk edits", () => {
  useTempDataDir();

  it("swaps a hashtag everywhere, whole words only, any case", async () => {
    const a = await withPosts("Smith wedding", "So happy. #weddingphotography #weddingphotographyuk");
    const changes = swapEverywhere([a], "#weddingphotography", "#elopement");
    expect(changes.map((c) => [c.kind, c.field, c.after])).toEqual([
      ["carousel", "postCaption", "So happy. #elopement #weddingphotographyuk"],
      ["carousel", "slides", "Vows at #elopement dusk"],
      ["reel", "caption", "Watch. #elopement"],
    ]);
    expect(swapEverywhere([a], "  ", "x")).toEqual([]);
  });

  it("saves only what you kept, keeps approval, skips text you changed meanwhile, and undoes", async () => {
    const a = await withPosts("Smith wedding", "So happy. #weddingphotography", true);
    const preview = await previewBulk(readBulkRequest({ find: "#weddingphotography", replace: "#elopement", shoots: [a.id] }));
    if (!("changes" in preview)) throw new Error("expected changes");
    const [caption, slide, reel] = preview.changes;
    // You edit the TikTok caption meanwhile: your edit wins.
    await updateProject(a.id, (p) => {
      p.reel!.caption = "My own words";
    });
    const saved = await applyBulk([caption, slide, reel]);
    expect(saved).toHaveLength(2);
    let after = await getProject(a.id);
    expect(after.carousel).toMatchObject({ postCaption: "So happy. #elopement", approved: true });
    expect(after.carousel!.slides[0].caption).toBe("Vows at #elopement dusk");
    expect(after.reel!.caption).toBe("My own words");
    await applyBulk(reversed(saved));
    after = await getProject(a.id);
    expect(after.carousel!.postCaption).toBe("So happy. #weddingphotography");
    expect(patchFor(after, "blog", saved)).toBeNull();
  });

  it("rewrites every caption in one AI call, and stops when it would change too many", async () => {
    const a = await withPosts("Smith wedding", "First line. Second line.");
    const preview = await previewBulk(readBulkRequest({ rewrite: "shorter", shoots: [a.id] }));
    expect("changes" in preview && preview.changes.map((c) => c.after)).toEqual(["First line.", "Watch."]);
    for (let i = 0; i < MAX_BULK_CHANGES; i++) await withPosts(`Shoot ${i}`, "Caption. More.");
    expect(await previewBulk(readBulkRequest({ rewrite: "shorter" }))).toEqual({ tooMany: expect.any(Number) });
    expect(() => readBulkRequest({})).toThrow();
  });

  it("the voice agent plans them, with only your own shoots", () => {
    const plan = (said: string) => cleanPlan(JSON.parse(mockPlan(`THEY SAID: "${said}"\nPATH: /`)), new Set(), new Set(["s1"]));
    expect(plan("swap #weddingphotography for #elopement everywhere").steps).toEqual([{ swap: "#weddingphotography", with: "#elopement", shoots: [] }]);
    expect(plan("shorten every caption").steps).toEqual([{ rewrite: "shorter", shoots: [] }]);
    expect(cleanPlan({ steps: [{ rewrite: "warmer", shoots: ["s1", "nope"] }] }, new Set(), new Set(["s1"])).steps).toEqual([{ rewrite: "warmer", shoots: ["s1"] }]);
  });
});
