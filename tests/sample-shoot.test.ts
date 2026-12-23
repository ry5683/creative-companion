import { describe, expect, it } from "vitest";
import { createShoot } from "@/lib/newShoot";
import { listApproved } from "@/lib/approved";
import { getLearning } from "@/lib/learning";
import { deleteSampleShoots, quietOnSample, refuseOnSample } from "@/lib/sampleShoot";
import { applyPatch } from "@/lib/service";
import { createProject, getProject, listProjects, updateProject } from "@/lib/store";
import { useTempDataDir } from "./helpers";

/** A sample as the first guided tour left it: marked, with a post already written. */
async function leftoverSample() {
  const project = await createProject("Sample: Saturday at Juniper Café");
  return updateProject(project.id, (p) => {
    p.sample = true;
    const post = { concept: "A slow morning", slides: [], postCaption: "Slow Saturday." };
    p.carousel = { approved: false, generatedAt: p.createdAt, provider: "sample", version: 1, ...post, generated: structuredClone(post), narrativeSnapshot: "" };
  });
}

/** Sample shoots left over from the first guided tour (lib/sampleShoot.ts): never the AI, teach nothing, cleaned up. */
describe("a leftover sample shoot", () => {
  useTempDataDir();

  it("is marked as a sample in the list", async () => {
    const sample = await leftoverSample();
    expect((await listProjects()).find((p) => p.id === sample.id)?.sample).toBe(true);
  });

  it("teaches nothing when its posts are approved", async () => {
    const sample = await leftoverSample();
    await applyPatch(sample.id, { carousel: { approved: true } });
    expect((await getProject(sample.id)).carousel?.approved).toBe(true);
    expect((await getLearning("studio")).events).toEqual([]);
  });

  it("refuses AI requests on the sample, and leaves every other shoot alone", async () => {
    const sample = await leftoverSample();
    const real = await createShoot({ name: "Rosewood barn" });
    await expect(refuseOnSample(sample.id)).rejects.toMatchObject({ status: 409, code: "SAMPLE_SHOOT" });
    await expect(refuseOnSample(real.id)).resolves.toBeUndefined();
    expect((await quietOnSample(sample.id))?.id).toBe(sample.id);
    expect(await quietOnSample(real.id)).toBeNull();
  });

  it("deletes only samples, one by id or all of them", async () => {
    const real = await createShoot({ name: "Rosewood barn" });
    const sample = await leftoverSample();
    await applyPatch(sample.id, { carousel: { approved: true } });
    expect(await deleteSampleShoots(real.id)).toBe(0);
    expect(await deleteSampleShoots(sample.id)).toBe(1);
    expect((await listProjects()).map((p) => p.id)).toEqual([real.id]);
    // Its approved post goes with it.
    expect(await listApproved()).toEqual([]);
    await leftoverSample();
    expect(await deleteSampleShoots()).toBe(1);
    expect(await listProjects()).toHaveLength(1);
  });
});
