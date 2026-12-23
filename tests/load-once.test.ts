import { afterEach, describe, expect, it, vi } from "vitest";
import { makeKit } from "@/lib/kitServer";
import { creatorMetrics } from "@/lib/learning";
import { knownFromEarlierShoots } from "@/lib/questions";
import { loadImages } from "@/lib/service";
import { getStorage, runWithStorage } from "@/lib/storage";
import { addPhoto, createProject, getProject, updateProject } from "@/lib/store";
import { SupabaseStorage } from "@/lib/supabaseStorage";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/**
 * Speed rules for the busiest reads: a list of shoots is read once, not once
 * more per shoot, and photos are fetched together, not one after another.
 * Hosted, every read is a trip to the database, so each extra one is a wait.
 */
describe("loading shoots and photos", () => {
  useTempDataDir();
  afterEach(() => vi.restoreAllMocks());

  async function shootAt(place: string, rule: string) {
    const { id } = await createProject(`Shoot: ${rule}`);
    return updateProject(id, (p) => {
      p.details = [
        { id: "place", label: "Venue", value: place, source: "manual" },
        { id: "rule", label: "Rule", value: rule, source: "manual" },
      ];
    });
  }

  it("reads the list once to find what's known about a place, and once for the metrics", async () => {
    await shootAt("Fern Hollow", "No drones");
    await shootAt("Pine Lake", "Canoe exit");
    const latest = await shootAt("Fern Hollow", "Ends at ten");
    const lists = vi.spyOn(getStorage(), "listJson");
    const reads = vi.spyOn(getStorage(), "readJson");

    expect(await knownFromEarlierShoots(latest)).toEqual(["Rule: No drones"]);
    expect(lists).toHaveBeenCalledTimes(1);
    expect(reads).not.toHaveBeenCalled();

    expect((await creatorMetrics("studio")).shoots).toHaveLength(3);
    expect(lists).toHaveBeenCalledTimes(2);
    expect(reads.mock.calls.filter(([key]) => key.startsWith("projects/"))).toEqual([]);
  });

  it("fetches the photos for the AI together, and keeps their order", async () => {
    const { id } = await createProject("Rosewood barn");
    for (const n of [1, 2, 3]) await addPhoto(id, { bytes: Buffer.concat([PHOTO_BYTES, Buffer.from([n])]), mimeType: "image/jpeg", originalName: `${n}.jpg` });
    const project = await getProject(id);
    const storage = getStorage();
    const read = storage.readBlob.bind(storage);
    let waiting = 0;
    let most = 0;
    vi.spyOn(storage, "readBlob").mockImplementation(async (key) => {
      most = Math.max(most, ++waiting);
      // The first photo comes back last: the order must not depend on which is quickest.
      await new Promise((resolve) => setTimeout(resolve, key.includes(project.photos[0].id) ? 30 : 5));
      waiting--;
      return read(key);
    });

    const images = await loadImages(project);
    expect(most).toBe(3);
    expect(images.map((image) => image.label)).toEqual(["P1", "P2", "P3"]);
    expect(images.map((image) => Buffer.from(image.base64, "base64").at(-1))).toEqual([1, 2, 3]);
  });

  it("makes one link per photo for the phone's post kit, even when a photo is used twice", async () => {
    const { id } = await createProject("Rosewood barn");
    for (const n of [1, 2]) await addPhoto(id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `${n}.jpg` });
    const project = await updateProject(id, (p) => {
      const [a, b] = p.photos.map((photo) => photo.id);
      const post = { concept: "", slides: [b, a, b, null].map((photoId) => ({ photoId, caption: "" })), postCaption: "Rain at four." };
      p.carousel = { approved: true, generatedAt: p.createdAt, provider: "mock", version: 1, ...post, generated: post, narrativeSnapshot: "" };
    });
    const shareBlob = vi.fn(async (key: string) => `https://example.test/${key}`);
    const saveKit = vi.fn(async () => ({ path: "kit", token: "t" }));
    const local = getStorage();
    const hosted = Object.assign(Object.create(SupabaseStorage.prototype), { readJson: local.readJson.bind(local), listJson: local.listJson.bind(local), shareBlob, saveKit });
    await runWithStorage(hosted, () => makeKit(id));

    const [a, b] = project.photos.map((photo) => expect.stringContaining(photo.id));
    expect(saveKit).toHaveBeenCalledWith(id, expect.objectContaining({ photos: [b, a, b] }), expect.any(Number));
    expect(shareBlob).toHaveBeenCalledTimes(2);
  });
});
