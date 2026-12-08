import { describe, expect, it } from "vitest";
import { buildContext } from "@/lib/prompts";
import { allApproved, latestAnswers, latestWords, parseSnapshot } from "@/lib/review";
import { answerReview, leaveKindWords, makeReviewLink, openReview, reviewStatus } from "@/lib/reviewServer";
import { getSettings, updateSettings } from "@/lib/settings";
import { addPhoto, createProject, updateProject } from "@/lib/store";
import { makeQuotePost } from "@/lib/testimonialServer";
import { readGoogleReviewLink, readTestimonial } from "@/lib/testimonials";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

/** Testimonials: kind words after approval, the Google review nudge, quote posts (lib/testimonials.ts). */

describe("Google review links", () => {
  it("keep only Google's own https addresses", () => {
    expect(readGoogleReviewLink("https://g.page/r/CabcDEF123/review")).toBe("https://g.page/r/CabcDEF123/review");
    expect(readGoogleReviewLink(" https://search.google.com/local/writereview?placeid=ChIJ ")).toBe(
      "https://search.google.com/local/writereview?placeid=ChIJ",
    );
    expect(readGoogleReviewLink("https://maps.app.goo.gl/xyz")).toBe("https://maps.app.goo.gl/xyz");
    expect(readGoogleReviewLink("http://g.page/r/x/review")).toBeNull();
    expect(readGoogleReviewLink("https://g.page.evil.com/r/x")).toBeNull();
    expect(readGoogleReviewLink("https://google.com.evil.com/")).toBeNull();
    expect(readGoogleReviewLink("javascript:alert(1)")).toBeNull();
    expect(readGoogleReviewLink("https://user:pw@g.page/r/x")).toBeNull();
  });

  it("only reach the client's page when they are Google's", () => {
    const base = { v: 1, shoot: "S", from: "Ana", posts: [{ id: "blog", title: "T", body: "B", photos: [] }] };
    expect(parseSnapshot({ ...base, googleReview: "https://g.page/r/x/review" }, () => true)?.googleReview).toBe("https://g.page/r/x/review");
    expect(parseSnapshot({ ...base, googleReview: "https://example.com" }, () => true)?.googleReview).toBeUndefined();
  });
});

describe("kind words", () => {
  useTempDataDir();

  it("are read apart from the answers, latest first, private unless shared", () => {
    const raw = [
      { post: "post", verdict: "approve", comment: "", name: "Ana", at: "2026-12-01T10:00:00Z" },
      { post: "words", verdict: "private", comment: "Lovely day.", name: "Ana", at: "2026-12-01T11:00:00Z" },
      { post: "words", verdict: "share", comment: " So easy to work with. ", name: "Ana", at: "2026-12-01T12:00:00Z" },
      { post: "words", verdict: "maybe", comment: "x", name: "", at: "2026-12-01T13:00:00Z" },
    ];
    expect(latestAnswers(raw).map((a) => a.post)).toEqual(["post"]);
    expect(latestWords(raw)).toEqual({ text: "So easy to work with.", name: "Ana", share: true, at: "2026-12-01T12:00:00Z" });
    expect(latestWords([])).toBeNull();
  });

  it("are asked for once every post is approved, then become a quote post", async () => {
    await updateSettings({ googleReview: "https://g.page/r/abc/review" });
    expect((await getSettings()).googleReview).toBe("https://g.page/r/abc/review");
    await expect(updateSettings({ googleReview: "https://example.com/review" })).rejects.toMatchObject({ status: 400 });

    const project = await createProject("Ana and Theo");
    for (let i = 0; i < 2; i++) await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `${i}.jpg` });
    const shot = await updateProject(project.id, (p) => {
      const content = { concept: "C", slides: [{ photoId: p.photos[1].id, caption: "" }], postCaption: "Caption" };
      p.carousel = { approved: false, generatedAt: "", provider: "mock", ...content, generated: content, narrativeSnapshot: "" };
      p.details = [{ id: "d", label: "Venue", value: "Rosewood Barn", source: "manual" }];
      p.okToPost = "limits";
      p.postLimits = ["noPlace"];
    });
    const token = new URL((await makeReviewLink(project.id)).path, "http://localhost").searchParams.get("t")!;
    const opened = (await openReview(token))!;
    expect(opened.snapshot.googleReview).toBe("https://g.page/r/abc/review");
    expect(opened.words).toBeNull();

    // Not before everything is approved.
    expect(allApproved(opened)).toBe(false);
    await expect(leaveKindWords(token, { text: "Wonderful", name: "Ana", share: true })).rejects.toMatchObject({ status: 400 });
    await answerReview(token, { post: "post", verdict: "approve", comment: "", name: "Ana" });

    // Kept just for the photographer: no quote post.
    await leaveKindWords(token, { text: "Thank you!", name: "Ana", share: false });
    await expect(makeQuotePost(project.id)).rejects.toMatchObject({ code: "WORDS_PRIVATE" });

    const after = await leaveKindWords(token, { text: "  Ana made us feel at home all day.  ", name: "Ana Ruiz", share: true });
    expect(after.words).toMatchObject({ text: "Ana made us feel at home all day.", name: "Ana Ruiz", share: true });
    expect((await reviewStatus(project.id)).words?.share).toBe(true);
    await expect(leaveKindWords(token, { text: "  ", name: "", share: true })).rejects.toMatchObject({ status: 400 });

    const quote = await makeQuotePost(project.id);
    expect(quote.name).toBe("Kind words: Ana and Theo");
    expect(quote.make).toEqual(["carousel"]);
    expect(quote.testimonial).toEqual({ quote: "Ana made us feel at home all day.", name: "Ana Ruiz", shoot: "Ana and Theo", fromProjectId: project.id });
    expect(quote.okToPost).toBe("limits");
    expect(quote.photos).toHaveLength(2);
    // The photo the client approved in the post comes first.
    expect(quote.photos[0].originalName).toBe(shot.photos[1].originalName);
    const context = buildContext(quote);
    expect(context).toContain(`"Ana made us feel at home all day."`);
    expect(context).toMatch(/word for word/);
    expect(context).toContain("Credit them to Ana Ruiz");

    // The same words twice open the same quote post.
    expect((await makeQuotePost(project.id)).id).toBe(quote.id);
  });

  it("refuse a shoot without words", async () => {
    const project = await createProject("Quiet");
    await expect(makeQuotePost(project.id)).rejects.toMatchObject({ code: "NO_WORDS" });
    expect(readTestimonial({ quote: "  " })).toBeUndefined();
  });
});
