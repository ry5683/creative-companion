import { describe, expect, it } from "vitest";
import { GET, POST, DELETE } from "@/app/api/standing/route";
import { draftExport } from "@/lib/exportDrafts";
import { startSession, stopSession } from "@/lib/lightroom";
import { applyPatch } from "@/lib/service";
import { addStandingAsk, getSettings } from "@/lib/settings";
import { readStandingAsk, standingMake, type StandingAsk } from "@/lib/standingAsks";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { cleanPlan } from "@/lib/voiceAgent/plan";
import { mockPlan } from "@/lib/voiceAgent/agent";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const ask = (text: string, make: StandingAsk["make"], match = ""): StandingAsk => ({ id: text, text, make, match, at: "" });

describe("Standing asks", () => {
  useTempDataDir();

  it("reads only asks that name posts to make", () => {
    expect(readStandingAsk({ text: " Always  a blog for weddings ", make: ["blog", "nope"], match: "Weddings!" })).toEqual({ text: "Always a blog for weddings", make: ["blog"], match: "weddings" });
    expect(readStandingAsk({ text: "Never use emoji", make: [] })).toBeNull();
  });

  it("follows the ask for that kind of shoot over one for every shoot, newest first", () => {
    const asks = [ask("Every shoot gets a TikTok", ["reel"]), ask("Weddings get a carousel and a blog", ["carousel", "blog"], "weddings")];
    expect(standingMake(asks, { name: "Smith wedding" })).toEqual(["carousel", "blog"]);
    expect(standingMake(asks, { name: "Lee family", details: [{ value: "Wedding anniversary" }] })).toEqual(["carousel", "blog"]);
    expect(standingMake(asks, { name: "Park portraits" })).toEqual(["reel"]);
    expect(standingMake([], { name: "Smith wedding" })).toBeNull();
  });

  it("is kept, listed and removed through its route; the same ask replaces the old one", async () => {
    const add = (body: unknown) => POST(new Request("http://localhost/api/standing", { method: "POST", body: JSON.stringify(body) }));
    expect((await add({ text: "Blog for weddings", make: ["blog"], match: "wedding" })).status).toBe(200);
    await add({ text: "Always blog posts for weddings", make: ["blog"], match: "wedding" });
    expect((await add({ text: "Nothing", make: [] })).status).toBe(400);
    const { asks } = await (await GET(new Request("http://localhost/api/standing"))).json();
    expect(asks.map((a: StandingAsk) => a.text)).toEqual(["Always blog posts for weddings"]);
    await DELETE(new Request(`http://localhost/api/standing?id=${asks[0].id}`, { method: "DELETE" }));
    expect((await getSettings()).standing).toEqual([]);
  });

  it("decides what an export gets", async () => {
    await addStandingAsk({ text: "Weddings get a TikTok", make: ["reel"], match: "wedding" });
    const project = await createProject("Smith wedding");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    await applyPatch(project.id, { details: [{ label: "Venue", value: "Rosewood Barn" }] });
    const { session } = await startSession(project.id);
    await stopSession(project.id, session.id);
    expect(await draftExport(project.id, session.id)).toMatchObject({ state: "ready", wrote: ["reel"] });
    expect((await getProject(project.id)).make).toEqual(["reel"]);
  });

  it("the voice agent keeps one when told to always make something", () => {
    const plan = cleanPlan(JSON.parse(mockPlan('THEY SAID: "always make a carousel and a blog for weddings"\nPATH: /')), new Set());
    expect(plan.steps).toEqual([{ remember: "always make a carousel and a blog for weddings", make: ["carousel", "blog"], match: "weddings" }]);
    expect(cleanPlan({ steps: [{ remember: "x", make: [] }] }, new Set()).steps).toEqual([]);
  });
});
