import { describe, expect, it, vi } from "vitest";

// These cover posting straight to the platforms, which is switched off by default (lib/social/directPosting.ts).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CC_DIRECT_POSTING = "on";
});
import { monthBounds, shiftMonth, type MonthlyReport } from "@/lib/monthlyReport";
import { buildResultsMonth, changeWords, cut, GLOSSARY, tellMonth, timeWords } from "@/lib/reportStory";
import type { MeasuredPost } from "@/lib/social/results";

const DEC = "2026-12";
let n = 0;
function post(day: number, likes: number, extra: Partial<MeasuredPost> = {}, month = 12): MeasuredPost {
  n++;
  return {
    id: `p${n}`,
    platform: "instagram",
    projectId: "s1",
    projectName: "Fog wedding",
    text: `Post ${n}\nmore words`,
    url: null,
    coverPhotoId: null,
    publishedAt: `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T18:00:00.000Z`,
    features: { hour: 12, weekday: 3, chars: 300, hashtags: 2, photos: 3, opening: "statement" },
    results: { likes, comments: 0 },
    ...extra,
  };
}

function report(over: Partial<MonthlyReport> = {}): MonthlyReport {
  return {
    month: DEC,
    creatorId: "studio",
    creatorName: "Maya",
    shoots: 3,
    approved: { social: 6, blog: 2, tiktok: 0, total: 8 },
    firstTry: 6,
    edited: 1,
    rewrites: 1,
    before: { approved: 5, firstTry: 2 },
    minutesSaved: 240,
    changedMost: [{ text: "shorter openings", times: 3 }],
    partsChanged: [],
    wordsLanded: [],
    wordsAdded: [],
    wordsCut: [],
    tones: [],
    learned: [],
    posts: [],
    ...over,
  };
}

const month = (measured: MeasuredPost[], publishedAts = measured.map((p) => p.publishedAt)) =>
  buildResultsMonth({ measured, publishedAts, bounds: monthBounds(DEC), before: monthBounds(shiftMonth(DEC, -1)) });

describe("the month's results", () => {
  it("adds up this month, compares with last month, and picks the best post against the usual", () => {
    const r = month([post(2, 100), post(5, 300), post(9, 120), post(20, 10, {}, 11)], [
      ...["2026-12-02", "2026-12-05", "2026-12-09", "2026-12-28"].map((d) => `${d}T18:00:00.000Z`),
    ]);
    expect(r.published).toBe(4);
    expect(r.measured).toBe(3);
    expect(r.interactions).toBe(520);
    expect(r.before).toBe(10);
    expect(r.best?.interactions).toBe(300);
    expect(r.usual).toBe(120);
    expect(r.posts.map((p) => p.interactions)).toEqual([100, 300, 120]);
    expect(r.reach).toBeNull();
  });

  it("adds up reach only where a platform gives it", () => {
    expect(month([post(2, 10, { results: { likes: 10, reach: 400 } }), post(3, 10, { platform: "x" })]).reach).toBe(400);
  });
});

describe("the month in plain words", () => {
  it("leads with how people responded, compared with last month", () => {
    const story = tellMonth(report(), month([post(2, 100), post(5, 300), post(9, 120), post(20, 200, {}, 11)]));
    expect(story.headline).toBe("People liked, commented on, shared or saved your 3 posts 520 times this month. That's 173 a post, down 13% from November.");
    expect(story.takeaways[0]).toMatchObject({ title: "Your best post" });
    expect(story.takeaways[0].text).toMatch(/^“Post \d+” on Instagram: 300 likes, comments, shares and saves, about twice your usual post there\.$/);
    expect(story.takeaways).toHaveLength(3);
    // Too few posts to know what works: it says how many more it needs.
    expect(story.next.some((s) => /After about 6 posts/.test(s.text))).toBe(true);
  });

  it("talks about the writing when nothing was posted through the app, and says how to get results", () => {
    const story = tellMonth(report(), month([]));
    expect(story.headline).toBe("You approved 8 posts this month, and 6 went out just as I first wrote them.");
    expect(story.takeaways[0].text).toBe("6 of 8 posts (75%) needed no changes from you. That's about 4 hours of writing you didn't have to do.");
    expect(story.next[0]).toMatchObject({ href: "/shoots#planned" });
  });

  it("suggests teaching habits when most drafts needed changes, and never more than three steps", () => {
    const story = tellMonth(report({ firstTry: 2 }), null);
    expect(story.next.some((s) => s.link === "Teach me")).toBe(true);
    expect(story.next.length).toBeLessThanOrEqual(3);
  });

  it("turns findings into next steps", () => {
    const posts = [
      post(1, 200, { features: { opening: "question", hour: 12 } }),
      post(2, 220, { features: { opening: "question", hour: 12 } }),
      post(3, 210, { features: { opening: "question", hour: 12 } }),
      post(4, 100, { features: { opening: "statement", hour: 12 } }),
      post(5, 90, { features: { opening: "statement", hour: 12 } }),
      post(6, 110, { features: { opening: "statement", hour: 12 } }),
    ];
    const story = tellMonth(report(), month(posts));
    expect(story.next[0].text).toBe("Open more posts with a question.");
    expect(story.takeaways.some((t) => t.title === "What's working")).toBe(true);
  });

  it("says a quiet month kindly", () => {
    expect(tellMonth(report({ approved: { social: 0, blog: 0, tiktok: 0, total: 0 }, firstTry: 0, shoots: 1 }), null).headline).toBe(
      "A quiet month: 1 new shoot and no posts approved yet.",
    );
  });

  it("words changes and time simply, and explains every term", () => {
    expect(changeWords(130, 100, "November")).toBe("up 30% from November");
    expect(changeWords(80, 100, "November")).toBe("down 20% from November");
    expect(changeWords(102, 100, "November")).toBe("about the same as November");
    expect(changeWords(300, 100, "November")).toBe("about 3 times as many as November");
    expect(timeWords(45)).toBe("45 minutes");
    expect(timeWords(240)).toBe("4 hours");
    expect(timeWords(70)).toBe("1 hour");
    expect(cut("We drove up before sunrise and the whole valley was asleep", 30)).toBe("We drove up before sunrise…");
    expect(cut("Short", 30)).toBe("Short");
    expect(GLOSSARY.map((g) => g.word)).toContain("Your usual post");
  });
});
