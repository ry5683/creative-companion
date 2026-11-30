import { describe, expect, it } from "vitest";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { readLightroomPhoto, startSession, updateSession } from "@/lib/lightroom";
import { applyPatch } from "@/lib/service";
import { addPhoto, createProject, getProject } from "@/lib/store";
import { suggestDetails } from "@/lib/suggestDetails";
import { findUnconfirmedInProject } from "@/lib/verify";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/** Filling things in for the photographer from what they already gave Lightroom or said in notes. */

function scripted(reply: string, seen: AIRequest[] = []): AIProvider {
  return {
    name: "scripted",
    async complete(request) {
      seen.push(request);
      return reply;
    },
  };
}

// 12 October 2026, 16:30 UTC, in Lightroom's seconds-since-2001.
const OCT_12 = Date.UTC(2026, 9, 12, 16, 30) / 1000 - 978307200;

describe("filling in for the photographer", () => {
  useTempDataDir();

  it("doesn't ask them to check a name they tagged in Lightroom", async () => {
    const project = await createProject("Aman and Juhi");
    const { session } = await startSession(project.id);
    await updateSession(project.id, session.id, { photos: [{ lrId: "lr-1", rating: 5, keywords: ["Priya"] }] });
    const now = await getProject(project.id);
    expect(findUnconfirmedInProject(now, "The henna was by Priya.").map((f) => f.phrase)).not.toContain("Priya");
    expect(findUnconfirmedInProject(now, "The henna was by Rosewood.").map((f) => f.phrase)).toContain("Rosewood");
  });

  it("reads the capture time and typed location from Lightroom, never anything else", () => {
    const photo = readLightroomPhoto({ lrId: "a", taken: OCT_12, place: { venue: "Rosewood Barn", city: "Napa", gps: "38.2,-122.3" } });
    expect(photo?.takenAt).toBe("2026-10-12T16:30:00.000Z");
    expect(photo?.place).toEqual({ venue: "Rosewood Barn", city: "Napa" });
    expect(readLightroomPhoto({ lrId: "b", taken: -9e12 })?.takenAt).toBeUndefined();
  });

  it("adds the date, venue and place from Lightroom once, and never over theirs or back after removal", async () => {
    const project = await createProject("Maya and Jordan");
    await applyPatch(project.id, { details: [{ label: "Venue", value: "The Barn at Rosewood" }] });
    const { session } = await startSession(project.id);
    const tagged = (lrId: string) => ({ lrId, rating: 5, taken: OCT_12, place: { venue: "Rosewood Barn", city: "Napa", region: "CA" } });
    await updateSession(project.id, session.id, { photos: [tagged("a"), tagged("b")] });
    let now = await getProject(project.id);
    expect(now.details.map((d) => [d.label, d.value, d.source])).toEqual([
      ["Venue", "The Barn at Rosewood", "manual"],
      ["Date", "October 12, 2026", "lightroom"],
      ["Location", "Napa, CA", "lightroom"],
    ]);
    // Removed by the photographer: not added back on the next update.
    await applyPatch(project.id, { details: now.details.filter((d) => d.label !== "Date") });
    await updateSession(project.id, session.id, { photos: [tagged("c")] });
    now = await getProject(project.id);
    expect(now.details.some((d) => d.label === "Date")).toBe(false);
  });

  it("offers facts from the notes to add with one tap, asking the AI only when the notes change", async () => {
    const project = await createProject("Notes");
    await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    const seen: AIRequest[] = [];
    const none = await suggestDetails(project.id, { provider: scripted("{}", seen) });
    expect(seen).toHaveLength(0);
    expect(none.suggestedDetails).toBeUndefined();

    await applyPatch(project.id, { notes: [{ text: "Maya and Jordan's wedding at Rosewood Barn on October 12th." }] });
    const reply = '{"details":[{"label":"Venue","value":"Rosewood Barn"},{"label":"Date","value":"October 12th"}]}';
    const found = await suggestDetails(project.id, { provider: scripted(reply, seen) });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: "suggest", effort: "low", images: [] });
    expect(found.suggestedDetails?.map((d) => d.value)).toEqual(["Rosewood Barn", "October 12th"]);

    await suggestDetails(project.id, { provider: scripted(reply, seen) });
    expect(seen).toHaveLength(1);

    // Turned down: gone, and not offered again when the notes change.
    const [venue, date] = found.suggestedDetails!;
    await applyPatch(project.id, { suggestedDetails: [date], dismissedSuggestions: [venue.value] });
    expect((await getProject(project.id)).suggestedDetails?.map((d) => d.value)).toEqual(["October 12th"]);
    await applyPatch(project.id, { notes: [{ text: "Maya and Jordan's wedding at Rosewood Barn on October 12th. Sunny." }] });
    const again = await suggestDetails(project.id, { provider: scripted(reply, seen) });
    expect(again.suggestedDetails?.map((d) => d.value)).toEqual(["October 12th"]);
  });
});
