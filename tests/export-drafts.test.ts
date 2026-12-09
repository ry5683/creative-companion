import { describe, expect, it } from "vitest";
import { draftExport } from "@/lib/exportDrafts";
import { bestFirst, readyCard, usualOutputs, writingNow, WRITING_GIVES_UP_MS } from "@/lib/exportReady";
import { startSession, stopSession, updateSession } from "@/lib/lightroom";
import { applyPatch } from "@/lib/service";
import { updateSettings } from "@/lib/settings";
import { addPhoto, createProject, getProject, listProjects, updateProject } from "@/lib/store";
import type { Photo } from "@/lib/types";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/** An exported shoot: three photos from Lightroom (the last one picked, five stars), a note, and a session that ended. */
async function exported(name = "Smith wedding") {
  const project = await createProject(name);
  for (const lrId of ["a", "b", "c"]) await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `${lrId}.jpg` }, undefined, lrId);
  await applyPatch(project.id, { details: [{ label: "Venue", value: "Rosewood Barn" }] });
  const { session } = await startSession(project.id);
  await updateSession(project.id, session.id, { photos: [{ lrId: "c", rating: 5, pick: "pick" }, { lrId: "a", rating: 2 }] });
  await stopSession(project.id, session.id);
  return { id: project.id, sessionId: session.id };
}

describe("New exports handled end to end", () => {
  useTempDataDir();

  it("writes what you usually make, else a social post with a blog post (or a TikTok script from Resolve)", () => {
    const all = ["carousel", "blog", "reel"] as const;
    expect(usualOutputs([], "lightroom", all)).toEqual(["carousel", "blog"]);
    expect(usualOutputs([undefined], "resolve", all)).toEqual(["carousel", "reel"]);
    expect(usualOutputs([["carousel", "reel"], ["blog"], ["reel", "carousel"]], "lightroom", all)).toEqual(["carousel", "reel"]);
    // A tie goes to the most recent; a plan without blog posts doesn't get one.
    expect(usualOutputs([["blog"], ["carousel"]], "lightroom", all)).toEqual(["blog"]);
    expect(usualOutputs([], "lightroom", ["carousel"])).toEqual(["carousel"]);
  });

  it("moves the photo you marked best to the front, and leaves the order alone otherwise", () => {
    const photos = ["a", "b", "c", "d"].map((id) => ({ id, lrId: id }) as Photo);
    const session = (marks: Record<string, { rating?: number; pick?: "pick" | "reject" }>) => [
      { id: "s", startedAt: "", updatedAt: "", seen: 0, photos: Object.entries(marks).map(([lrId, m]) => ({ lrId, name: "", rating: m.rating ?? 0, pick: m.pick ?? null, label: "", keywords: [], caption: "", title: "", edits: "", seconds: 0 })) },
    ];
    expect(bestFirst(photos, session({ c: { rating: 5 }, b: { rating: 3, pick: "pick" } }))?.map((p) => p.id)).toEqual(["b", "a", "c", "d"]);
    expect(bestFirst(photos, session({ a: { rating: 5 }, c: { rating: 5 } }))).toBeNull();
    expect(bestFirst(photos, [])).toBeNull();
  });

  it("writes the story and posts when an export ends, then Home asks for your yes", async () => {
    const { id, sessionId } = await exported();
    const done = await draftExport(id, sessionId);
    expect(done).toMatchObject({ state: "ready", wrote: ["carousel", "blog"], coverPicked: true });
    const project = await getProject(id);
    expect(project.narrative?.text).toBeTruthy();
    expect(project.carousel?.approved).toBe(false);
    expect(project.blog?.approved).toBe(false);
    expect(project.make).toEqual(["carousel", "blog"]);
    // The picked five-star photo is the cover now.
    expect(project.photos[0].lrId).toBe("c");
    const summary = (await listProjects()).find((p) => p.id === id)!;
    expect(summary.ready).toEqual({ posts: 2, toConfirm: expect.any(Number) });
    expect(summary.coverPhotoId).toBe(project.photos[0].id);
    expect(summary.writing).toBeUndefined();
    // The same export is handled once.
    expect(await draftExport(id, sessionId)).toBeNull();
  });

  it("drops the card once you approve or edit a post", async () => {
    const { id, sessionId } = await exported();
    await draftExport(id, sessionId);
    let project = await updateProject(id, (p) => {
      p.carousel!.approved = true;
    });
    expect(readyCard(project)).toBeNull();
    project = await updateProject(id, (p) => {
      p.carousel!.approved = false;
      p.blog!.title = "My own title";
    });
    expect(readyCard(project)).toBeNull();
  });

  it("leaves alone a shoot with posts already, a client who said don't post, and anyone who turned it off", async () => {
    const written = await exported("Written");
    await updateProject(written.id, (p) => {
      p.carousel = { approved: false } as typeof p.carousel;
    });
    expect(await draftExport(written.id, written.sessionId)).toBeNull();

    const privateShoot = await exported("Private");
    await applyPatch(privateShoot.id, { okToPost: "no" });
    expect(await draftExport(privateShoot.id, privateShoot.sessionId)).toBeNull();

    await updateSettings({ exportDrafts: false });
    const off = await exported("Off");
    expect(await draftExport(off.id, off.sessionId)).toBeNull();
    expect((await getProject(off.id)).autoDraft).toBeUndefined();
  });

  it("counts as writing only for a while, so a run that died doesn't block the shoot page", () => {
    const startedAt = new Date().toISOString();
    expect(writingNow({ state: "writing", sessionId: "s", startedAt })).toBe(true);
    expect(writingNow({ state: "writing", sessionId: "s", startedAt }, Date.now() + WRITING_GIVES_UP_MS + 1)).toBe(false);
    expect(writingNow({ state: "ready", sessionId: "s", startedAt })).toBe(false);
  });
});
