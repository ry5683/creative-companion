import { describe, expect, it } from "vitest";
import { buildExportMarkdown } from "@/lib/drafts";
import { readSeo, seoChecks, seoToText, slugify } from "@/lib/seo";
import { writeSeo } from "@/lib/seoServer";
import { applyPatch } from "@/lib/service";
import { addPhoto, createProject, updateProject } from "@/lib/store";
import type { BlogDraft, Project } from "@/lib/types";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const blog = (over: Partial<BlogDraft> = {}): BlogDraft =>
  ({
    title: "A foggy morning at Rosewood Barn",
    body: "## The day\n\nA Rosewood Barn wedding in the fog.\n\n## Later\n\nDancing.",
    generated: { title: "", body: "" },
    narrativeSnapshot: "",
    approved: true,
    version: 1,
    ...over,
  }) as BlogDraft;

describe("blog SEO pack", () => {
  useTempDataDir();

  it("makes clean web address endings", () => {
    expect(slugify("Maya & Jordan's Wedding at Rosewood Barn!")).toBe("maya-jordans-wedding-at-rosewood-barn");
    expect(slugify("Café élan")).toBe("cafe-elan");
    expect(slugify("  --  ")).toBe("");
    expect(slugify("a ".repeat(100)).length).toBeLessThanOrEqual(75);
  });

  it("reads a pack, keeping descriptions only for the shoot's photos", () => {
    const project = { photos: [{ id: "ph1" }] } as Project;
    const seo = readSeo({ seoTitle: " Title ", slug: "My Post", alt: { P1: "A barn.", P9: "Nope" } }, project, (k) => (k === "P1" ? "ph1" : undefined));
    expect(seo).toEqual({ seoTitle: "Title", description: "", slug: "my-post", keyword: "", alt: { ph1: "A barn." } });
    expect(readSeo({}, project)).toBeNull();
    expect(readSeo("nope", project)).toBeNull();
  });

  it("checks the pack in plain words", () => {
    const project = {
      photos: [{ id: "ph1" }, { id: "ph2" }],
      blog: blog({
        photoIds: ["ph1", "ph2"],
        seo: {
          keyword: "Rosewood Barn wedding",
          seoTitle: "Rosewood Barn wedding on a foggy autumn morning",
          description: "x".repeat(200),
          slug: "rosewood-barn-wedding",
          alt: { ph1: "A couple under an oak." },
        },
      }),
    } as unknown as Project;
    const checks = seoChecks(project);
    expect(checks.map((c) => c.ok)).toEqual([true, false, true, true, false]);
    expect(checks[1].text).toMatch(/200 characters/);
    expect(checks[4].text).toBe("1 photo needs a description.");
  });

  it("writes the pack from the post and its photos, and editing it keeps the approval", async () => {
    let project = await createProject("Rosewood");
    project = await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "a.jpg" });
    project = await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: "b.jpg" });
    const [first] = project.photos;
    await updateProject(project.id, (p) => {
      p.blog = blog({ photoIds: [first.id] });
    });
    project = await writeSeo(project.id);
    expect(project.blog?.seo?.seoTitle).toBe("A foggy morning at Rosewood Barn");
    expect(Object.keys(project.blog?.seo?.alt ?? {})).toEqual([first.id]);

    project = await applyPatch(project.id, { blog: { seo: { ...project.blog!.seo!, keyword: "Rosewood Barn wedding" } } });
    expect(project.blog?.approved).toBe(true);
    expect(project.blog?.seo?.keyword).toBe("Rosewood Barn wedding");
    expect(seoToText(project)).toContain("Search phrase: Rosewood Barn wedding");
    expect(buildExportMarkdown(project)).toContain("## Found on Google (SEO)");
  });

  it("asks for the blog post first", async () => {
    const project = await createProject("Empty");
    await expect(writeSeo(project.id)).rejects.toThrow(/blog post first/);
  });
});
