import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkPublishAt, textProblem } from "@/lib/social/accounts";
import { nextGoodTime, whenWords } from "@/lib/social/bestTime";
import { featuresOf, openingOf, readTz } from "@/lib/social/features";
import { facets } from "@/lib/social/providers/bluesky";
import { errorText } from "@/lib/social/providers/http";
import { littleText } from "@/lib/social/providers/linkedin";
import { mockPosted } from "@/lib/social/providers";
import { PlatformError } from "@/lib/social/providers/types";
import {
  accountViews,
  calendar,
  cancelPost,
  connectWithPassword,
  disconnect,
  finishConnect,
  movePost,
  photoTargets,
  runPublishing,
  schedule,
  sendOne,
  startConnect,
} from "@/lib/social/publishServer";
import { seal, unseal } from "@/lib/social/seal";
import type { DuePost, PostRecord } from "@/lib/social/store";
import { deleteProjectCompletely } from "@/lib/deletion";
import { getStorage } from "@/lib/storage";
import { createProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

describe("what can be posted, and when", () => {
  it("checks times: not past, not too far ahead", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    expect(checkPublishAt("2026-12-08T12:00:00Z", now)).toEqual({ at: "2026-12-08T12:00:00.000Z" });
    expect(checkPublishAt("2026-12-07T11:00:00Z", now)).toMatchObject({ error: expect.stringMatching(/already passed/) });
    expect(checkPublishAt("2027-03-01T12:00:00Z", now)).toMatchObject({ error: expect.stringMatching(/60 days/) });
    expect(checkPublishAt("soon", now)).toMatchObject({ error: expect.any(String) });
  });

  it("says why a platform would refuse a post before it's sent", () => {
    expect(textProblem("instagram", "Hello", 0)).toMatch(/at least one photo/);
    expect(textProblem("x", "a".repeat(281), 1)).toMatch(/280 characters/);
    expect(textProblem("bluesky", "", 0)).toMatch(/nothing to post/);
    expect(textProblem("threads", "Fine", 0)).toBeNull();
  });

  it("suggests the next good hour, never sooner than half an hour away", () => {
    const morning = new Date(2026, 11, 7, 9, 0);
    expect(nextGoodTime(["instagram"], morning).getHours()).toBe(11);
    const late = new Date(2026, 11, 7, 10, 45);
    expect(nextGoodTime(["instagram"], late).getHours()).toBe(19);
    const night = new Date(2026, 11, 7, 22, 0);
    const next = nextGoodTime(["linkedin"], night);
    expect([next.getDate(), next.getHours()]).toEqual([8, 8]);
    expect(nextGoodTime(["instagram"], morning, [15]).getHours()).toBe(15);
  });

  it("says times the way people do", () => {
    const now = new Date(2026, 11, 7, 9, 0);
    expect(whenWords(new Date(2026, 11, 7, 19, 0).toISOString(), now)).toBe("today at 7:00 PM");
    expect(whenWords(new Date(2026, 11, 8, 11, 0).toISOString(), now)).toBe("tomorrow at 11:00 AM");
    expect(whenWords(new Date(2026, 11, 10, 8, 30).toISOString(), now)).toBe("Thu, Dec 10 at 8:30 AM");
  });
});

describe("what a post is like", () => {
  it("reads how it opens", () => {
    expect(openingOf("Ever wondered what fog does at 6am? Here's the answer.")).toBe("question");
    expect(openingOf("“Best day of my life,” she said.")).toBe("quote");
    expect(openingOf("3 things I learned shooting in the rain")).toBe("number");
    expect(openingOf("Fog. Again.")).toBe("short");
    expect(openingOf("We drove up before sunrise and the whole valley was still asleep under the clouds.")).toBe("statement");
  });

  it("measures time in the person's own day, length, hashtags and emoji", () => {
    // 2026-12-09 02:00 UTC is 6 PM on Tuesday Dec 8 in Los Angeles (480 minutes behind).
    const f = featuresOf("Golden hour 🌅 #wedding #love", 3, "2026-12-09T02:00:00Z", 480);
    expect(f).toMatchObject({ hour: 18, weekday: 2, hashtags: 2, photos: 3, emoji: 1, tz: 480 });
    expect(readTz("480")).toBe(480);
    expect(readTz(99999)).toBe(0);
  });
});

describe("each platform's own rules", () => {
  it("escapes LinkedIn's markup characters and keeps hashtags as hashtags", () => {
    expect(littleText("Rings (and vows) @ the barn #wedding_day")).toBe("Rings \\(and vows\\) \\@ the barn {hashtag|\\#|wedding_day}");
    expect(littleText("No tags here_ok")).toBe("No tags here\\_ok");
  });

  it("marks Bluesky links and hashtags by byte position", () => {
    const text = "Café shoot #fog https://wren.studio/blog";
    const out = facets(text) as { index: { byteStart: number; byteEnd: number }; features: { tag?: string; uri?: string }[] }[];
    const bytes = Buffer.from(text);
    const pick = (i: number) => bytes.subarray(out[i].index.byteStart, out[i].index.byteEnd).toString();
    expect(out.map((_, i) => pick(i)).sort()).toEqual(["#fog", "https://wren.studio/blog"]);
  });

  it("finds the readable message in each platform's error shape", () => {
    expect(errorText({ error: { message: "Invalid image", error_user_msg: "The photo is too small" } })).toBe("The photo is too small");
    expect(errorText({ errors: [{ message: "Duplicate content" }] })).toBe("Duplicate content");
    expect(errorText({ error: "invalid_grant", error_description: "Token expired" })).toBe("Token expired");
    expect(errorText({ message: "Rate limit" })).toBe("Rate limit");
  });
});

describe("sealed sign-ins", () => {
  useTempDataDir();
  it("can only be opened by this server, and refuse a changed value", async () => {
    const sealed = await seal({ access: "secret-token" });
    expect(sealed).toMatch(/^v1\./);
    expect(sealed).not.toContain("secret-token");
    expect(await unseal(sealed)).toEqual({ access: "secret-token" });
    const flipped = sealed.slice(0, -2) + (sealed.endsWith("A") ? "B" : "A") + sealed.slice(-1);
    await expect(unseal(flipped)).rejects.toThrow();
  });
});

describe("publish for you, end to end (stand-in platforms)", () => {
  useTempDataDir();
  beforeEach(() => {
    vi.stubEnv("CC_SOCIAL", "mock");
    mockPosted.length = 0;
  });
  afterEach(() => vi.unstubAllEnvs());

  const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

  async function connected() {
    const { url, cookie } = await startConnect("instagram", "http://localhost:3000/settings");
    const back = new URL(url);
    expect(back.pathname).toBe("/api/social/callback/instagram");
    await finishConnect("instagram", back.searchParams, cookie, "http://localhost:3000/api/social/callback/instagram");
    await connectWithPassword("bluesky", "wren.bsky.social", "abcd-efgh-ijkl-mnop");
  }

  async function photo(projectId: string) {
    const [target] = await photoTargets(projectId, 1);
    await getStorage().writeBlob(target.key, PHOTO_BYTES, "image/jpeg");
    return target.key;
  }

  it("connects through the platform's sign-in, refusing a forged or stale return", async () => {
    const { url, cookie } = await startConnect("threads", "http://localhost:3000/");
    const params = new URL(url).searchParams;
    await expect(finishConnect("threads", new URLSearchParams({ code: "mock", state: "forged" }), cookie, "http://localhost:3000/")).rejects.toThrow(/connect again/);
    await expect(finishConnect("threads", params, undefined, "http://localhost:3000/")).rejects.toThrow(/connect again/);
    await expect(finishConnect("instagram", params, cookie, "http://localhost:3000/")).rejects.toThrow(/connect again/);
    await expect(finishConnect("threads", new URLSearchParams({ error: "access_denied" }), cookie, "http://localhost:3000/")).rejects.toThrow(/wasn't connected/);
    expect(await finishConnect("threads", params, cookie, "http://localhost:3000/")).toBe("Demo Threads");
    const views = await accountViews();
    expect(views.find((v) => v.platform === "threads")).toMatchObject({ connected: true, status: "ok" });
    expect(views.find((v) => v.platform === "x")).toMatchObject({ connected: false });
    expect(JSON.stringify(views)).not.toContain("mock\""); // no tokens in what the page sees
    await disconnect("threads");
    expect((await accountViews()).find((v) => v.platform === "threads")?.connected).toBe(false);
  });

  it("schedules to each connected account, sends when due, and shows it posted", async () => {
    await connected();
    const project = await createProject("Fog wedding");
    const key = await photo(project.id);
    const { posts } = await schedule({
      projectId: project.id,
      ref: "social",
      platforms: ["instagram", "bluesky"],
      at: inAnHour(),
      texts: { instagram: "Fog rolled in #wedding", bluesky: "Fog rolled in" },
      photos: [{ key }],
      tz: 480,
    });
    expect(posts.map((p) => [p.platform, p.status, p.photos])).toEqual([
      ["instagram", "scheduled", 1],
      ["bluesky", "scheduled", 1],
    ]);
    // Not due yet: nothing goes out.
    expect(await runPublishing()).toEqual({ sent: 0, failed: 0, retrying: 0 });
    await movePost(posts[0].id, "now");
    expect(mockPosted).toEqual([{ platform: "instagram", text: "Fog rolled in #wedding", photos: 1 }]);
    const after = (await calendar()).posts;
    expect(after.find((p) => p.platform === "instagram")).toMatchObject({ status: "published", error: null });
    expect(after.find((p) => p.platform === "bluesky")?.status).toBe("scheduled");
  });

  it("refuses unconnected platforms, bad words for a platform, and photos from another shoot", async () => {
    await connected();
    const project = await createProject("Studio portraits");
    const other = await createProject("Other");
    const theirs = await photo(other.id);
    const base = { projectId: project.id, ref: "social", at: inAnHour(), photos: [], tz: 0 };
    await expect(schedule({ ...base, platforms: ["x"], texts: { x: "Hi" } })).rejects.toThrow(/Connect X first/);
    await expect(schedule({ ...base, platforms: ["instagram"], texts: { instagram: "No photo" } })).rejects.toThrow(/at least one photo/);
    await expect(schedule({ ...base, platforms: ["bluesky"], texts: { bluesky: "Hi" }, photos: [{ key: theirs }] })).rejects.toThrow(/wasn't prepared/);
    await expect(schedule({ ...base, platforms: [], texts: {} })).rejects.toThrow(/at least one/);
    await expect(photoTargets(project.id, 11)).rejects.toThrow(/up to 10/);
  });

  it("can be canceled before it goes, and a deleted shoot's posts are canceled", async () => {
    await connected();
    const project = await createProject("Engagement");
    const base = { projectId: project.id, ref: "social", platforms: ["bluesky" as const], at: inAnHour(), texts: { bluesky: "Hi" }, photos: [], tz: 0 };
    const { posts } = await schedule(base);
    await cancelPost(posts[0].id);
    await schedule(base);
    await deleteProjectCompletely(project.id);
    expect((await calendar()).posts.map((p) => p.status)).toEqual(["canceled", "canceled"]);
  });

  it("says plainly why a post didn't go out, and retries only what might work later", async () => {
    const post = { id: "p", platform: "instagram", body: "Hi", media: [{ url: "https://x/a.jpg" }], attempts: 1 } as PostRecord;
    const account = { platform: "instagram", accountId: "1", name: "A", handle: null, extra: {}, sealed: await seal({ access: "t" }), expiresAt: null, status: "ok", connectedAt: "" } as const;
    const save = async () => undefined;
    const due = (over: Partial<DuePost>): DuePost => ({ post, account, userId: null, studio: true, ...over });
    expect(await sendOne(due({ studio: false }), save)).toMatchObject({ outcome: "failed", error: expect.stringMatching(/Studio plan had ended/) });
    expect(await sendOne(due({ account: null }), save)).toMatchObject({ outcome: "failed", error: expect.stringMatching(/isn't connected/) });
    expect(await sendOne(due({ account: { ...account, status: "reconnect" } }), save)).toMatchObject({ error: expect.stringMatching(/Connect it again/) });

    vi.stubEnv("CC_SOCIAL", "mock");
    const providers = await import("@/lib/social/providers");
    const spy = vi.spyOn(providers, "providerFor");
    const failing = (error: Error) =>
      spy.mockReturnValue({ platform: "instagram", configured: () => true, refresh: async () => null, publish: async () => Promise.reject(error) });
    failing(new PlatformError("Instagram asked to slow down.", { retry: true }));
    expect(await sendOne(due({}), save)).toMatchObject({ outcome: "retry" });
    expect(await sendOne(due({ post: { ...post, attempts: 3 } }), save)).toMatchObject({ outcome: "failed", error: "Instagram asked to slow down." });
    failing(new PlatformError("Instagram said: the caption has a banned hashtag"));
    expect(await sendOne(due({}), save)).toMatchObject({ outcome: "failed", error: expect.stringMatching(/banned hashtag/) });
    spy.mockRestore();
  });
});
