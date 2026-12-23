import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// These cover posting straight to the platforms, which is switched off by default (lib/social/directPosting.ts).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CC_DIRECT_POSTING = "on";
});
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
  approvePost,
  calendar,
  cancelPost,
  editPost,
  markPostedByHand,
  postPhoto,
  runReady,
  scheduleWeek,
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
import { isPublicHttps } from "@/lib/publicAddress";
import { seal, unseal } from "@/lib/social/seal";
import type { DuePost, PostRecord } from "@/lib/social/store";
import { deleteProjectCompletely } from "@/lib/deletion";
import { getStorage } from "@/lib/storage";
import { createProject, updateProject } from "@/lib/store";
import { applyPatch } from "@/lib/service";
import { removeWeekPlan } from "@/lib/weekPlanServer";
import { readyEmail, readyMessage, notifyReady } from "@/lib/social/notify";
import webpush from "web-push";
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
    // Change one character in the middle (the last ones can be spare base64 bits), always to a different one.
    const at = Math.floor(sealed.length * 0.6);
    const flipped = sealed.slice(0, at) + (sealed[at] === "A" ? "B" : "A") + sealed.slice(at + 1);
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

  it("takes a shoot set to Don't post off the calendar, and won't schedule it again", async () => {
    await connected();
    const project = await createProject("Private family session");
    const base = { projectId: project.id, ref: "social", platforms: ["bluesky" as const], at: inAnHour(), texts: { bluesky: "Hi" }, photos: [], tz: 0 };
    await schedule(base);
    await applyPatch(project.id, { okToPost: "no" });
    expect((await calendar()).posts.map((p) => p.status)).toEqual(["canceled"]);
    await expect(schedule(base)).rejects.toMatchObject({ code: "NOT_OK_TO_POST" });
  });

  /** A shoot with a week plan: Instagram (connected), TikTok and Threads (not connected), at the times given. */
  async function plannedWeek(times: string[]) {
    const project = await createProject("Harbor elopement");
    const at = (iso: string) => {
      const d = new Date(iso);
      return { day: 0, time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` };
    };
    await updateProject(project.id, (p) => {
      p.weekPlan = {
        startsOn: "2026-12-08",
        generatedAt: "",
        provider: "mock",
        posts: [
          { id: "w1", ...at(times[0]), channel: "instagram", angle: "First look", caption: "Fog on the harbor #elopement", photoIds: [] },
          { id: "w2", ...at(times[1]), channel: "tiktok", angle: "Behind the scenes", caption: "How we got this shot", photoIds: [] },
          { id: "w3", ...at(times[2]), channel: "threads", angle: "A story", caption: "They wrote their own vows", photoIds: [] },
        ],
      };
    });
    return project;
  }

  it("puts a week on the calendar: connected accounts ask first, the rest are by hand, past posts are left out", async () => {
    await connected();
    const project = await plannedWeek([inAnHour(), inAnHour(), inAnHour()]);
    const key = await photo(project.id);
    const past = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const result = await scheduleWeek({
      projectId: project.id,
      ask: true,
      tz: 480,
      posts: [
        { weekPostId: "w1", at: inAnHour(), photos: [{ key }] },
        { weekPostId: "w2", at: inAnHour(), photos: [{ key }] },
        { weekPostId: "w3", at: past, photos: [] },
        { weekPostId: "not-in-plan", at: inAnHour(), photos: [] },
      ],
    });
    expect(result.skipped).toBe(1);
    expect(result.posts.map((p) => [p.platform, p.mode, p.ref, p.status])).toEqual([
      ["instagram", "ask", "week:w1", "scheduled"],
      ["tiktok", "hand", "week:w2", "scheduled"],
    ]);
    // Planned again: the old ones come off, the new ones go on.
    const again = await scheduleWeek({ projectId: project.id, ask: false, tz: 480, posts: [{ weekPostId: "w1", at: inAnHour(), photos: [{ key }] }] });
    expect(again.posts.filter((p) => p.status !== "canceled").map((p) => [p.platform, p.mode])).toEqual([["instagram", "auto"]]);
    await removeWeekPlan(project.id);
    expect((await calendar()).posts.every((p) => p.status === "canceled")).toBe(true);
    await expect(scheduleWeek({ projectId: project.id, ask: true, tz: 0, posts: [] })).rejects.toThrow(/Plan the week first/);
  });

  it("when the time comes, waits for the person and tells them; Post it sends it, a by-hand post is marked posted", async () => {
    await connected();
    const project = await plannedWeek([inAnHour(), inAnHour(), inAnHour()]);
    const key = await photo(project.id);
    const { posts } = await scheduleWeek({
      projectId: project.id,
      ask: true,
      tz: 0,
      posts: [
        { weekPostId: "w1", at: inAnHour(), photos: [{ key }] },
        { weekPostId: "w2", at: inAnHour(), photos: [{ key }] },
      ],
    });
    const [ask, hand] = posts;
    // Not due yet; then due.
    expect(await runReady()).toEqual({ ready: 0, people: 0 });
    const { movePost: move } = await import("@/lib/social/publishServer");
    await move(ask.id, new Date(Date.now() + 60_000).toISOString());
    await move(hand.id, new Date(Date.now() + 60_000).toISOString());
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ["Date"] });
    try {
      expect(await runPublishing()).toEqual({ sent: 0, failed: 0, retrying: 0 });
      expect((await runReady()).ready).toBe(2);
      expect((await runReady()).ready).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    let now = (await calendar()).posts;
    expect(now.map((p) => p.status)).toEqual(["waiting", "waiting"]);
    expect(mockPosted).toEqual([]);

    // Changing the words keeps it waiting; the photo can be previewed and downloaded.
    await editPost(ask.id, "Fog on the harbor, edited");
    expect((await calendar()).posts[0]).toMatchObject({ status: "waiting", text: "Fog on the harbor, edited" });
    const preview = await postPhoto(ask.id, 0, false);
    expect(preview.headers.get("content-type")).toBe("image/jpeg");
    expect((await postPhoto(hand.id, 0, true)).headers.get("content-disposition")).toMatch(/attachment; filename="Harbor elopement - TikTok 1.jpg"/);
    await expect(postPhoto(ask.id, 5, false)).rejects.toThrow(/isn't part of this post/);

    await expect(approvePost(hand.id)).rejects.toThrow(/can't be posted to by the app/);
    await expect(markPostedByHand(ask.id)).rejects.toThrow(/goes out by itself/);
    await approvePost(ask.id, "Fog on the harbor, final");
    expect(mockPosted).toEqual([{ platform: "instagram", text: "Fog on the harbor, final", photos: 1 }]);
    await markPostedByHand(hand.id, "https://www.tiktok.com/@wren/video/1");
    now = (await calendar()).posts;
    expect(now.map((p) => [p.platform, p.status])).toEqual([
      ["instagram", "published"],
      ["tiktok", "published"],
    ]);
    expect(now[1].url).toBe("https://www.tiktok.com/@wren/video/1");
  });

  it("says what's ready in a notification and an email, and forgets devices that stopped taking them", async () => {
    const post = { id: "p1", platform: "instagram" as const, mode: "ask" as const, body: "Fog <b>rolled</b> in", projectName: "Fog & light", media: [{ url: "https://cdn.test/1.jpg" }] };
    const hand = { ...post, id: "p2", platform: "tiktok" as const, mode: "hand" as const, media: [] };
    expect(readyMessage([post])).toMatchObject({ title: "Ready to post on Instagram", path: "/calendar?ready=p1#ready", image: "https://cdn.test/1.jpg" });
    expect(readyMessage([hand]).title).toBe("Time to post on TikTok");
    expect(readyMessage([post, hand])).toMatchObject({ title: "2 posts are ready for you", body: "For Instagram and TikTok. Tap to see them and post.", path: "/calendar#ready" });
    const email = readyEmail([post, hand], "https://creative-companion.app");
    expect(email.html).toContain("Fog &lt;b&gt;rolled&lt;/b&gt; in");
    expect(email.html).toContain('src="https://cdn.test/1.jpg"');
    expect(email.html).toContain("https://creative-companion.app/calendar#ready");
    expect(email.text).toContain("TikTok (post it yourself):");

    vi.stubEnv("CC_PUSH_PUBLIC_KEY", "BOr6v2vQ2Xo1y9kq8Qyq3c0f0b6J0Q2b3XjVt8a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6");
    vi.stubEnv("CC_PUSH_PRIVATE_KEY", "private");
    vi.stubEnv("CC_SITE_URL", "https://creative-companion.app");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("CC_EMAIL_FROM", "Creative Companion <app@creative-companion.app>");
    const sendSpy = vi.spyOn(webpush, "sendNotification").mockImplementation(async (sub) => {
      if (sub.endpoint.includes("gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
      return { statusCode: 201, body: "", headers: {} };
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    const forgotten: string[] = [];
    const record = { ...post, projectId: "x", ref: "week:w1", coverPhotoId: null, publishAt: "2026-12-08T19:00:00Z", status: "waiting" as const } as unknown as PostRecord;
    const devices = [
      { endpoint: "https://push.test/ok", p256dh: "k", auth: "a" },
      { endpoint: "https://push.test/gone", p256dh: "k", auth: "a" },
    ];
    const tally = await notifyReady([{ post: record, userId: "u1", email: "ana@example.com", devices, studio: true }], {
      forgetDevice: async (endpoint) => void forgotten.push(endpoint),
    });
    expect(tally).toEqual({ people: 1, pushes: 1, emails: 1 });
    expect(forgotten).toEqual(["https://push.test/gone"]);
    expect(JSON.parse(String(sendSpy.mock.calls[0][1]))).toMatchObject({ title: "Ready to post on Instagram", url: "/calendar?ready=p1#ready" });
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toMatchObject({ to: ["ana@example.com"], subject: "Ready to post on Instagram" });
    sendSpy.mockRestore();
    fetchSpy.mockRestore();
  });

  it("never fetches a photo or calls a server from an address planted in the database", async () => {
    vi.stubEnv("CC_SOCIAL", ""); // the real Bluesky code, not the stand-in
    vi.stubEnv("CC_STORAGE", "supabase");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ blob: {}, uri: "at://did/x/1" }), { status: 200 }));
    vi.stubEnv("CC_SOCIAL_KEY", "a long test key");
    const sealed = await seal({ access: "t" });
    const send = (photo: string, server: string) =>
      sendOne(
        {
          post: { id: "p", platform: "bluesky", body: "Hi", media: [{ url: photo }], attempts: 1 } as PostRecord,
          account: { platform: "bluesky", accountId: "did", name: "A", handle: null, extra: { server }, sealed, expiresAt: null, status: "ok", connectedAt: "" },
          userId: "u1",
          studio: true,
        },
        async () => undefined,
      );
    const photo = "https://proj.supabase.co/storage/v1/object/sign/photos/u1/a.jpg?token=t";
    for (const bad of ["http://169.254.169.254/latest", "https://evil.example/a.jpg", "https://proj.supabase.co.evil.example/storage/v1/object/sign/photos/a",
      "https://proj.supabase.co/storage/v1/object/sign/photos/../../../../../auth/v1/verify?redirect_to=x", "https://proj.supabase.co/storage/v1/object/sign/photos/%2e%2e/kits/a", "https://proj.supabase.co/storage/v1/object/sign/photos/..%2f..%2fkits/a",
    ]) {
      expect(await send(bad, "https://bsky.social")).toMatchObject({ outcome: "failed", error: expect.stringMatching(/isn't one of yours/) });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await send(photo, "https://127.0.0.1")).toMatchObject({ outcome: "failed", error: expect.stringMatching(/address can't be used/) });
    // Only the person's own photo was fetched.
    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([photo]);
    expect(await send(photo, "https://pds.example.com")).toMatchObject({ outcome: "published" });
    fetchSpy.mockRestore();
  });

  it("tells a public https address from one only this server could reach", () => {
    for (const ok of ["https://bsky.social", "https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/x"]) expect(isPublicHttps(ok), ok).toBe(true);
    for (const bad of [
      "http://bsky.social", "https://127.0.0.1", "https://2130706433", "https://0x7f.1", "https://[::1]", "https://localhost", "https://localhost.", "https://localhost..", "https://router.home.arpa", "https://api.localhost",
      "https://db.internal", "https://a.example.com:8443", "https://me:pw@a.example.com", "file:///etc/passwd", "nonsense", null,
    ]) expect(isPublicHttps(bad), String(bad)).toBe(false);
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

  it("invites the shoot's vendors as Instagram collaborators, cleaned and at most three", async () => {
    const account = { platform: "instagram", accountId: "1", name: "A", handle: null, extra: {}, sealed: await seal({ access: "t" }), expiresAt: null, status: "ok", connectedAt: "" } as const;
    const post = {
      id: "p",
      platform: "instagram",
      body: "Hi",
      media: [{ url: "https://x/a.jpg" }],
      attempts: 1,
      features: { collaborators: ["wildstem", "Bad Name", "rosewood", "three", "four"] },
    } as unknown as PostRecord;
    vi.stubEnv("CC_SOCIAL", "mock");
    const providers = await import("@/lib/social/providers");
    const sent: unknown[] = [];
    const spy = vi.spyOn(providers, "providerFor").mockReturnValue({
      platform: "instagram",
      configured: () => true,
      refresh: async () => null,
      publish: async (_c, outgoing) => {
        sent.push(outgoing.collaborators);
        return { id: "1", url: null };
      },
    });
    expect(await sendOne({ post, account, userId: null, studio: true }, async () => undefined)).toMatchObject({ outcome: "published" });
    expect(sent).toEqual([["wildstem", "rosewood", "three"]]);
    spy.mockRestore();
  });
});
