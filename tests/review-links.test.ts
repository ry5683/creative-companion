import { describe, expect, it } from "vitest";
import { answerLine, isReviewToken, latestAnswers, parseSnapshot, reviewPagePath } from "@/lib/review";
import { answerReview, makeReviewLink, openReview, reviewStatus, stopReviewLinks } from "@/lib/reviewServer";
import { deleteProjectCompletely } from "@/lib/deletion";
import { createProject, updateProject } from "@/lib/store";
import { useTempDataDir } from "./helpers";

const STORE = "https://abc.supabase.co";
const photo = `${STORE}/storage/v1/object/sign/photos/u/uploads/p/a.jpg?token=x`;
const fromStore = (url: string) => url.startsWith(`${STORE}/storage/v1/object/sign/photos/`);

describe("review snapshots", () => {
  const snapshot = {
    v: 1,
    shoot: "Ana and Theo",
    from: "Maya Lens",
    posts: [
      { id: "tiktok", hook: "Fog lifted", caption: "Reel", beats: [{ text: "Hook", voiceover: "Say this", seconds: 2, photo }] },
      { id: "post", caption: "Hi", photos: [photo], frame: "square" },
    ],
  };

  it("keeps posts in a fixed order, with photos only from the app's own storage", () => {
    const parsed = parseSnapshot(snapshot, fromStore)!;
    expect(parsed.posts.map((p) => p.id)).toEqual(["post", "tiktok"]);
    expect(parsed.posts[0]).toMatchObject({ caption: "Hi", photos: [photo], frame: "square" });
    const elsewhere = parseSnapshot({ ...snapshot, posts: [{ id: "post", caption: "Hi", photos: ["https://evil.example/a.jpg"] }] }, fromStore)!;
    expect(elsewhere.posts[0]).toMatchObject({ photos: [], frame: "portrait" });
  });

  it("refuses snapshots with nothing to review, and unknown versions", () => {
    expect(parseSnapshot({ ...snapshot, posts: [] }, fromStore)).toBeNull();
    expect(parseSnapshot({ ...snapshot, posts: [{ id: "story" }] }, fromStore)).toBeNull();
    expect(parseSnapshot({ ...snapshot, v: 2 }, fromStore)).toBeNull();
    expect(parseSnapshot(null, fromStore)).toBeNull();
  });
});

describe("review answers", () => {
  it("keeps the latest answer to each post, newest first", () => {
    const answers = latestAnswers([
      { post: "blog", verdict: "changes", comment: "Shorter", name: "Ana", at: "2026-12-01T10:00:00Z" },
      { post: "blog", verdict: "approve", comment: "", name: "Ana", at: "2026-12-01T11:00:00Z" },
      { post: "post", verdict: "changes", comment: "Use the cake photo", name: "", at: "2026-12-01T10:30:00Z" },
      { post: "story", verdict: "approve", at: "2026-12-01T12:00:00Z" },
      "nonsense",
    ]);
    expect(answers.map((a) => [a.post, a.verdict])).toEqual([
      ["blog", "approve"],
      ["post", "changes"],
    ]);
  });

  it("read as one line for the photographer", () => {
    expect(answerLine({ post: "blog", verdict: "approve", name: "Ana" })).toBe("Ana approved the blog post");
    expect(answerLine({ post: "tiktok", verdict: "changes", name: " " })).toBe("Your client asked for changes to the TikTok");
  });

  it("need a well-formed token", () => {
    expect(isReviewToken("a".repeat(43))).toBe(true);
    expect(isReviewToken("a".repeat(42))).toBe(false);
    expect(isReviewToken("../../etc/passwd/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe(false);
    expect(reviewPagePath("abc")).toBe("/approve?t=abc");
  });
});

describe("review links on this computer", () => {
  useTempDataDir();

  const withPost = async (name: string) => {
    const project = await createProject(name);
    await updateProject(project.id, (p) => {
      const content = { concept: "C", slides: [], postCaption: "Caption one" };
      p.carousel = { approved: false, generatedAt: "", provider: "mock", ...content, generated: content, narrativeSnapshot: "" };
      const blog = { title: "A garden wedding", body: "## The vows\nShort." };
      p.blog = { approved: false, generatedAt: "", provider: "mock", ...blog, generated: blog, narrativeSnapshot: "" };
    });
    return project;
  };
  const tokenOf = (path: string) => new URL(path, "http://localhost").searchParams.get("t")!;

  it("needs a written post", async () => {
    const project = await createProject("Empty");
    await expect(makeReviewLink(project.id)).rejects.toMatchObject({ code: "NO_POST" });
  });

  it("opens the posts as shared, records answers, and shows them to the photographer", async () => {
    const project = await withPost("Ana and Theo");
    const made = await makeReviewLink(project.id);
    const token = tokenOf(made.path);
    expect(isReviewToken(token)).toBe(true);

    // Edits after sharing don't reach the client's page.
    await updateProject(project.id, (p) => {
      p.carousel!.postCaption = "Changed later";
    });
    const opened = (await openReview(token))!;
    expect(opened.snapshot.posts.map((p) => p.id)).toEqual(["post", "blog"]);
    expect(opened.snapshot.posts[0]).toMatchObject({ caption: "Caption one" });

    await answerReview(token, { post: "post", verdict: "changes", comment: "  Use the cake photo  ", name: "Ana" });
    const after = await answerReview(token, { post: "blog", verdict: "approve", comment: "ignored", name: "Ana" });
    expect(after.answers).toHaveLength(2);

    const status = await reviewStatus(project.id);
    expect(status.link?.expiresAt).toBe(made.expiresAt);
    expect(status.answers.find((a) => a.post === "post")).toMatchObject({ verdict: "changes", comment: "Use the cake photo", name: "Ana" });
  });

  it("refuses an empty change request and posts that weren't shared", async () => {
    const project = await withPost("Shoot");
    const token = tokenOf((await makeReviewLink(project.id)).path);
    await expect(answerReview(token, { post: "post", verdict: "changes", comment: " ", name: "" })).rejects.toMatchObject({ status: 400 });
    await expect(answerReview(token, { post: "tiktok", verdict: "approve", comment: "", name: "" })).rejects.toMatchObject({ status: 400 });
  });

  it("switches off the old link when shared again, when stopped, and when the shoot is deleted", async () => {
    const project = await withPost("Shoot");
    const first = tokenOf((await makeReviewLink(project.id)).path);
    const second = tokenOf((await makeReviewLink(project.id)).path);
    expect(await openReview(first)).toBeNull();
    await expect(answerReview(first, { post: "post", verdict: "approve", comment: "", name: "" })).rejects.toMatchObject({ status: 410 });
    expect(await openReview(second)).not.toBeNull();

    await stopReviewLinks(project.id);
    expect(await openReview(second)).toBeNull();
    expect((await reviewStatus(project.id)).link).toBeNull();

    const third = tokenOf((await makeReviewLink(project.id)).path);
    await deleteProjectCompletely(project.id);
    expect(await openReview(third)).toBeNull();
  });

  it("opens nothing for a token that was never made", async () => {
    expect(await openReview("b".repeat(43))).toBeNull();
  });
});
