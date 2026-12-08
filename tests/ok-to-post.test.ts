import { describe, expect, it } from "vitest";
import { isPrivateShoot } from "@/lib/examples";
import { limitsForWriter, mayPost, readOkToPost, readPostLimits } from "@/lib/okToPost";
import { buildContext } from "@/lib/prompts";
import { applyPatch, generateDraft } from "@/lib/service";
import { createProject, updateProject } from "@/lib/store";
import { useTempDataDir } from "./helpers";

describe("OK to post?", () => {
  useTempDataDir();

  it("reads only the known answers and limits", () => {
    expect(readOkToPost("limits")).toBe("limits");
    expect(readOkToPost("maybe")).toBeUndefined();
    expect(readPostLimits(["noNames", "noNames", "x", "noKidsFaces"])).toEqual(["noKidsFaces", "noNames"]);
    expect(readPostLimits("noNames")).toEqual([]);
  });

  it("is saved on the shoot, cleared with null, and refuses nonsense", async () => {
    const project = await createProject("Smith family");
    let after = await applyPatch(project.id, { okToPost: "limits", postLimits: ["noNames"], postLimitNote: "Only <b>black and white" });
    expect(after).toMatchObject({ okToPost: "limits", postLimits: ["noNames"], postLimitNote: "Only bblack and white" });
    await expect(applyPatch(project.id, { okToPost: "sure" })).rejects.toMatchObject({ status: 400 });
    after = await applyPatch(project.id, { okToPost: null });
    expect(after.okToPost).toBeUndefined();
  });

  it("tells the writer the client's limits", async () => {
    const project = await createProject("Smith family");
    const after = await applyPatch(project.id, {
      okToPost: "limits",
      postLimits: ["noKidsFaces", "noNames", "noPlace"],
      postLimitNote: " no photos of grandma ",
      details: [{ label: "Client", value: "The Smiths" }],
    });
    const context = buildContext(after);
    expect(context).toContain("WHAT THE CLIENT AGREED TO");
    expect(context).toMatch(/child's face/);
    expect(context).toMatch(/Never write anyone's name/);
    expect(context).toMatch(/Never say where/);
    expect(context).toContain("The client also asked: no photos of grandma");
    // "Yes" and not set add nothing.
    expect(limitsForWriter({ okToPost: "yes", postLimits: ["noNames"] })).toBe("");
    expect(limitsForWriter({})).toBe("");
  });

  it("writes no posts for a shoot set to Don't post, and keeps it out of learning", async () => {
    const project = await createProject("Private session");
    await updateProject(project.id, (p) => {
      p.notes = [{ id: "n1", text: "A quiet morning at home.", source: "manual", createdAt: new Date().toISOString() } as (typeof p.notes)[number]];
      p.narrative = { text: "A quiet morning.", approved: false } as typeof p.narrative;
    });
    const after = await applyPatch(project.id, { okToPost: "no" });
    expect(mayPost(after)).toBe(false);
    expect(isPrivateShoot(after)).toBe(true);
    await expect(generateDraft(project.id, "carousel")).rejects.toMatchObject({ code: "NOT_OK_TO_POST" });
    await expect(generateDraft(project.id, "blog")).rejects.toMatchObject({ code: "NOT_OK_TO_POST" });
  });
});
