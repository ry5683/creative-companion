import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import { updateSettings } from "@/lib/settings";
import { addPhoto, createProject, updateProject } from "@/lib/store";
import type { Project } from "@/lib/types";
import { CHANNEL_LIMIT, MAX_WEEK_POSTS, planSlots, postCounts, readDate, weekCalendar, weekChannels, weekdayOf } from "@/lib/weekPlan";
import { changeWeekPost, makeWeekPlan, parseWeekReply, removeWeekPlan } from "@/lib/weekPlanServer";
import { PHOTO_BYTES, useTempDataDir } from "./helpers";

const photos = Array.from({ length: 8 }, (_, i) => ({ id: `ph${i}` })) as Project["photos"];
const shoot = {
  photos,
  carousel: { slides: [{ photoId: "ph2" }, { photoId: "ph0" }, { photoId: "ph5" }] },
  blog: { photoIds: ["ph1", "ph9"] },
  reel: { shots: [{ photoId: "ph3" }, { photoId: null }, { photoId: "ph4" }] },
} as unknown as Project;

// Monday, December 7, 2026.
const MONDAY = "2026-12-07";

describe("laying out the week", () => {
  const all = weekChannels(shoot, ["instagram", "facebook", "x", "threads", "linkedin", "bluesky"]);

  it("uses the chosen platforms plus TikTok and the blog when they're written", () => {
    expect(weekChannels(shoot, ["instagram"])).toEqual(["instagram", "tiktok", "blog"]);
    expect(weekChannels({ reel: null, blog: null }, ["x", "instagram"])).toEqual(["instagram", "x"]);
  });

  it("keeps the week to twelve posts, trimming the least central channels first", () => {
    const counts = postCounts(all);
    expect([...counts.values()].reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(MAX_WEEK_POSTS);
    expect(counts.get("instagram")).toBe(3);
    expect(counts.get("bluesky")).toBe(1);
  });

  it("opens with the main Instagram post on day one, never doubles a channel in a day, and caps each day at three", () => {
    for (const start of [MONDAY, "2026-12-05", "2026-12-06"]) {
      const slots = planSlots(shoot, all, start);
      expect(slots[0]).toMatchObject({ day: 0, channel: "instagram", photoIds: ["ph2", "ph0", "ph5"] });
      for (let day = 0; day < 7; day++) {
        const today = slots.filter((s) => s.day === day);
        expect(today.length).toBeLessThanOrEqual(3);
        expect(new Set(today.map((s) => s.channel)).size).toBe(today.length);
      }
      // LinkedIn on weekdays only.
      for (const s of slots.filter((s) => s.channel === "linkedin")) expect([0, 6]).not.toContain(weekdayOf(start, s.day));
      expect(slots.map((s) => s.label)).toEqual(slots.map((_, i) => `S${i + 1}`));
    }
  });

  it("gives the TikTok and blog their own photos, and rotates single photos so days differ", () => {
    const slots = planSlots(shoot, all, MONDAY);
    expect(slots.find((s) => s.channel === "tiktok")?.photoIds).toEqual(["ph3", "ph4"]);
    expect(slots.find((s) => s.channel === "blog")?.photoIds).toEqual(["ph1"]);
    const singles = slots.filter((s, i) => i > 0 && !["tiktok", "blog"].includes(s.channel)).map((s) => s.photoIds[0]);
    expect(new Set(singles).size).toBe(Math.min(singles.length, photos.length));
  });

  it("reads only real calendar dates", () => {
    expect(readDate("2026-12-07")).toBe("2026-12-07");
    expect(readDate("2026-02-30")).toBeNull();
    expect(readDate("12/07/2026")).toBeNull();
  });
});

describe("the AI's reply", () => {
  const project = { ...shoot, photos: [{ id: "a" }, { id: "b" }], notes: [], details: [] } as unknown as Project;
  const slots = [
    { label: "S1", day: 0, time: "11:00", channel: "instagram" as const, photoIds: ["a"] },
    { label: "S2", day: 1, time: "09:00", channel: "x" as const, photoIds: ["b"] },
  ];

  it("matches posts to slots, keeps photos real and words within each channel's limit", () => {
    const raw = JSON.stringify({
      posts: [
        { slot: "S2", angle: "The rings", caption: "x".repeat(400), photos: ["P1", "P9"] },
        { slot: "S1", angle: "The main post", caption: "Hello", photos: ["P7"] },
      ],
    });
    const [first, second] = parseWeekReply(project, raw, slots);
    expect(first).toMatchObject({ channel: "instagram", angle: "The main post", caption: "Hello", photoIds: ["a"] });
    expect(second).toMatchObject({ channel: "x", angle: "The rings", photoIds: ["a"] });
    expect(second.caption).toHaveLength(CHANNEL_LIMIT.x);
  });

  it("falls back to the planned slot when a post is missing", () => {
    const [, second] = parseWeekReply(project, JSON.stringify({ posts: [{ slot: "S1", caption: "Hi" }] }), slots);
    expect(second).toMatchObject({ day: 1, caption: "", photoIds: ["b"] });
  });
});

describe("the calendar file", () => {
  it("has one reminder per post at the photographer's local time, with the words escaped", () => {
    const ics = weekCalendar(
      {
        startsOn: "2026-12-30",
        generatedAt: "",
        provider: "mock",
        posts: [{ id: "p1", day: 3, time: "19:00", channel: "instagram", angle: "The toast", caption: `Line one, with a comma; and more\nLine two ${"long ".repeat(30)}`, photoIds: [] }],
      },
      "Ana and Theo",
      new Date("2026-12-06T12:00:00Z"),
    );
    expect(ics).toContain("DTSTART:20270102T190000\r\n");
    expect(ics).toContain("DTEND:20270102T191500\r\n");
    expect(ics).toContain("SUMMARY:Post to Instagram: The toast");
    expect(ics).toContain("Line one\\, with a comma\\; and more\\nLine two");
    for (const line of ics.split("\r\n")) expect(line.length).toBeLessThanOrEqual(75);
  });
});

describe("planning a shoot's week", () => {
  useTempDataDir();

  it("needs written posts, then plans the week, lets posts be edited and ticked off, and can be removed", async () => {
    const project = await createProject("Ana and Theo");
    await expect(makeWeekPlan(project.id, MONDAY, { provider: new MockProvider() })).rejects.toMatchObject({ code: "NO_POST" });

    for (let i = 0; i < 3; i++) await addPhoto(project.id, { bytes: PHOTO_BYTES, mimeType: "image/jpeg", originalName: `${i}.jpg` });
    await updateSettings({ platforms: ["instagram", "linkedin"] });
    await updateProject(project.id, (p) => {
      p.notes = [{ id: "n1", text: "Garden wedding at Rosewood.", source: "manual" }];
      p.narrative = { approved: true, generatedAt: "", provider: "mock", generated: { text: "Story", paragraphs: [] }, text: "Story" };
      const content = { concept: "C", slides: p.photos.map((ph) => ({ photoId: ph.id, caption: "" })), postCaption: "The main caption" };
      p.carousel = { approved: true, generatedAt: "", provider: "mock", ...content, generated: content, narrativeSnapshot: "" };
    });

    const planned = (await makeWeekPlan(project.id, MONDAY, { provider: new MockProvider() })).weekPlan!;
    expect(planned.startsOn).toBe(MONDAY);
    expect(planned.posts.map((p) => p.channel).sort()).toEqual(["instagram", "instagram", "instagram", "linkedin"]);
    expect(planned.posts.find((p) => p.day === 0 && p.channel === "instagram")?.caption).toBe("The main caption");

    const post = planned.posts[1];
    const edited = await changeWeekPost(project.id, post.id, { caption: "New words", done: true });
    expect(edited.weekPlan?.posts.find((p) => p.id === post.id)).toMatchObject({ caption: "New words", done: true });
    await expect(changeWeekPost(project.id, "nope", { done: true })).rejects.toMatchObject({ status: 404 });

    expect((await removeWeekPlan(project.id)).weekPlan).toBeNull();
  });
});
