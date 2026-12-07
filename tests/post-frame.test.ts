import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import { parseKit, kitFraming } from "@/lib/kit";
import { captionFor, cropBox, fitCaption, focusOf, frameOf, readCaptions, readFocus } from "@/lib/postFrame";
import { applyPatch, generateDraft } from "@/lib/service";
import { wordsOnlyLink, maxPhotosFor } from "@/lib/shareToApp";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/** Framing the post's photos and giving platforms their own words (lib/postFrame), and how they reach the phone. */

describe("cropBox", () => {
  it("keeps the whole height of a landscape photo in a portrait frame, sliding across with the focus", () => {
    expect(cropBox(6000, 4000, 4 / 5, { x: 0.5, y: 0.5 })).toEqual({ sx: 1400, sy: 0, sw: 3200, sh: 4000 });
    expect(cropBox(6000, 4000, 4 / 5, { x: 0, y: 0.5 }).sx).toBe(0);
    expect(cropBox(6000, 4000, 4 / 5, { x: 1, y: 0.5 }).sx).toBe(2800);
  });

  it("keeps the whole width of a portrait photo in a landscape frame, sliding down with the focus", () => {
    const box = cropBox(4000, 6000, 1.91, { x: 0.5, y: 1 });
    expect(box.sw).toBe(4000);
    expect(box.sh).toBe(Math.round(4000 / 1.91));
    expect(box.sy).toBe(6000 - box.sh);
  });
});

describe("fitCaption", () => {
  it("leaves a caption that already fits alone", () => {
    expect(fitCaption("  Short and sweet.  ", 280)).toBe("Short and sweet.");
  });

  it("keeps whole sentences that fit, then hashtags while there is room", () => {
    const text = `${"A long first sentence about the garden ceremony at dusk. ".repeat(3)}And one more that will not fit at all because it is long. #weddings #garden`;
    const out = fitCaption(text, 200);
    expect([...out].length).toBeLessThanOrEqual(200);
    expect(out.startsWith("A long first sentence")).toBe(true);
    expect(out).not.toContain("one more");
    expect(out).toContain("#weddings");
  });

  it("cuts one very long sentence at a word, with an ellipsis", () => {
    const out = fitCaption(`${"word ".repeat(100)}end`, 50);
    expect([...out].length).toBeLessThanOrEqual(50);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });
});

describe("reading what the browser sends", () => {
  it("keeps crop positions only for this shoot's photos, clamped, and drops centered ones", () => {
    expect(readFocus({ a: { x: 2, y: -1 }, b: { x: 0.5, y: 0.5 }, z: { x: 0.1, y: 0.1 }, c: { x: "1" } }, ["a", "b", "c"])).toEqual({
      a: { x: 1, y: 0 },
    });
    expect(readFocus(["a"], ["a"])).toEqual({});
  });

  it("keeps known platforms' captions, and treats an empty one as using the main caption", () => {
    expect(readCaptions({ x: "Short.", bluesky: "  ", tiktok: "no", threads: 4 })).toEqual({ x: "Short." });
  });

  it("falls back to portrait, centered, and the main caption", () => {
    expect(frameOf(null)).toBe("portrait");
    expect(focusOf({}, "a")).toEqual({ x: 0.5, y: 0.5 });
    expect(captionFor({ postCaption: "Main", captions: { x: "Own" } }, "x")).toBe("Own");
    expect(captionFor({ postCaption: "Main", captions: { x: "Own" } }, "instagram")).toBe("Main");
  });
});

describe("share links", () => {
  it("prefill the words only where the app takes them that way", () => {
    expect(wordsOnlyLink("x", "Hi & bye")).toBe("https://x.com/intent/tweet?text=Hi%20%26%20bye");
    expect(wordsOnlyLink("threads", "Hi")).toBe("https://www.threads.com/intent/post?text=Hi");
    expect(wordsOnlyLink("bluesky", "Hi")).toBe("https://bsky.app/intent/compose?text=Hi");
    expect(wordsOnlyLink("instagram", "Hi")).toBeNull();
    expect(wordsOnlyLink("tiktok", "Hi")).toBeNull();
  });

  it("send no more photos than the app takes", () => {
    expect(maxPhotosFor("x")).toBe(20);
    expect(maxPhotosFor("bluesky")).toBe(4);
    expect(maxPhotosFor("instagram")).toBe(20);
    expect(maxPhotosFor("tiktok")).toBe(35);
  });
});

describe("saving the framing", () => {
  useTempDataDir();
  const mock = new MockProvider();

  async function shoot() {
    const project = await createProject("Garden wedding");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    await applyPatch(project.id, { notes: [{ text: "A garden ceremony." }] });
    await generateDraft(project.id, "narrative", { provider: mock });
    await generateDraft(project.id, "carousel", { provider: mock });
    return getProject(project.id);
  }

  it("saves frame, crop and per-platform words, and un-approves the post when they change", async () => {
    const project = await shoot();
    const photoId = project.photos[0].id;
    await applyPatch(project.id, { carousel: { approved: true } });
    const after = await applyPatch(project.id, {
      carousel: { frame: "square", focus: { [photoId]: { x: 0.2, y: 0.5 }, other: { x: 0, y: 0 } }, captions: { x: "Short." } },
    });
    expect(after.carousel).toMatchObject({ frame: "square", focus: { [photoId]: { x: 0.2, y: 0.5 } }, captions: { x: "Short." }, approved: false });
    expect(after.carousel?.focus).not.toHaveProperty("other");

    const reset = await applyPatch(project.id, { carousel: { frame: "portrait", focus: {}, captions: { x: "" } } });
    expect(reset.carousel).not.toHaveProperty("frame");
    expect(reset.carousel).not.toHaveProperty("focus");
    expect(reset.carousel).not.toHaveProperty("captions");
  });

  it("refuses a frame it doesn't know, keeping the one saved", async () => {
    const project = await shoot();
    await applyPatch(project.id, { carousel: { frame: "square" } });
    const after = await applyPatch(project.id, { carousel: { frame: "panorama" } });
    expect(after.carousel?.frame).toBe("square");
  });

  it("keeps the framing when the post is written again, but not the old per-platform words", async () => {
    const project = await shoot();
    const photoId = project.photos[0].id;
    await applyPatch(project.id, { carousel: { frame: "landscape", focus: { [photoId]: { x: 0, y: 1 } }, captions: { x: "Old." } } });
    await generateDraft(project.id, "carousel", { provider: mock, force: true });
    const again = await getProject(project.id);
    expect(again.carousel).toMatchObject({ frame: "landscape", focus: { [photoId]: { x: 0, y: 1 } } });
    expect(again.carousel).not.toHaveProperty("captions");
  });

  it("carries the framing into the phone's kit, in posting order", async () => {
    const project = await shoot();
    const photoId = project.photos[0].id;
    const saved = await applyPatch(project.id, { carousel: { frame: "square", focus: { [photoId]: { x: 0.1, y: 0.9 } }, captions: { bluesky: "Hi" } } });
    expect(kitFraming(saved, [photoId])).toEqual({ frame: "square", focus: [{ x: 0.1, y: 0.9 }], captions: { bluesky: "Hi" } });
  });
});

describe("parseKit framing", () => {
  const STORE = "https://abc.supabase.co";
  const photo = `${STORE}/storage/v1/object/sign/photos/u/a.jpg?token=x`;
  const kit = { v: 1, name: "N", caption: "Hi", platforms: ["instagram"], photos: [photo], expiresAt: "2026-11-29T00:00:00Z" };

  it("reads frame, crops and captions, and ignores crops that don't line up with the photos", () => {
    expect(parseKit({ ...kit, frame: "square", focus: [{ x: 3, y: 0.2 }], captions: { x: "Short" } }, STORE)).toMatchObject({
      frame: "square",
      focus: [{ x: 1, y: 0.2 }],
      captions: { x: "Short" },
    });
    const odd = parseKit({ ...kit, frame: "huge", focus: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, STORE);
    expect(odd).not.toHaveProperty("frame");
    expect(odd).not.toHaveProperty("focus");
  });
});
