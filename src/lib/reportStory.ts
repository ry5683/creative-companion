/**
 * The monthly report, told in plain words, for people who don't read
 * reports: one headline sentence, three things to know, and what to do
 * next. Every number comes with what it means.
 *
 * Built from the month's writing (lib/monthlyReport.ts) and, on the
 * person's own accounts, how their posts did (lib/social/results.ts).
 * Pure, and safe in the browser.
 */
import { PLATFORM_NAMES } from "./social/accounts";
import { DIRECT_POSTING } from "./social/directPosting";
import type { Platform } from "./social/accounts";
import { findings, interactions, scores, timeFinding, timesWords, type Finding, type MeasuredPost, type PostResults, MIN_POSTS } from "./social/results";
import { MINUTES_BY_HAND, monthName, shiftMonth, type MonthlyReport } from "./monthlyReport";

/** One published post of the month, with how it did. */
export interface ReportResultPost {
  id: string;
  platform: Platform;
  projectId: string;
  projectName: string;
  /** Its first line. */
  title: string;
  url: string | null;
  coverPhotoId: string | null;
  publishedAt: string;
  results: PostResults;
  /** Likes, comments, shares and saves together. */
  interactions: number;
  /** Against the usual post on the same platform: 2 is twice as many. */
  vsUsual: number;
}

/** How the month's posts did. */
export interface ResultsMonth {
  /** Posts that went out through the app this month. */
  published: number;
  /** Of those, how many have results so far. */
  measured: number;
  interactions: number;
  /** People reached, added up where the platform says (Instagram). Null when none did. */
  reach: number | null;
  /** The month before, the same way, or null when there were no results then. */
  before: number | null;
  /** How many posts with results the month before. */
  beforePosts: number;
  /** This month's posts with results, by date. */
  posts: ReportResultPost[];
  /** The one that did best against the usual post. */
  best: ReportResultPost | null;
  /** The middle of this month's posts (half did better, half worse), for the chart's line. */
  usual: number;
  /** What works, from the last 90 days. */
  findings: Finding[];
  /** How many posts with results the findings come from. */
  basedOn: number;
}

/** How far back findings look: one month is rarely enough posts. */
const FINDINGS_DAYS = 90;

/** A text cut to `max` characters at a word, with "…" when it was longer. */
export function cut(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  return `${(head.lastIndexOf(" ") > max * 0.6 ? head.slice(0, head.lastIndexOf(" ")) : head).replace(/[\s,;:.!?-]+$/, "")}…`;
}

const firstLine = (text: string) => cut(text.split(/\n+/).find((l) => l.trim()) ?? "", 90);

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Gathers the month's results. `measured` is every published post with
 * results (any month), `publishedAts` when each post went out (with or
 * without results).
 */
export function buildResultsMonth(input: {
  measured: MeasuredPost[];
  publishedAts: string[];
  bounds: { from: number; to: number };
  before: { from: number; to: number };
}): ResultsMonth {
  const inside = (at: string, b: { from: number; to: number }) => {
    const t = Date.parse(at);
    return t >= b.from && t < b.to;
  };
  const recent = input.measured.filter((p) => Date.parse(p.publishedAt) >= input.bounds.to - FINDINGS_DAYS * 86_400_000 && Date.parse(p.publishedAt) < input.bounds.to);
  const score = scores(recent.length ? recent : input.measured);
  const month = input.measured.filter((p) => inside(p.publishedAt, input.bounds)).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  const posts: ReportResultPost[] = month.map((p) => ({
    id: p.id,
    platform: p.platform,
    projectId: p.projectId,
    projectName: p.projectName,
    title: firstLine(p.text),
    url: p.url,
    coverPhotoId: p.coverPhotoId,
    publishedAt: p.publishedAt,
    results: p.results,
    interactions: interactions(p.results),
    vsUsual: Math.round((score.get(p.id) ?? 1) * 10) / 10,
  }));
  const reaches = month.map((p) => p.results.reach).filter((r): r is number => r !== undefined);
  const before = input.measured.filter((p) => inside(p.publishedAt, input.before));
  const time = timeFinding(recent);
  return {
    published: input.publishedAts.filter((at) => inside(at, input.bounds)).length,
    measured: posts.length,
    interactions: posts.reduce((sum, p) => sum + p.interactions, 0),
    reach: reaches.length ? reaches.reduce((a, b) => a + b, 0) : null,
    before: before.length ? before.reduce((sum, p) => sum + interactions(p.results), 0) : null,
    beforePosts: before.length,
    posts,
    best: posts.length >= 2 ? posts.reduce((a, b) => (b.vsUsual > a.vsUsual || (b.vsUsual === a.vsUsual && b.interactions > a.interactions) ? b : a)) : (posts[0] ?? null),
    usual: median(posts.map((p) => p.interactions)),
    findings: [...(time ? [time] : []), ...findings(recent)].sort((a, b) => Math.abs(Math.log(b.lift)) - Math.abs(Math.log(a.lift))).slice(0, 4),
    basedOn: recent.length,
  };
}

/* ---------- The story ---------- */

export interface Story {
  /** One sentence: the month. */
  headline: string;
  /** Up to three things to know, each a short title and a sentence. */
  takeaways: { title: string; text: string }[];
  /** Up to three things to do, with a link where there's a place to do it. */
  next: { text: string; href?: string; link?: string }[];
}

const n = (value: number) => value.toLocaleString("en-US");
const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`;

/** "up 35% from November", "down 20% from November", "about the same as November". */
export function changeWords(now: number, before: number, monthBefore: string): string {
  if (before <= 0) return "";
  const change = Math.round(((now - before) / before) * 100);
  if (Math.abs(change) < 5) return `about the same as ${monthBefore}`;
  if (change >= 100) return `${timesWords(now / before)} as many as ${monthBefore}`;
  return change > 0 ? `up ${change}% from ${monthBefore}` : `down ${-change}% from ${monthBefore}`;
}

/** Hours or minutes, rounded the way people say them. */
export function timeWords(minutes: number): string {
  if (minutes < 60) return plural(minutes, "minute", "minutes");
  const hours = Math.round(minutes / 30) / 2;
  return `${hours === 1 ? "1 hour" : `${hours} hours`}`;
}

export function tellMonth(report: MonthlyReport, results: ResultsMonth | null): Story {
  const monthBefore = monthName(shiftMonth(report.month, -1)).split(" ")[0];
  const { approved } = report;
  const takeaways: Story["takeaways"] = [];
  const next: Story["next"] = [];

  // The headline: how people responded when there are results, otherwise the writing.
  let headline: string;
  if (results && results.measured > 0) {
    // Compared per post: posting more (or less) than last month shouldn't read as doing better (or worse).
    const perPost = Math.round(results.interactions / results.measured);
    const change = results.before !== null && results.beforePosts > 0 ? changeWords(perPost, Math.round(results.before / results.beforePosts), monthBefore) : "";
    headline =
      results.measured === 1
        ? `Your post this month was liked, commented on, shared or saved ${plural(results.interactions, "time", "times")}` + (change ? `, ${change} for a post.` : ".")
        : `People liked, commented on, shared or saved your ${results.measured} posts ${plural(results.interactions, "time", "times")} this month. That's ${n(perPost)} a post` +
          (change ? `, ${change}.` : ".");
  } else if (approved.total > 0) {
    headline = `You approved ${plural(approved.total, "post", "posts")} this month, and ${n(report.firstTry)} went out just as I first wrote ${report.firstTry === 1 ? "it" : "them"}.`;
  } else {
    headline = `A quiet month: ${plural(report.shoots, "new shoot", "new shoots")} and no posts approved yet.`;
  }

  // Three things to know, most useful first.
  if (results?.best && results.measured >= 2) {
    const b = results.best;
    takeaways.push({
      title: "Your best post",
      text: `“${cut(b.title || b.projectName, 60)}” on ${PLATFORM_NAMES[b.platform]}: ${plural(b.interactions, "like, comment, share or save", "likes, comments, shares and saves")}${b.vsUsual >= 1.3 ? `, ${timesWords(b.vsUsual)} your usual post there` : ""}.`,
    });
  }
  const top = results?.findings[0];
  if (top) takeaways.push({ title: "What's working", text: top.text });
  if (results?.reach) {
    takeaways.push({ title: "How many people saw them", text: `About ${n(results.reach)} people saw your Instagram posts (each person counted once per post).` });
  }
  if (approved.total > 0) {
    const share = Math.round((report.firstTry / approved.total) * 100);
    takeaways.push({
      title: "Your writing",
      text: `${n(report.firstTry)} of ${plural(approved.total, "post", "posts")} (${share}%) needed no changes from you. That's about ${timeWords(report.minutesSaved)} of writing you didn't have to do.`,
    });
  }
  if (report.changedMost[0]) {
    const c = report.changedMost[0];
    takeaways.push({ title: "What you changed most", text: `“${c.text}”${c.times > 1 ? ` (${c.times} times)` : ""}. I'm taking it into account in new drafts.` });
  }

  // What to do next.
  for (const f of results?.findings ?? []) {
    if (next.length >= 2) break;
    next.push({ text: f.advice });
  }
  // Results need posting through the app, which waits for direct posting (social/directPosting.ts).
  if (report.creatorId === "studio" && DIRECT_POSTING) {
    if (!results || results.published === 0) {
      next.push({ text: "Post through the app (“Post it for me” under an approved post), so I can see how each post does and tell you what works.", href: "/shoots#planned", link: "Open your planned posts" });
    } else if (results.basedOn < MIN_POSTS) {
      next.push({ text: `Keep posting. After about ${MIN_POSTS} posts with results I can tell you what works best for you (${plural(results.basedOn, "post", "posts")} so far).` });
    }
  }
  if (approved.total > 0 && report.firstTry / approved.total < 0.5) {
    next.push({ text: "Tell me the habits you keep fixing, so drafts need fewer changes.", href: report.creatorId === "studio" ? "/learning#habits" : `/learning?creator=${encodeURIComponent(report.creatorId)}#habits`, link: "Teach me" });
  }
  if (next.length === 0) next.push({ text: "Keep doing what you're doing. Two or three posts a week gives me enough to learn from." });

  return { headline, takeaways: takeaways.slice(0, 3), next: next.slice(0, 3) };
}

/** Plain meanings for every word the report uses. */
export const GLOSSARY: { word: string; means: string }[] = [
  { word: "Likes, comments, shares and saves", means: "Every time someone did something with a post. Together they're the best simple sign that a post worked." },
  { word: "Saves", means: "Someone kept your post to look at again (Instagram and X). A strong sign: they found it useful or loved it." },
  { word: "Shares", means: "Someone sent your post to a friend or reposted it. This is how new people find you." },
  { word: "People reached", means: "How many different people saw a post at least once. Instagram is the only platform that tells apps this." },
  { word: "Views", means: "How many times a post was seen. One person can view it more than once." },
  { word: "Your usual post", means: "The middle of your posts on that platform over the last 3 months: half did better, half did worse. Each post is compared with your usual post on the same platform, because a good X post and a good Instagram post get very different numbers." },
  { word: "Right the first time", means: "Approved just as I wrote it: no edits from you and nothing asked to change." },
  { word: "Writing time saved", means: `An estimate: about ${MINUTES_BY_HAND.social} minutes for a caption, ${MINUTES_BY_HAND.tiktok} for a TikTok script and ${MINUTES_BY_HAND.blog} for a blog post if you wrote them yourself.` },
];
