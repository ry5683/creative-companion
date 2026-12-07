import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Direct posting is off unless switched on (lib/social/directPosting.ts): these check the app as it ships.
vi.hoisted(() => {
  delete process.env.NEXT_PUBLIC_CC_DIRECT_POSTING;
});
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { mockPosted } from "@/lib/social/providers";
import {
  calendar,
  connectWithPassword,
  markPostedByHand,
  movePost,
  photoTargets,
  readScheduleRequest,
  runPublishing,
  runReady,
  schedule,
  scheduleWeek,
  startConnect,
} from "@/lib/social/publishServer";
import { webPostLink } from "@/lib/shareToApp";
import { getStorage } from "@/lib/storage";
import { createProject, updateProject } from "@/lib/store";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

describe("where a computer posts", () => {
  it("opens the composer with the words in where the site takes them, else the site", () => {
    expect(webPostLink("x", "Fog rolled in")).toBe("https://x.com/intent/tweet?text=Fog%20rolled%20in");
    expect(webPostLink("bluesky", "Hi")).toBe("https://bsky.app/intent/compose?text=Hi");
    expect(webPostLink("instagram", "Hi")).toBe("https://www.instagram.com/");
    expect(webPostLink("tiktok", "Hi")).toBe("https://www.tiktok.com/upload");
  });
});

describe("posting through the share sheet, while direct posting is off", () => {
  useTempDataDir();
  beforeEach(() => {
    vi.stubEnv("CC_SOCIAL", "mock");
    mockPosted.length = 0;
  });
  afterEach(() => vi.unstubAllEnvs());

  const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

  async function photo(projectId: string) {
    const [target] = await photoTargets(projectId, 1);
    await getStorage().writeBlob(target.key, PHOTO_BYTES, "image/jpeg");
    return target.key;
  }

  it("is off, and accounts can't be connected", async () => {
    expect(DIRECT_POSTING).toBe(false);
    await expect(startConnect("instagram", "http://localhost:3000/settings")).rejects.toThrow(/coming later/);
    await expect(connectWithPassword("bluesky", "wren.bsky.social", "abcd-efgh-ijkl-mnop")).rejects.toThrow(/coming later/);
  });

  it("turns any schedule into a reminder, which needs no account and is posted by hand", async () => {
    expect(readScheduleRequest({ mode: "auto" }).mode).toBe("hand");
    expect(readScheduleRequest({ mode: "ask" }).mode).toBe("hand");
    const project = await createProject("Fog wedding");
    const key = await photo(project.id);
    const request = readScheduleRequest({
      projectId: project.id,
      ref: "social",
      platforms: ["instagram", "x"],
      at: inAnHour(),
      texts: { instagram: "Fog rolled in #wedding", x: "Fog rolled in" },
      photos: [{ key }],
      tz: 0,
      mode: "auto",
    });
    const { posts } = await schedule(request);
    expect(posts.map((p) => [p.platform, p.mode, p.status, p.photos])).toEqual([
      ["instagram", "hand", "scheduled", 1],
      ["x", "hand", "scheduled", 1],
    ]);
    await expect(schedule({ ...request, at: "now" })).rejects.toThrow(/tap Post/);

    // At its time it waits for the person (notification and email), never goes out by itself.
    await movePost(posts[0].id, new Date(Date.now() + 60_000).toISOString());
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ["Date"] });
    try {
      expect(await runPublishing()).toEqual({ sent: 0, failed: 0, retrying: 0 });
      expect((await runReady()).ready).toBe(1);
    } finally {
      vi.useRealTimers();
    }
    expect(mockPosted).toEqual([]);
    expect((await calendar()).posts[0]).toMatchObject({ status: "waiting", mode: "hand" });
    await markPostedByHand(posts[0].id);
    expect((await calendar()).posts[0].status).toBe("published");
  });

  it("puts every post of a week on the calendar to post by hand", async () => {
    const project = await createProject("Harbor elopement");
    await updateProject(project.id, (p) => {
      p.weekPlan = {
        startsOn: "2026-12-08",
        generatedAt: "",
        provider: "mock",
        posts: [
          { id: "w1", day: 0, time: "11:00", channel: "instagram", angle: "First look", caption: "Fog on the harbor", photoIds: [] },
          { id: "w2", day: 0, time: "19:00", channel: "bluesky", angle: "A story", caption: "They wrote their own vows", photoIds: [] },
        ],
      };
    });
    const key = await photo(project.id);
    const { posts } = await scheduleWeek({
      projectId: project.id,
      ask: false,
      tz: 0,
      posts: [
        { weekPostId: "w1", at: inAnHour(), photos: [{ key }] },
        { weekPostId: "w2", at: inAnHour(), photos: [] },
      ],
    });
    expect(posts.map((p) => [p.platform, p.mode])).toEqual([
      ["instagram", "hand"],
      ["bluesky", "hand"],
    ]);
  });
});
