import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { postsToWrite } from "@/lib/drafts";
import { createShoot, readMake, seeShoot, suggestNames } from "@/lib/newShoot";
import { applyPatch } from "@/lib/service";
import { dayName, namesFromNote } from "@/lib/shootNames";
import { addPhoto, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/** New shoot, made in the browser (lib/newShoot). The AI is replaced by scripted replies. */

function scripted(reply: string, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return reply;
    },
  };
}

const JPEG = PHOTO_BYTES.toString("base64");

describe("making a new shoot", () => {
  useTempDataDir();

  it("keeps the client as a detail, the note, and what to make in the app's order", async () => {
    const project = await createShoot({
      name: "  Rosewood barn  ",
      client: "Juniper & Vale",
      make: ["reel", "carousel", "reel", "newsletter"],
      note: { text: "Rain stopped for the vows.", source: "manual" },
    });
    expect(project.name).toBe("Rosewood barn");
    expect(project.details).toMatchObject([{ label: "Client", value: "Juniper & Vale" }]);
    expect(project.notes).toMatchObject([{ text: "Rain stopped for the vows.", source: "manual" }]);
    expect(project.make).toEqual(["carousel", "reel"]);
    expect(postsToWrite(project)).toEqual(["carousel", "reel"]);
  });

  it("makes your own work with no client, and the usual posts when nothing is asked", async () => {
    const project = await createShoot({ name: "Studio test" });
    expect(project.details).toEqual([]);
    expect(project.make).toBeUndefined();
    expect(postsToWrite(project)).toEqual(["carousel", "blog"]);
  });

  it("refuses an empty pick and an empty name", async () => {
    await expect(createShoot({ name: "A", make: [] })).rejects.toThrow(/Pick at least one/);
    await expect(createShoot({ name: "  " })).rejects.toThrow(/name/);
    expect(readMake("blog")).toEqual([]);
  });

  it("keeps a spoken note as spoken", async () => {
    const transcription = { provider: "mock", model: "m", durationSeconds: 3, language: "en", tokens: [], transcribedAt: new Date().toISOString() };
    const project = await createShoot({ name: "Said", note: { text: "We met at the pier.", source: "voice", transcription } });
    expect(project.notes[0]).toMatchObject({ source: "voice", transcription: { provider: "mock" } });
  });
});

describe("names for a new shoot", () => {
  useTempDataDir();

  it("sends the small photos, the note and earlier shoot names, and reads names and what's in each photo", async () => {
    await createShoot({ name: "Harbor at dawn" });
    const seen: AIRequest[] = [];
    const reply = await suggestNames(
      { photos: [JPEG, JPEG], note: "Two dogs on the beach.", client: "", declined: ["Beach dogs"] },
      { provider: scripted(JSON.stringify({ names: ["Beach dogs", "Low tide run", "Low tide run", "Sandy paws"], why: "The dogs.", seen: [["Dog", "the ball", "x"], ["beach", "dog", "sea", "sky"]] }), seen) },
    );
    expect(reply.names).toEqual(["Low tide run", "Sandy paws"]);
    expect(reply.seen).toEqual([["dog", "ball"], ["beach", "dog", "sea"]]);
    expect(seen[0].kind).toBe("names");
    expect(seen[0].images).toHaveLength(2);
    expect(seen[0].user).toContain('"Harbor at dawn"');
    expect(seen[0].user).toContain('"Beach dogs"');
  });

  it("falls back to the note when the reply has no names, and refuses non-JPEG photos", async () => {
    const reply = await suggestNames({ note: "Maya and Jordan at Rosewood Barn." }, { provider: scripted("no idea") });
    expect(reply.names[0]).toBe("Maya and Jordan");
    await expect(suggestNames({ photos: ["iVBORw0KGgo="] }, { provider: scripted("{}") })).rejects.toThrow(/JPEG/);
    await expect(suggestNames({}, { provider: scripted("{}") })).rejects.toThrow(/photo or a note/);
  });

  it("works offline with the placeholder writer", async () => {
    const reply = await suggestNames({ note: "Priya's henna night", client: "Aman" }, { provider: new MockProvider() });
    expect(reply.names.length).toBeGreaterThan(0);
  });

  it("makes plain names from a note and a day name for a blank one", () => {
    expect(namesFromNote("Maya at the Rosewood Barn.", "Maya", [], "June")).toEqual(["Rosewood Barn for Maya", "Maya, June", "Maya at the Rosewood Barn"]);
    expect(namesFromNote("Golden hour with Priya and the whole family on the pier", "", [], "June")[1]).toBe("Golden hour with Priya");
    expect(dayName(new Date(2026, 11, 5))).toBe("December 5 shoot");
  });
});

describe("what he sees in the photos", () => {
  useTempDataDir();

  it("looks once at the photos not seen yet, and keeps the nouns", async () => {
    const made = await createShoot({ name: "Seen" });
    await addPhoto(made.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    const two = await addPhoto(made.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "b.jpg" });
    // The first was seen while naming the shoot.
    await applyPatch(made.id, { photos: [{ id: two.photos[0].id, seen: ["Cat", "coffee cup", "<b>"] }] });
    expect((await getProject(made.id)).photos[0].seen).toEqual(["cat", "coffee cup"]);

    const asked: AIRequest[] = [];
    const after = await seeShoot(made.id, { provider: scripted('{"seen":[["bicycle"]]}', asked) });
    expect(asked).toHaveLength(1);
    expect(asked[0].images).toHaveLength(1);
    expect(after.photos[1].seen).toEqual(["bicycle"]);

    await seeShoot(made.id, { provider: scripted("{}", asked) });
    expect(asked).toHaveLength(1);
  });
});
