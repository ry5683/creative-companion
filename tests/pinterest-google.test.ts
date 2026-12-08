import { afterEach, describe, expect, it, vi } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import { readLocal, readPin } from "@/lib/postFrame";
import { buildCarouselPrompt } from "@/lib/prompts";
import { applyPatch, generateDraft, parseExtraPlaces } from "@/lib/service";
import { updateSettings } from "@/lib/settings";
import { textProblem } from "@/lib/social/accounts";
import { google } from "@/lib/social/providers/google";
import { pinterest } from "@/lib/social/providers/pinterest";
import { addPhoto, createProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

describe("Pinterest and Google Business Profile", () => {
  useTempDataDir();
  afterEach(() => vi.restoreAllMocks());

  it("asks for a pin and a Google update only when they're among the places", () => {
    const project = { name: "Rosewood", details: [], notes: [], photos: [] } as never;
    expect(buildCarouselPrompt(project, "Story")).not.toContain('"pinterest"');
    const both = buildCarouselPrompt(project, "Story", ["pinterest", "google"]);
    expect(both).toContain('"pinterest":{"title":"...","description":"..."}');
    expect(both).toContain('"google":"..."');
  });

  it("reads the pin and the update from the reply", () => {
    expect(parseExtraPlaces('{"postCaption":"x","pinterest":{"title":"  Fog  wedding ","description":"Soft"},"google":"An update."}')).toEqual({
      pinterest: { title: "Fog wedding", description: "Soft" },
      google: "An update.",
    });
    expect(parseExtraPlaces('{"postCaption":"x"}')).toEqual({});
    expect(parseExtraPlaces("not json")).toEqual({});
  });

  it("reads pins and buttons as the page sends them", () => {
    expect(readPin({ title: "A".repeat(150), link: "rosewood.example" })).toEqual({ title: "A".repeat(100), link: "https://rosewood.example/" });
    expect(readPin({ title: "", link: "javascript:alert(1)" })).toBeNull();
    expect(readLocal({ button: "BOOK", link: "rosewood.example/book" })).toEqual({ button: "BOOK", link: "https://rosewood.example/book" });
    expect(readLocal({ button: "CALL", link: "https://x.example" })).toEqual({ button: "CALL", link: "" });
    expect(readLocal({ button: "DANCE" })).toBeNull();
  });

  it("writes the pin and the update with the social post, and a rewrite keeps the links", async () => {
    await updateSettings({ platforms: ["instagram", "pinterest", "google"] });
    let project = await createProject("Rosewood");
    project = await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    await applyPatch(project.id, { notes: [{ text: "Fog at Rosewood Barn." }] });
    const provider = new MockProvider();
    await generateDraft(project.id, "narrative", { provider });
    project = await generateDraft(project.id, "carousel", { provider });
    expect(project.carousel?.pin?.title).toBe("Placeholder pin: Rosewood");
    expect(project.carousel?.captions?.pinterest).toBeTruthy();
    expect(project.carousel?.captions?.google).toMatch(/^Placeholder update/);

    project = await applyPatch(project.id, { carousel: { pin: { title: "Fog", link: "rosewood.example" }, local: { button: "BOOK", link: "rosewood.example/book" } } });
    project = await generateDraft(project.id, "carousel", { provider, force: true });
    expect(project.carousel?.pin?.link).toBe("https://rosewood.example/");
    expect(project.carousel?.local).toEqual({ button: "BOOK", link: "https://rosewood.example/book" });
  });

  it("needs a photo for a pin", () => {
    expect(textProblem("pinterest", "Words", 0)).toBe("Pinterest needs at least one photo.");
    expect(textProblem("google", "Words", 0)).toBeNull();
  });

  it("pins to the person's board with the title, link and alt text", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      calls.push({ url: String(input), body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(JSON.stringify({ id: "pin1" }), { status: 201 });
    });
    const out = await pinterest.publish(
      { account: { id: "me", name: "Me", handle: "@me", extra: { board: "b1" } }, tokens: { access: "t" } },
      { text: "Words", photos: [{ url: "https://x/a.jpg", alt: "A barn" }], title: "Fog", link: "https://rosewood.example/" },
    );
    expect(out).toEqual({ id: "pin1", url: "https://www.pinterest.com/pin/pin1/" });
    expect(calls[0].url).toBe("https://api.pinterest.com/v5/pins");
    expect(calls[0].body).toEqual({
      board_id: "b1",
      description: "Words",
      title: "Fog",
      link: "https://rosewood.example/",
      alt_text: "A barn",
      media_source: { source_type: "image_url", url: "https://x/a.jpg" },
    });
  });

  it("posts a Google update with its photo and button", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      calls.push({ url: String(input), body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(JSON.stringify({ name: "accounts/1/locations/2/localPosts/3", searchUrl: "https://g.example/p" }), { status: 200 });
    });
    const out = await google.publish(
      { account: { id: "locations/2", name: "Studio", handle: null, extra: { account: "accounts/1" } }, tokens: { access: "t" } },
      { text: "Words", photos: [{ url: "https://x/a.jpg" }], button: "BOOK", link: "https://rosewood.example/book" },
    );
    expect(out.url).toBe("https://g.example/p");
    expect(calls[0].url).toBe("https://mybusiness.googleapis.com/v4/accounts/1/locations/2/localPosts");
    expect(calls[0].body).toMatchObject({
      summary: "Words",
      topicType: "STANDARD",
      media: [{ mediaFormat: "PHOTO", sourceUrl: "https://x/a.jpg" }],
      callToAction: { actionType: "BOOK", url: "https://rosewood.example/book" },
    });
  });
});
