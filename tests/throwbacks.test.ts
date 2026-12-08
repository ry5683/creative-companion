import { describe, expect, it } from "vitest";
import { createShoot } from "@/lib/newShoot";
import { buildContext } from "@/lib/prompts";
import { applyPatch } from "@/lib/service";
import { addPhoto, getProject, readPhoto, updateProject } from "@/lib/store";
import {
  canThrowback,
  isSlowWeek,
  readPastMonth,
  readThrowbackOf,
  throwbackIdeas,
  throwbackPhotos,
  whenWords,
} from "@/lib/throwback";
import { makeThrowback, throwbackOffer } from "@/lib/throwbackServer";
import type { Project } from "@/lib/types";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/** Throwbacks for slow weeks (lib/throwback.ts, lib/throwbackServer.ts). */

const NOW = Date.parse("2026-12-08T12:00:00Z");

/** A shoot with `photos` photos, made as if `monthsBack` months ago. */
async function pastShoot(name: string, monthsBack: number, photos = 3): Promise<Project> {
  const shoot = await createShoot({ name, plan: "studio" });
  for (let i = 0; i < photos; i++) await addPhoto(shoot.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `${i}.jpg` });
  const at = new Date(NOW);
  at.setUTCMonth(at.getUTCMonth() - monthsBack);
  return updateProject(shoot.id, (p) => {
    p.createdAt = at.toISOString();
  });
}

describe("throwbacks", () => {
  useTempDataDir();

  it("say how long ago plainly", () => {
    expect(whenWords("2025-12", NOW)).toBe("a year ago this month");
    expect(whenWords("2024-12", NOW)).toBe("2 years ago this month");
    expect(whenWords("2025-10", NOW)).toBe("about 14 months ago");
    expect(whenWords("2026-09", NOW)).toBe("about 3 months ago");
    expect(whenWords("2019-03", NOW)).toBe("in March 2019");
  });

  it("read only real past months", () => {
    expect(readPastMonth("2025-03", NOW)).toBe("2025-03");
    expect(readPastMonth("2027-01", NOW)).toBeNull();
    expect(readPastMonth("2025-13", NOW)).toBeNull();
    expect(readPastMonth("1989-12", NOW)).toBeNull();
    expect(readThrowbackOf({ name: " Maya  and Jordan ", when: "2025-03", projectId: "" })).toEqual({ name: "Maya and Jordan", when: "2025-03" });
    expect(readThrowbackOf({ name: "x", when: "March" })).toBeUndefined();
  });

  it("call a week slow when nothing waits and little was approved", () => {
    expect(isSlowWeek(0, 0)).toBe(true);
    expect(isSlowWeek(0, 1)).toBe(true);
    expect(isSlowWeek(0, 2)).toBe(false);
    expect(isSlowWeek(1, 0)).toBe(false);
  });

  it("offer old shoots only, anniversaries first, never a shoot the client said not to post", async () => {
    const recent = await pastShoot("Last month", 1);
    const old = await pastShoot("Barn wedding", 5, 4);
    const anniversary = await pastShoot("Lake elopement", 12, 2);
    const secret = await updateProject((await pastShoot("Private session", 8)).id, (p) => {
      p.okToPost = "no";
    });
    const projects = await Promise.all([recent, old, anniversary, secret].map((p) => getProject(p.id)));
    expect(canThrowback(projects[0], NOW)).toBe(false);
    expect(canThrowback(projects[3], NOW)).toBe(false);
    const ideas = throwbackIdeas(projects, NOW);
    expect(ideas.map((i) => i.name)).toEqual(["Lake elopement", "Barn wedding"]);
    expect(ideas[0].why).toBe("a year ago this month");
    expect(ideas[1].why).toBe("4 photos never posted");
  });

  it("starts with the photos that were never posted", async () => {
    const shoot = await pastShoot("Barn wedding", 5, 4);
    const [a, b, c, d] = shoot.photos.map((p) => p.id);
    const posted = { ...shoot, carousel: { slides: [{ photoId: a }, { photoId: c }] } } as unknown as Project;
    expect(throwbackPhotos(posted, 2)).toEqual([b, d]);
    expect(throwbackPhotos(posted, 3)).toEqual([a, b, d]);
  });

  it("makes a new shoot that looks back, keeps the client's limits, and copies the photos", async () => {
    const shoot = await pastShoot("Barn wedding", 5, 2);
    await applyPatch(shoot.id, {
      notes: [{ text: "Rain all morning, sun for the vows." }],
      details: [{ label: "Venue", value: "Rosewood Barn" }],
      okToPost: "limits",
      postLimits: ["noNames"],
    });
    await updateProject(shoot.id, (p) => {
      p.photos[0].description = "The couple under the oak.";
    });
    const made = await makeThrowback(shoot.id, NOW);
    expect(made.name).toBe("Throwback: Barn wedding");
    expect(made.make).toEqual(["carousel"]);
    expect(made.throwbackOf).toEqual({ projectId: shoot.id, name: "Barn wedding", when: "2026-07" });
    expect(made.okToPost).toBe("limits");
    expect(made.postLimits).toEqual(["noNames"]);
    expect(made.photos).toHaveLength(2);
    expect(made.photos[0].description).toBe("The couple under the oak.");
    expect(made.photos[0].id).not.toBe(shoot.photos[0].id);
    expect((await readPhoto(made.id, made.photos[0].id)).bytes.equals(PHOTO_BYTES)).toBe(true);

    const context = buildContext(made);
    expect(context).toContain("THROWBACK (this shoot happened in July 2026");
    expect(context).toMatch(/Never write as if it happened today/);
    expect(context).toContain("Rain all morning");

    // Once brought back, it isn't offered again; a throwback can't be brought back itself.
    const offer = await throwbackOffer(NOW);
    expect(offer.ideas.map((i) => i.projectId)).not.toContain(shoot.id);
    await expect(makeThrowback(made.id, NOW)).rejects.toMatchObject({ code: "NO_THROWBACK" });
  });

  it("refuses a shoot the client said not to post", async () => {
    const shoot = await pastShoot("Private session", 6);
    await applyPatch(shoot.id, { okToPost: "no" });
    await expect(makeThrowback(shoot.id, NOW)).rejects.toThrow(/asked not to post/);
  });

  it("can start from an old gallery on New shoot, with the month it happened", async () => {
    const shoot = await createShoot({ name: "Harbor engagement", plan: "studio", throwbackWhen: "2024-06" });
    expect(shoot.throwbackOf).toEqual({ name: "Harbor engagement", when: "2024-06" });
    await expect(createShoot({ name: "Later", plan: "studio", throwbackWhen: "2099-01" })).rejects.toMatchObject({ status: 400 });
  });
});
