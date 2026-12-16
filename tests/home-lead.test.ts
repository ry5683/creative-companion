import { describe, expect, it } from "vitest";
import { leadFor, nextToApprove, NOT_QUITE, type PieceState } from "@/lib/homeLead";
import { notQuite, paced, putBack } from "@/lib/notQuite";
import { placesFor, placesWords, readPlaces } from "@/lib/places";
import { destinations, numbered, onlyThere, reelWords, safeName, stepsFor } from "@/lib/postYourself";
import { applyPatch } from "@/lib/service";
import { createProject, getProject, updateProject } from "@/lib/store";
import { readZip } from "@/lib/zip";
import { crc32, makeZip } from "@/lib/zipWrite";
import type { OutputKind, ReelDraft } from "@/lib/types";
import { useTempDataDir } from "./helpers";

const st = (written: boolean, approved = false): PieceState => ({ written, approved });
const all = (c: PieceState, b: PieceState, r: PieceState): Record<OutputKind, PieceState> => ({ carousel: c, blog: b, reel: r });

describe("Companion's lead on Home", () => {
  it("opens on the story and offers the post first", () => {
    const lead = leadFor("story", all(st(true), st(true), st(true)));
    expect(lead.line).toBe("I found the story and made three pieces. Post first?");
    expect(lead.actions).toEqual([{ do: "open", kind: "carousel", label: "Show me the post" }]);
  });

  it("counts only the pieces written", () => {
    expect(leadFor("story", all(st(false), st(true), st(true))).line).toBe("I found the story and made two pieces. Blog first?");
  });

  it("asks Not quite or Approve on a piece waiting for you", () => {
    const lead = leadFor("carousel", all(st(true), st(true), st(true)));
    expect(lead.line).toBe("Here's your post. Happy with it?");
    expect(lead.actions.map((a) => a.do)).toEqual(["notQuite", "approve"]);
    expect(lead.primary).toBe("approve");
  });

  it("never moves on by itself: after Approve he offers the next piece", () => {
    const lead = leadFor("carousel", all(st(true, true), st(true), st(true)));
    expect(lead.line).toBe("Post approved. Your blog next.");
    expect(lead.actions.map((a) => a.label)).toEqual(["Change", "Show me the blog"]);
  });

  it("comes back round to a piece skipped earlier", () => {
    expect(nextToApprove(all(st(true), st(true, true), st(true, true)), "reel")).toBe("carousel");
    expect(leadFor("reel", all(st(true), st(true, true), st(true, true))).line).toBe("Reel approved. Your post next.");
  });

  it("offers Post or download once all three are approved", () => {
    const pieces = all(st(true, true), st(true, true), st(true, true));
    expect(leadFor("reel", pieces).line).toBe("All three approved. Post or download?");
    expect(leadFor("done", pieces).actions).toEqual([{ do: "post", label: "Post or download" }]);
  });

  it("lists the Not quite answers with your own words and Never mind", () => {
    const lead = leadFor("blog", all(st(true), st(true), st(true)), { is: "asking" });
    expect(lead.actions.map((a) => a.label)).toEqual(["Shorter", "Warmer", "More of a story", "In my words", "Never mind"]);
  });

  it("offers Put it back after a redo", () => {
    const lead = leadFor("carousel", all(st(true), st(true), st(true)), { is: "revised", done: "Shorter now." });
    expect(lead).toMatchObject({ line: "Shorter now.", primary: "approve" });
    expect(lead.actions.map((a) => a.do)).toEqual(["putBack", "approve"]);
  });

  it("offers to write a piece that isn't there", () => {
    expect(leadFor("reel", all(st(true), st(true), st(false))).actions[0]).toMatchObject({ do: "write", kind: "reel" });
  });

  it("keeps every line short", () => {
    for (const kind of ["carousel", "blog", "reel"] as const) {
      for (const choice of NOT_QUITE[kind]) expect(choice.done.split(" ").length).toBeLessThanOrEqual(9);
    }
  });
});

describe("where each piece goes", () => {
  it("uses the usual places until you pick", () => {
    expect(placesFor(undefined, "carousel")).toEqual(["instagram", "facebook"]);
    expect(placesFor({ carousel: ["google", "instagram"] }, "carousel")).toEqual(["instagram", "google"]);
    expect(placesFor({ reel: [] }, "reel")).toEqual([]);
    expect(placesWords("reel", ["tiktok", "instagram"])).toBe("Instagram · TikTok");
  });

  it("keeps only places a piece can go", () => {
    expect(readPlaces({ blog: ["website", "tiktok"], reel: ["tiktok", "tiktok", "x"] })).toEqual({ blog: ["website"], reel: ["tiktok"] });
    expect(readPlaces(["instagram"])).toBeNull();
  });
});

describe("posting it yourself", () => {
  const places = { carousel: ["instagram", "google"], blog: ["website"], reel: ["tiktok"] } as const;
  const list = destinations({ approved: ["carousel", "reel"], places: { carousel: [...places.carousel], blog: [...places.blog], reel: [...places.reel] }, slides: 8, reelPhotos: 6, blogPhotos: 3 });

  it("lists every ticked place of every approved piece", () => {
    expect(list.map((d) => d.name)).toEqual(["Instagram post", "Google Business", "TikTok"]);
    expect(list[0].what).toBe("8 photos and the caption");
  });

  it("names the shoot's folder and the photos to pick on a computer", () => {
    const steps = stepsFor(list[0], "computer", { folder: "City Hall", slides: 8, reelPhotos: 6, blogPhotos: 3 });
    expect(steps[1].text).toBe("Click Select from computer. In City Hall › post, pick 01 to 08.");
    expect(steps.some((s) => s.action === "caption")).toBe(true);
    expect(stepsFor(list[0], "phone", { folder: "x", slides: 8, reelPhotos: 6, blogPhotos: 3 })[2].text).toBe("Tap the photos in order, 1 to 8.");
  });

  it("has things only the app can set", () => {
    expect(onlyThere(list[0]).map((x) => x.name)).toContain("Alt text");
  });

  it("makes names that save on any computer", () => {
    expect(safeName('Sam & Jo: "City Hall"/2026. ')).toBe("Sam & Jo City Hall 2026");
    expect(safeName("///")).toBe("Your shoot");
    expect(numbered(0)).toBe("01.jpg");
  });

  it("numbers the Reel's words", () => {
    expect(reelWords([{ text: "Wait" }, { text: " " }, { text: "for it" }])).toBe("1. Wait\n3. for it");
  });
});

describe("download everything as one ZIP", () => {
  it("writes a ZIP that reads back", async () => {
    const zip = await makeZip([
      { name: "City Hall/words.txt", data: "Hello, café" },
      { name: "City Hall/post/01.jpg", data: new Blob([new Uint8Array([1, 2, 3])]) },
    ]);
    const entries = await readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(["City Hall/words.txt", "City Hall/post/01.jpg"]);
    expect(await (await entries[0].open()).text()).toBe("Hello, café");
    expect([...new Uint8Array(await (await entries[1].open()).arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it("checks the bytes the standard way", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("Not quite", () => {
  useTempDataDir();
  const meta = { generatedAt: "2026-12-01T00:00:00Z", provider: "mock", approved: false };
  const reel = (): ReelDraft => {
    const content = { hook: "Wait", shots: [{ photoId: null, seconds: 2, text: "Wait", voiceover: "" }, { photoId: null, seconds: 6, text: "", voiceover: "" }], caption: "c", music: "m" };
    return { ...meta, ...content, generated: structuredClone(content), narrativeSnapshot: "" };
  };

  it("keeps each beat between one and six seconds", () => {
    expect(paced([{ seconds: 1 }, { seconds: 6 }], 1).map((s) => s.seconds)).toEqual([2, 6]);
    expect(paced([{ seconds: 1 }, { seconds: 6 }], -1).map((s) => s.seconds)).toEqual([1, 5]);
  });

  it("slows the Reel without the AI, and puts it back", async () => {
    const p = await createProject("Lake");
    await updateProject(p.id, (x) => void (x.reel = reel()));
    const slower = await notQuite(p.id, "reel", "slower", undefined);
    expect(slower.reel!.shots.map((s) => s.seconds)).toEqual([3, 6]);
    const back = await putBack(p.id, "reel");
    expect(back.reel!.shots.map((s) => s.seconds)).toEqual([2, 6]);
    expect(back.notQuiteUndo).toBeUndefined();
    await expect(putBack(p.id, "reel")).rejects.toThrow("nothing to put back");
  });

  it("won't change an approved piece", async () => {
    const p = await createProject("Lake");
    await updateProject(p.id, (x) => void (x.reel = { ...reel(), approved: true }));
    await expect(notQuite(p.id, "reel", "slower", undefined)).rejects.toThrow("Press Change first");
  });

  it("asks for words when there's no answer", async () => {
    const p = await createProject("Lake");
    await updateProject(p.id, (x) => void (x.reel = reel()));
    await expect(notQuite(p.id, "reel", "own", "  ")).rejects.toThrow("Say what should change");
  });

  it("saves where each piece goes on the shoot", async () => {
    const p = await createProject("Lake");
    await applyPatch(p.id, { places: { carousel: ["instagram", "pinterest"] } });
    await applyPatch(p.id, { places: { reel: ["tiktok"] } });
    expect((await getProject(p.id)).places).toEqual({ carousel: ["instagram", "pinterest"], reel: ["tiktok"] });
  });
});

describe("Not quite on the post", () => {
  useTempDataDir();

  it("rewrites the caption but keeps the story's line", async () => {
    const p = await createProject("Lake");
    const content = { concept: "She never let go", slides: [{ photoId: null, caption: "one" }], postCaption: "A long caption." };
    await updateProject(p.id, (x) => {
      x.narrative = { generatedAt: "", provider: "mock", approved: true, text: "The story.", generated: { text: "The story.", paragraphs: [] } } as unknown as typeof x.narrative;
      x.carousel = { generatedAt: "", provider: "mock", approved: false, ...structuredClone(content), generated: content, narrativeSnapshot: "" };
    });
    const after = await notQuite(p.id, "carousel", "shorter", undefined);
    expect(after.carousel!.concept).toBe("She never let go");
    expect(after.carousel!.postCaption).toContain("placeholder revision");
    expect(after.instructions?.some((i) => i.text.startsWith("Make the caption shorter"))).toBe(true);
    const back = await putBack(p.id, "carousel");
    expect(back.carousel!.postCaption).toBe("A long caption.");
    expect(back.instructions ?? []).toEqual([]);
  });
});
