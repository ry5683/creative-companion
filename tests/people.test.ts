import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { MockProvider } from "@/lib/ai/mock";
import { parseNaming } from "@/lib/commands";
import { startSession, updateSession } from "@/lib/lightroom";
import { PEOPLE_SYSTEM, fillPeople, nameCurrentPhoto, parsePeople, peopleCandidates } from "@/lib/people";
import { applyPatch } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/**
 * Who is in a photo, from the names tagged in Lightroom or Resolve and said
 * while editing (lib/people). The AI is replaced by scripted replies.
 */

function scripted(reply: string, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return reply;
    },
  };
}

async function shootFromLightroom(keywords: string[] = ["Priya", "henna"]) {
  const project = await createProject("Aman and Juhi");
  const { session } = await startSession(project.id);
  await updateSession(project.id, session.id, { photos: [{ lrId: "lr-1", name: "IMG_1.CR3", rating: 5, keywords }] });
  const withPhoto = await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "IMG_1.jpg" }, undefined, "lr-1");
  await applyPatch(project.id, { notes: [{ text: "Juhi's sister Priya did everyone's henna the night before." }] });
  return { project: await getProject(project.id), session, photoId: withPhoto.photos[0].id };
}

describe("who is in photos from Lightroom and Resolve", () => {
  useTempDataDir();

  it("asks the AI with the photo's own tags and the notes, never the photo itself", async () => {
    const { project, photoId } = await shootFromLightroom();
    const seen: AIRequest[] = [];
    const after = await fillPeople(project.id, { provider: scripted('{"photos":[{"id":"P1","who":"Priya, Juhi\'s sister"}]}', seen) });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: "people", effort: "low", images: [] });
    expect(seen[0].user).toContain("keywords: Priya, henna");
    expect(seen[0].user).toContain("Juhi's sister Priya");
    expect(PEOPLE_SYSTEM).toMatch(/Never name anyone from the notes alone/);
    expect(after.photos.find((p) => p.id === photoId)).toMatchObject({ description: "Priya, Juhi's sister", descriptionFrom: "lightroom" });
  });

  it("makes no second AI call when nothing new has arrived", async () => {
    const { project } = await shootFromLightroom();
    await fillPeople(project.id, { provider: scripted('{"photos":[{"id":"P1","who":"Priya"}]}') });
    const seen: AIRequest[] = [];
    await fillPeople(project.id, { provider: scripted('{"photos":[]}', seen) });
    expect(seen).toHaveLength(0);
  });

  it("never replaces what the photographer typed, and stops filling once they edit it", async () => {
    const { project, photoId } = await shootFromLightroom();
    await fillPeople(project.id, { provider: scripted('{"photos":[{"id":"P1","who":"Priya"}]}') });
    await applyPatch(project.id, { photos: [{ id: photoId, description: "Priya and her mum" }] });
    expect((await getProject(project.id)).photos[0].descriptionFrom).toBeUndefined();
    expect(peopleCandidates(await getProject(project.id))).toHaveLength(0);
    const seen: AIRequest[] = [];
    await fillPeople(project.id, { provider: scripted('{"photos":[{"id":"P1","who":"Someone else"}]}', seen) });
    expect(seen).toHaveLength(0);
    expect((await getProject(project.id)).photos[0].description).toBe("Priya and her mum");
  });

  it("leaves photos without tags alone, and photos not from Lightroom or Resolve", async () => {
    const project = await createProject("Manual");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    expect(peopleCandidates(await getProject(project.id))).toHaveLength(0);
    const { project: tagged } = await shootFromLightroom([]);
    expect(peopleCandidates(tagged)).toHaveLength(0);
  });

  it("names the photo selected in Lightroom when the photographer says \"That's Priya\"", async () => {
    const { project, session, photoId } = await shootFromLightroom([]);
    await updateSession(project.id, session.id, { photos: [], current: "lr-1" });
    const { photoName } = await nameCurrentPhoto(project.id, "Priya.");
    expect(photoName).toBe("IMG_1.CR3");
    expect((await getProject(project.id)).namedPeople).toEqual({ "lr-1": ["Priya"] });
    const seen: AIRequest[] = [];
    const after = await fillPeople(project.id, { provider: scripted('{"photos":[{"id":"P1","who":"Priya"}]}', seen) });
    expect(seen[0].user).toContain("names said while it was selected: Priya");
    expect(after.photos.find((p) => p.id === photoId)?.description).toBe("Priya");
  });

  it("refuses a name when no Lightroom photo is selected", async () => {
    const project = await createProject("No session");
    await expect(nameCurrentPhoto(project.id, "Priya")).rejects.toMatchObject({ code: "NO_CURRENT_PHOTO" });
  });

  it("works offline with the placeholder writer", async () => {
    const { project, photoId } = await shootFromLightroom(["Priya", "henna", "golden hour"]);
    const after = await fillPeople(project.id, { provider: new MockProvider() });
    expect(after.photos.find((p) => p.id === photoId)?.description).toBe("Priya");
  });

  it("reads the AI's answers, and nothing from an unreadable reply", () => {
    expect(parsePeople('ok {"photos":[{"id":"P1","who":"  Sam,   Alex "},{"id":2}]}')).toEqual(new Map([["P1", "Sam, Alex"]]));
    expect(parsePeople("no").size).toBe(0);
  });
});

describe("\"That's Priya\"", () => {
  it("is a name, while \"that's good\" and \"that's not right\" are answers", () => {
    expect(parseNaming("That's Priya")).toBe("Priya");
    expect(parseNaming("this is Sam and Alex.")).toBe("Sam and Alex");
    expect(parseNaming("That's good")).toBeNull();
    expect(parseNaming("that's not right")).toBeNull();
    expect(parseNaming("that's the venue")).toBeNull();
    expect(parseNaming("yes to the writing")).toBeNull();
  });
});
