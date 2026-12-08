import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/approved/route";
import { approvedPosts } from "@/lib/approved";
import { createProject, updateProject } from "@/lib/store";
import type { BlogDraft, CarouselDraft, Project, ReelDraft } from "@/lib/types";
import { useTempDataDir } from "./helpers";

const meta = { generatedAt: "2026-12-01T00:00:00Z", provider: "mock" };
const carousel = (approved: boolean): CarouselDraft => {
  const content = { concept: "Golden hour", slides: [{ photoId: "p2", caption: "" }], postCaption: "A quiet evening by the lake.\n\nMore soon." };
  return { ...meta, ...content, approved, generated: content, narrativeSnapshot: "" };
};
const blog = (approved: boolean): BlogDraft => {
  const content = { title: "Maya and Jordan", body: "It rained, then it didn't.", photoIds: ["p3"] };
  return { ...meta, ...content, approved, generated: content, narrativeSnapshot: "" };
};
const reel = (approved: boolean): ReelDraft => {
  const content = { hook: "Wait for the dip", shots: [{ photoId: null, seconds: 2, text: "", voiceover: "" }], caption: "The dip.", music: "slow piano" };
  return { ...meta, ...content, approved, generated: content, narrativeSnapshot: "" };
};

describe("approved posts", () => {
  useTempDataDir();

  it("lists only approved drafts, with their text and photo", () => {
    const project = { id: "x", name: "Lake", updatedAt: "2026-12-02T00:00:00Z", photos: [{ id: "p1" }], carousel: carousel(true), blog: blog(false), reel: reel(true) } as unknown as Project;
    const posts = approvedPosts(project);
    expect(posts.map((p) => p.kind)).toEqual(["social", "tiktok"]);
    expect(posts[0]).toMatchObject({ title: "A quiet evening by the lake.", photoId: "p2", projectName: "Lake" });
    expect(posts[1]).toMatchObject({ title: "Wait for the dip", text: "The dip.", photoId: "p1" });
  });

  it("serves every approved post, newest first", async () => {
    const older = await createProject("Older");
    await updateProject(older.id, (p) => {
      p.blog = blog(true);
    });
    // Newest first goes by time: make sure the second post lands on a later millisecond.
    await new Promise((r) => setTimeout(r, 5));
    const newer = await createProject("Newer");
    await updateProject(newer.id, (p) => {
      p.carousel = carousel(true);
    });
    const response = await GET(new Request("http://localhost:3000/api/approved"));
    const { posts } = (await response.json()) as { posts: { projectName: string; kind: string; text: string }[] };
    expect(posts.map((p) => `${p.projectName}:${p.kind}`)).toEqual(["Newer:social", "Older:blog"]);
    expect(posts[1].text).toBe("Maya and Jordan\n\nIt rained, then it didn't.");
  });
});
