import { describe, expect, it } from "vitest";
import { kitPagePath, parseKit, readKitParams } from "@/lib/kit";
import { makeKit } from "@/lib/kitServer";
import { createProject, deleteProject, updateProject } from "@/lib/store";
import { useTempDataDir } from "./helpers";

const USER = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const STORE = "https://abc.supabase.co";
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJ1cmwiOiJraXRzIn0.c2lnbmF0dXJl";

describe("kit links", () => {
  it("round-trip a stored kit's place and token", () => {
    const page = kitPagePath(`${USER}/${PROJECT}.json`, TOKEN);
    const url = new URL(page, "https://creative-companion.app");
    expect(url.pathname).toBe("/kit");
    expect(readKitParams(url.searchParams.get("k"), url.searchParams.get("t"))).toEqual({
      path: `${USER}/${PROJECT}.json`,
      token: TOKEN,
    });
  });

  it("refuse anything that could reach another file", () => {
    expect(readKitParams(`../${PROJECT}`, TOKEN)).toBeNull();
    expect(readKitParams(`${USER}/${PROJECT}/x`, TOKEN)).toBeNull();
    expect(readKitParams(`${USER}/${PROJECT}`, "bad token!")).toBeNull();
    expect(readKitParams(null, TOKEN)).toBeNull();
  });
});

describe("parseKit", () => {
  const photo = `${STORE}/storage/v1/object/sign/photos/${USER}/uploads/${PROJECT}/a.jpg?token=x`;
  const kit = { v: 1, name: "Ana and Theo", caption: "Hi", platforms: ["instagram", "x"], photos: [photo], expiresAt: "2026-11-29T00:00:00Z" };

  it("accepts a kit whose photos are in the app's own photo storage", () => {
    expect(parseKit(kit, STORE)).toMatchObject({ name: "Ana and Theo", platforms: ["instagram", "x"], photos: [photo] });
  });

  it("refuses photo links anywhere else, and malformed kits", () => {
    expect(parseKit({ ...kit, photos: ["https://evil.example/a.jpg"] }, STORE)).toBeNull();
    expect(parseKit({ ...kit, photos: [`${STORE}/storage/v1/object/sign/kits/x.json`] }, STORE)).toBeNull();
    expect(parseKit({ ...kit, v: 2 }, STORE)).toBeNull();
    expect(parseKit("nope", STORE)).toBeNull();
  });

  it("carries the reel and blog post, with reel photos held to the same rule", () => {
    const reel = { caption: "Reel caption", music: "Slow piano", photos: [photo], script: [{ text: "Hook", voiceover: "Say this", seconds: 2.5 }] };
    const blog = { title: "A garden wedding", body: "## The vows\nShort." };
    expect(parseKit({ ...kit, reel, blog }, STORE)).toMatchObject({ reel, blog });
    expect(parseKit({ ...kit, reel: { ...reel, photos: ["https://evil.example/b.jpg"] } }, STORE)).toBeNull();
    expect(parseKit(kit, STORE)?.reel).toBeUndefined();
  });

  it("carries each beat's role, camera move, sound cue and photo, the hook, cover and captions", () => {
    const reel = {
      caption: "Reel caption",
      music: "Slow piano",
      photos: [photo],
      hook: "Fog lifted",
      captions: true,
      cover: { photo, text: "Fog lifted" },
      script: [{ text: "Hook", voiceover: "Say this", seconds: 2.5, role: "hook", camera: "punch", sound: "Whoosh", photo: 0 }],
    };
    expect(parseKit({ ...kit, reel }, STORE)?.reel).toEqual(reel);
    // Unknown roles and moves, and photo numbers past the end, are dropped; a cover photo elsewhere is refused.
    const odd = parseKit({ ...kit, reel: { ...reel, script: [{ ...reel.script[0], role: "dance", camera: "zoom", photo: 3 }] } }, STORE);
    expect(odd?.reel?.script[0]).toEqual({ text: "Hook", voiceover: "Say this", seconds: 2.5, sound: "Whoosh" });
    expect(parseKit({ ...kit, reel: { ...reel, cover: { photo: "https://evil.example/c.jpg", text: "" } } }, STORE)).toBeNull();
  });

  it("still opens kits made before beats carried more than text", () => {
    const reel = { caption: "Reel caption", music: "Slow piano", photos: [photo], script: [{ text: "Hook", voiceover: "Say this", seconds: 2.5 }] };
    expect(parseKit({ ...kit, reel }, STORE)?.reel).toEqual(reel);
  });
});

describe("makeKit", () => {
  useTempDataDir();

  it("needs a social post or a TikTok, and locally opens the shoot on this computer", async () => {
    const project = await createProject("Local shoot");
    await expect(makeKit(project.id)).rejects.toMatchObject({ code: "NO_POST" });
    await updateProject(project.id, (p) => {
      const content = { concept: "C", slides: [], postCaption: "Caption" };
      p.carousel = { approved: false, generatedAt: "", provider: "mock", ...content, generated: content, narrativeSnapshot: "" };
    });
    expect(await makeKit(project.id)).toEqual({ path: `/kit?project=${project.id}`, expiresAt: null });
    await deleteProject(project.id);
  });

  it("makes a kit for a shoot with only a TikTok", async () => {
    const project = await createProject("TikTok only");
    await updateProject(project.id, (p) => {
      const content = { concept: "C", caption: "Reel words", hook: "Look", music: "", shots: [] };
      p.reel = { approved: true, generatedAt: "", provider: "mock", ...content, generated: content, narrativeSnapshot: "" } as unknown as typeof p.reel;
    });
    expect(await makeKit(project.id)).toEqual({ path: `/kit?project=${project.id}`, expiresAt: null });
    await deleteProject(project.id);
  });
});

describe("older reel covers", () => {
  it("lose their photo label when shown or sent to the phone", async () => {
    const { coverWords, splitOldCover } = await import("@/lib/beats");
    expect(splitOldCover("P2 with “Fog lifted”")).toEqual({ label: "P2", words: "Fog lifted" });
    expect(splitOldCover("Fog lifted")).toBeNull();
    expect(coverWords({ cover: "P2: Fog lifted" })).toBe("Fog lifted");
    expect(coverWords({ cover: "P2 is the title", coverPhotoId: "x" })).toBe("P2 is the title");
  });
});
