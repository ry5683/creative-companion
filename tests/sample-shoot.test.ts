import { describe, expect, it } from "vitest";
import { createShoot } from "@/lib/newShoot";
import { getLearning } from "@/lib/learning";
import { listApproved } from "@/lib/approved";
import { createSampleShoot, deleteSampleShoots, quietOnSample, refuseOnSample } from "@/lib/sampleShoot";
import { applyPatch } from "@/lib/service";
import { stageOf } from "@/lib/stage";
import { getProject, listProjects } from "@/lib/store";
import { useTempDataDir } from "./helpers";

/** The guided tour's sample shoot (lib/sampleShoot.ts): prewritten, never the AI, teaches nothing, cleaned up. */
describe("the tour's sample shoot", () => {
  useTempDataDir();

  it("comes with its photos and posts already written, marked as a sample", async () => {
    const sample = await createSampleShoot({ make: ["carousel", "blog", "reel"] });
    expect(sample.sample).toBe(true);
    expect(sample.name).toMatch(/^Sample:/);
    expect(sample.photos).toHaveLength(4);
    expect(sample.photos.every((p) => p.hasThumb)).toBe(true);
    expect(sample.carousel?.slides.map((s) => s.photoId)).toEqual(sample.photos.map((p) => p.id));
    expect(sample.blog?.photoIds).toHaveLength(4);
    expect(sample.reel?.shots.every((s) => sample.photos.some((p) => p.id === s.photoId))).toBe(true);
    expect([sample.carousel, sample.blog, sample.reel].every((d) => d?.provider === "sample")).toBe(true);
    expect(stageOf(sample)).toBe("drafts");
    expect((await listProjects()).find((p) => p.id === sample.id)?.sample).toBe(true);
  });

  it("only writes what New shoot asked for", async () => {
    const sample = await createSampleShoot({ make: ["carousel"] });
    expect(sample.make).toEqual(["carousel"]);
    expect(sample.blog).toBeNull();
    expect(sample.reel).toBeNull();
  });

  it("teaches nothing when its posts are approved", async () => {
    const sample = await createSampleShoot();
    await applyPatch(sample.id, { carousel: { approved: true } });
    expect((await getProject(sample.id)).carousel?.approved).toBe(true);
    expect((await getLearning("studio")).events).toEqual([]);
  });

  it("refuses AI requests on the sample, and leaves every other shoot alone", async () => {
    const sample = await createSampleShoot();
    const real = await createShoot({ name: "Rosewood barn" });
    await expect(refuseOnSample(sample.id)).rejects.toMatchObject({ status: 409, code: "SAMPLE_SHOOT" });
    await expect(refuseOnSample(real.id)).resolves.toBeUndefined();
    expect((await quietOnSample(sample.id))?.id).toBe(sample.id);
    expect(await quietOnSample(real.id)).toBeNull();
  });

  it("deletes only samples, one by id or all of them", async () => {
    const real = await createShoot({ name: "Rosewood barn" });
    const sample = await createSampleShoot();
    await applyPatch(sample.id, { carousel: { approved: true } });
    expect(await deleteSampleShoots(real.id)).toBe(0);
    expect(await deleteSampleShoots(sample.id)).toBe(1);
    expect((await listProjects()).map((p) => p.id)).toEqual([real.id]);
    // Its approved post goes with it.
    expect(await listApproved()).toEqual([]);
    await createSampleShoot();
    expect(await deleteSampleShoots()).toBe(1);
    expect(await listProjects()).toHaveLength(1);
  });

  it("keeps a sample another tab is showing when a new one is made", async () => {
    const first = await createSampleShoot();
    const second = await createSampleShoot();
    const ids = (await listProjects()).map((p) => p.id);
    expect(ids).toContain(first.id);
    expect(ids).toContain(second.id);
  });
});
