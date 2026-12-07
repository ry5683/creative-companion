/**
 * Results (Studio): how your posts are doing, as a set of measures you can
 * open one by one. Each measure ("People reached", "Saves", "Best time to
 * post"...) has a page that says, in plain words, what it is, how you're
 * doing on it, where it's strongest, which posts did best, and what helps.
 * The writing measures from the monthly report ("Right the first time",
 * "Writing time saved"...) are described here too, so every number in the
 * app can be opened the same way.
 *
 * Built on the published posts the server already reads results for
 * (lib/social/results.ts). Pure, and safe in the browser: the pages get the
 * posts once (GET /api/results) and work everything out here.
 *
 * Words used in code vs on screen: "interactions" in code are "likes,
 * comments, shares and saves" on screen, shown as the "Responses" measure.
 */
import { MINUTES_BY_HAND } from "./monthlyReport";
import { PLATFORM_NAMES, PLATFORMS, type Platform } from "./social/accounts";
import { OPENING_WORDS, type Opening } from "./social/features";
import { bestHours, findings, hourWords, interactions, timeFinding, timesWords, type Finding, type MeasuredPost, type PostResults } from "./social/results";

/* ---------- The measures ---------- */

/** Measures read from the platforms. */
export const POST_METRICS = ["responses", "reach", "views", "likes", "comments", "shares", "saves", "response-rate", "posts", "best-time"] as const;
/** Measures of the writing, from the monthly report. */
export const WRITING_METRICS = ["approved", "first-try", "time-saved", "rewrites"] as const;

export type PostMetricId = (typeof POST_METRICS)[number];
export type WritingMetricId = (typeof WRITING_METRICS)[number];
export type MetricId = PostMetricId | WritingMetricId;

export interface MetricInfo {
  id: MetricId;
  /** As a title: "People reached". */
  name: string;
  /** After a number: [one, many], as in "1 person reached", "40 people reached". */
  unit: [string, string];
  /** What it is, in one or two sentences. */
  means: string;
  /** Why it's worth watching. */
  why: string;
  /** What tends to move it, a few short things to try. */
  helps: string[];
}

const SAVED_BY_HAND = `About ${MINUTES_BY_HAND.social} minutes for a caption, ${MINUTES_BY_HAND.tiktok} for a TikTok script and ${MINUTES_BY_HAND.blog} for a blog post.`;

export const METRICS: Record<MetricId, MetricInfo> = {
  responses: {
    id: "responses",
    name: "Responses",
    unit: ["like, comment, share or save", "likes, comments, shares and saves"],
    means: "Every like, comment, share and save your posts got, added together. Each one is a person doing something with your post, not just scrolling past.",
    why: "It's the simplest sign that a post worked. Platforms also show posts that get responses to more people.",
    helps: ["Open with something that makes people stop: a question, a surprising detail, a strong first photo.", "Ask for something small at the end, like a comment about their favorite photo.", "Post when your followers are around (see Best time to post)."],
  },
  reach: {
    id: "reach",
    name: "People reached",
    unit: ["person reached", "people reached"],
    means: "How many different people saw a post at least once. Someone who saw it three times counts once.",
    why: "It's how far your work traveled. More people reached means more chances to be found by a future client.",
    helps: ["Shares and saves push a post to new people, so posts worth keeping travel further.", "Carousels (several photos) get shown again to people who scrolled past the first time.", "Post regularly: accounts that post every week are shown more."],
  },
  views: {
    id: "views",
    name: "Views",
    unit: ["view", "views"],
    means: "How many times your posts were seen. One person seeing a post twice counts as two views.",
    why: "More views than people reached means people came back to look again, a good sign.",
    helps: ["A strong cover photo gets more people to stop on the post.", "Videos and carousels tend to be viewed more than once.", "Reply to comments: the conversation brings the post back into people's feeds."],
  },
  likes: {
    id: "likes",
    name: "Likes",
    unit: ["like", "likes"],
    means: "How many times people tapped like (or the heart, or a reaction on Facebook).",
    why: "The quickest, easiest response. It shows people enjoyed it, but it's the lightest signal.",
    helps: ["Lead with your strongest photo.", "Keep the first line short so people get it at a glance."],
  },
  comments: {
    id: "comments",
    name: "Comments",
    unit: ["comment", "comments"],
    means: "How many comments and replies people left on your posts.",
    why: "A comment takes effort, so it's a strong sign. It's also a chance to talk to a future client.",
    helps: ["End with a question that's easy to answer.", "Reply to comments in the first hour; it starts a conversation others join.", "Share a story behind the photo, not only the photo."],
  },
  shares: {
    id: "shares",
    name: "Shares",
    unit: ["share", "shares"],
    means: "How many times someone sent your post to a friend, reposted it or quoted it.",
    why: "Shares are how new people find you: each one puts your work in front of someone who doesn't follow you yet.",
    helps: ["Posts people want to send to someone (a couple, a friend planning a wedding) get shared more.", "Useful posts (tips, behind the scenes, how a shot was made) get shared too."],
  },
  saves: {
    id: "saves",
    name: "Saves",
    unit: ["save", "saves"],
    means: "How many times someone kept your post to look at again (Instagram saves and X bookmarks).",
    why: "One of the strongest signs. People save what they find useful or love, and platforms notice.",
    helps: ["Carousels and posts with tips or ideas get saved most.", "Say why it's worth keeping: “Save this for your own shoot.”"],
  },
  "response-rate": {
    id: "response-rate",
    name: "Response rate",
    unit: ["in 100", "in 100"],
    means: "Out of every 100 people who saw a post, how many liked, commented, shared or saved it. Only platforms that say how many people saw a post (Instagram) count here.",
    why: "It tells you how much people cared, whatever the size of your audience. A small account with a high rate is doing great.",
    helps: ["Fewer, stronger photos usually beat more, average ones.", "Write for the people who already follow you, not for everyone."],
  },
  posts: {
    id: "posts",
    name: "Posts published",
    unit: ["post published", "posts published"],
    means: "How many posts went out through the app (with “Post it for me”), on every platform together.",
    why: "Posting regularly matters more than posting a lot: two or three posts a week keeps you in people's feeds.",
    helps: ["Schedule a week at a time in the Calendar.", "Use Best time, so each post goes out when your followers are around."],
  },
  "best-time": {
    id: "best-time",
    name: "Best time to post",
    unit: ["", ""],
    means: "The time of day when your own posts get the most likes, comments, shares and saves, compared with your other posts.",
    why: "Posting when your followers are around gives a post a strong start, and a strong start gets it shown to more people.",
    helps: ["Choose “Best time” when you schedule a post: it picks this time for you.", "Try other times now and then, so I keep learning."],
  },
  approved: {
    id: "approved",
    name: "Posts approved",
    unit: ["post approved", "posts approved"],
    means: "How many posts you approved in the app: social posts, blog posts and TikTok scripts.",
    why: "It's your output. A steady number each month means you're keeping up with your shoots.",
    helps: ["Start a shoot as soon as you've edited it, while the story is fresh.", "Use the Calendar to plan a week of posts from one shoot."],
  },
  "first-try": {
    id: "first-try",
    name: "Right the first time",
    unit: ["% right the first time", "% right the first time"],
    means: "Out of the posts you approved, how many you approved just as I wrote them: no edits from you and nothing asked to change.",
    why: "It shows how well I write like you. Higher means less work for you.",
    helps: ["Tell me the habits you keep fixing in Teach me.", "When you change a draft, say why in a few words: I remember."],
  },
  "time-saved": {
    id: "time-saved",
    name: "Writing time saved",
    unit: ["minute saved", "minutes saved"],
    means: `An estimate of the writing you didn't have to do yourself. ${SAVED_BY_HAND}`,
    why: "It's the time you got back for shooting, editing or a day off.",
    helps: ["The more posts are right the first time, the more time you save."],
  },
  rewrites: {
    id: "rewrites",
    name: "Rewrites asked for",
    unit: ["rewrite asked for", "rewrites asked for"],
    means: "How many times you asked me to write a draft again.",
    why: "Fewer rewrites means I'm getting closer to your voice. Some rewrites are normal, especially for a new kind of shoot.",
    helps: ["Say what to change (“shorter”, “less formal”) rather than just “again”.", "Teach me the words you never use."],
  },
};

export const isPostMetric = (id: string): id is PostMetricId => (POST_METRICS as readonly string[]).includes(id);
export const isWritingMetric = (id: string): id is WritingMetricId => (WRITING_METRICS as readonly string[]).includes(id);
export const metricHref = (id: MetricId) => `/results/${id}`;
export const postHref = (id: string) => `/results/post/${encodeURIComponent(id)}`;

/** The result keys a platform can hand back, by measure. */
const RESULT_KEY: Partial<Record<PostMetricId, keyof PostResults>> = {
  reach: "reach",
  views: "views",
  likes: "likes",
  comments: "comments",
  shares: "shares",
  saves: "saves",
};

/** A post's number for a measure, or undefined when its platform doesn't share it. */
export function valueOf(metric: PostMetricId, r: PostResults): number | undefined {
  if (metric === "responses") return interactions(r);
  if (metric === "response-rate") return r.reach ? interactions(r) / r.reach : undefined;
  const key = RESULT_KEY[metric];
  return key ? r[key] : undefined;
}

/** Where a measure comes from, when not every platform shares it with apps. */
const SHARED_BY: Partial<Record<PostMetricId, string>> = {
  reach: "Instagram",
  views: "Instagram, X and Threads",
  saves: "Instagram and X",
  "response-rate": "Instagram",
};

/** Measures that add up across posts. */
const SUMS: PostMetricId[] = ["responses", "reach", "views", "likes", "comments", "shares", "saves"];
export const isSum = (metric: PostMetricId) => SUMS.includes(metric);

/* ---------- Periods ---------- */

/** The periods to choose from, in days. */
export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];
/**
 * How far back posts are kept for this page (the hosted store returns the
 * last 120 days). A period is compared with the one before it only when
 * both fit, so a missing month never reads as a drop.
 */
export const HISTORY_DAYS = 120;
const DAY = 86_400_000;

export interface Span {
  from: number;
  to: number;
}

export function readPeriod(value: unknown): Period {
  const n = Number(value);
  return (PERIODS as readonly number[]).includes(n) ? (n as Period) : 30;
}

export function spans(days: Period, now: number): { now: Span; before: Span | null } {
  return {
    now: { from: now - days * DAY, to: now },
    before: days * 2 <= HISTORY_DAYS ? { from: now - 2 * days * DAY, to: now - days * DAY } : null,
  };
}

const within = (at: string, s: Span) => {
  const t = Date.parse(at);
  return t >= s.from && t < s.to;
};

/** "the last 30 days", "the last 7 days". */
export const periodWords = (days: Period) => `the last ${days} days`;

/* ---------- Words ---------- */

export const n = (value: number) => Math.round(value).toLocaleString("en-US");

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** "1 save", "12 saves". */
export function count(metric: MetricId, value: number): string {
  const [one, many] = METRICS[metric].unit;
  if (metric === "first-try") return `${Math.round(value)}${one}`;
  return `${n(value)} ${Math.round(value) === 1 ? one : many}`;
}

/** A rate (0.042) as people read it: "4 in 100". Under 1 in 100 keeps one decimal. */
export function rateWords(rate: number): string {
  const per100 = rate * 100;
  return `${per100 > 0 && per100 < 1 ? per100.toFixed(1) : Math.round(per100)} in 100`;
}

/** A post's measure as shown on its own: "4 in 100" for the rate, the number otherwise. */
export function shown(metric: PostMetricId, value: number): string {
  return metric === "response-rate" ? rateWords(value) : n(value);
}

/**
 * How one number compares with another, in words: "about twice", "about the
 * same as", "about 40% fewer". `than` names the other one.
 */
export function againstWords(ratio: number, than: string): string {
  if (ratio > 0.87 && ratio < 1.15) return `about the same as ${than}`;
  const words = timesWords(ratio);
  if (ratio >= 1) return `${words} ${than}`;
  if (words === "about half") return `about half ${than}`;
  return `${words} than ${than}`;
}

export type Direction = "up" | "down" | "same";

export interface Change {
  direction: Direction;
  /** "Up 20% a post from the 30 days before." */
  words: string;
}

/** How now compares with before, for a period. `perPost` says "a post" after the change. */
export function changeOf(now: number, before: number, days: Period, perPost: boolean, metric: PostMetricId): Change | null {
  if (!(before > 0)) return null;
  const then = `the ${days} days before`;
  if (metric === "response-rate") {
    const a = Math.round(now * 100);
    const b = Math.round(before * 100);
    if (a === b) return { direction: "same", words: `About the same as ${then}.` };
    return { direction: a > b ? "up" : "down", words: `${a > b ? "Up" : "Down"} from ${rateWords(before)} ${then}.` };
  }
  const change = Math.round(((now - before) / before) * 100);
  const each = perPost ? " a post" : "";
  if (Math.abs(change) < 5) return { direction: "same", words: `About the same${each} as ${then}.` };
  if (metric === "posts") return { direction: change > 0 ? "up" : "down", words: `${change > 0 ? "Up" : "Down"} from ${n(before)} ${then}.` };
  if (change >= 100) return { direction: "up", words: `${capital(timesWords(now / before))} as many${each} as ${then}.` };
  return { direction: change > 0 ? "up" : "down", words: `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}%${each} from ${then}.` };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- One measure over a period ---------- */

export interface Data {
  /** Every published post with results (as far back as kept). */
  measured: MeasuredPost[];
  /** When each post went out, with or without results yet. */
  publishedAts: string[];
}

export interface Summary {
  metric: PostMetricId;
  /** The big number, as shown: "3,420", "4 in 100", "6 PM". */
  value: string;
  /** What the number counts, under it: "people reached, about 380 a post". */
  caption: string;
  /** Against the period before, or null when there's nothing to compare. */
  change: Change | null;
  /** Posts this measure is based on. */
  posts: number;
}

const inPeriod = (posts: MeasuredPost[], s: Span) => posts.filter((p) => within(p.publishedAt, s));

function withMetric(posts: MeasuredPost[], metric: PostMetricId) {
  return posts.flatMap((p) => {
    const v = valueOf(metric, p.results);
    return v === undefined ? [] : [{ post: p, value: v }];
  });
}

/** The response rate of a set of posts: all their responses over all the people they reached. */
function rateOf(posts: MeasuredPost[]): number | null {
  const counted = posts.filter((p) => (p.results.reach ?? 0) > 0);
  const reach = counted.reduce((s, p) => s + p.results.reach!, 0);
  return reach ? counted.reduce((s, p) => s + interactions(p.results), 0) / reach : null;
}

/** The person's best hour from recent posts, or null when there isn't enough to say. */
export function bestHour(data: Data, now: number): number | null {
  const recent = data.measured.filter((p) => Date.parse(p.publishedAt) >= now - HISTORY_DAYS * DAY);
  return bestHours(recent)[0] ?? null;
}

/** Posts needed on each side before a change is shown. */
const MIN_TO_CHANGE = 2;

/**
 * How a post now compares with a post before, as a ratio (1.2 is 20% more).
 * Compared per post, so posting more (or less) doesn't read as doing better
 * (or worse), and platform by platform, so a month of X posts isn't "down"
 * against a month of Instagram posts. Platforms posted to in only one of the
 * two periods are left out; null when there's too little to compare.
 */
export function perPostRatio(now: { post: MeasuredPost; value: number }[], before: { post: MeasuredPost; value: number }[]): number | null {
  let weighted = 0;
  let weights = 0;
  let then = 0;
  for (const platform of PLATFORMS) {
    const a = now.filter((h) => h.post.platform === platform);
    const b = before.filter((h) => h.post.platform === platform);
    if (!a.length || !b.length) continue;
    const usual = b.reduce((sum, h) => sum + h.value, 0) / b.length;
    if (usual <= 0) continue;
    weighted += a.length * (a.reduce((sum, h) => sum + h.value, 0) / a.length / usual);
    weights += a.length;
    then += b.length;
  }
  // One post on either side is a coin toss, not a change.
  return weights >= MIN_TO_CHANGE && then >= MIN_TO_CHANGE ? weighted / weights : null;
}

/** One measure over a period, or null when there's nothing to show for it. */
export function summarize(metric: PostMetricId, data: Data, days: Period, now: number): Summary | null {
  const s = spans(days, now);
  if (metric === "posts") {
    const count = data.publishedAts.filter((at) => within(at, s.now)).length;
    if (!count) return null;
    const before = s.before ? data.publishedAts.filter((at) => within(at, s.before!)).length : 0;
    return { metric, value: n(count), caption: count === 1 ? "post went out through the app" : "posts went out through the app", change: changeOf(count, before, days, false, metric), posts: count };
  }
  if (metric === "best-time") {
    const hour = bestHour(data, now);
    if (hour === null) return null;
    const recent = data.measured.filter((p) => Date.parse(p.publishedAt) >= now - HISTORY_DAYS * DAY);
    const f = timeFinding(recent);
    return { metric, value: hourWords(hour), caption: f ? `posts around then got ${timesWords(f.lift)} the responses` : "when your posts do best", change: null, posts: recent.length };
  }
  const posts = inPeriod(data.measured, s.now);
  const before = s.before ? inPeriod(data.measured, s.before) : [];
  if (metric === "response-rate") {
    const rate = rateOf(posts);
    if (rate === null) return null;
    const then = rateOf(before);
    const counted = posts.filter((p) => (p.results.reach ?? 0) > 0).length;
    return { metric, value: rateWords(rate), caption: "people who saw a post responded to it", change: then === null ? null : changeOf(rate, then, days, false, metric), posts: counted };
  }
  const have = withMetric(posts, metric);
  if (!have.length) return null;
  const total = have.reduce((sum, h) => sum + h.value, 0);
  const perPost = total / have.length;
  const ratio = perPostRatio(have, withMetric(before, metric));
  const unit = METRICS[metric].unit[Math.round(total) === 1 ? 0 : 1];
  return {
    metric,
    value: n(total),
    caption: have.length > 1 ? `${unit}, about ${n(perPost)} a post` : unit,
    change: ratio === null ? null : changeOf(ratio, 1, days, true, metric),
    posts: have.length,
  };
}

/** Every measure there's something to show for, in a steady order. */
export function overview(data: Data, days: Period, now: number): Summary[] {
  return POST_METRICS.map((m) => summarize(m, data, days, now)).filter((s): s is Summary => s !== null);
}

/** The period in one or two sentences, for the top of Results. */
export function headline(data: Data, days: Period, now: number): string {
  const s = spans(days, now);
  const published = data.publishedAts.filter((at) => within(at, s.now)).length;
  const posts = inPeriod(data.measured, s.now);
  if (!published) return `No posts went out through the app in ${periodWords(days)}.`;
  const went = `In ${periodWords(days)}, ${published === 1 ? "1 post" : `${n(published)} posts`} went out through the app.`;
  if (!posts.length) return `${went} Results come in a day after a post goes out.`;
  const total = posts.reduce((sum, p) => sum + interactions(p.results), 0);
  const responses = summarize("responses", data, days, now);
  const got = posts.length === 1 ? `It got ${count("responses", total)}` : `People liked, commented, shared or saved them ${n(total)} ${total === 1 ? "time" : "times"}, about ${n(total / posts.length)} a post`;
  const change = responses?.change ? ` ${responses.change.words.replace(/\.$/, "")}.` : "";
  return `${went} ${got}.${change}`;
}

/** What works, from recent posts: the same findings the monthly report and the drafts use. */
export function whatWorks(data: Data, now: number): Finding[] {
  const recent = data.measured.filter((p) => Date.parse(p.publishedAt) >= now - HISTORY_DAYS * DAY && Date.parse(p.publishedAt) < now);
  const time = timeFinding(recent);
  return [...(time ? [time] : []), ...findings(recent)].sort((a, b) => Math.abs(Math.log(b.lift)) - Math.abs(Math.log(a.lift))).slice(0, 4);
}

/* ---------- A measure's own page ---------- */

export interface Bar {
  /** "Nov 3" or "Nov 3 – 9". */
  label: string;
  /** Null when no post went out then (or none shared this measure). */
  value: number | null;
  posts: number;
}

export interface PlatformLine {
  platform: Platform;
  /** The usual post there (the middle one), or the rate for the response rate. */
  usual: number;
  posts: number;
}

export interface Ranked {
  post: MeasuredPost;
  value: number;
}

export interface MetricPage {
  summary: Summary | null;
  /** Plain sentences: how it's going, where it's strongest, the best post, what's counted. */
  story: string[];
  bars: Bar[];
  /** Usual post by platform, best first. Only when there are two or more platforms. */
  platforms: PlatformLine[];
  /** The period's best posts on this measure. */
  top: Ranked[];
  /** For "Best time to post": how posts did by time of day. */
  times: TimeOfDay[];
}

const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The period cut into bars: days for a week, weeks otherwise (the oldest week can be shorter). */
export function bars(metric: PostMetricId, data: Data, days: Period, now: number): Bar[] {
  const s = spans(days, now).now;
  const step = days === 7 ? DAY : 7 * DAY;
  const out: Bar[] = [];
  for (let to = s.to; to > s.from; to -= step) {
    const from = Math.max(s.from, to - step);
    const span = { from, to };
    const last = to - 1;
    const label = step === DAY ? dayLabel(from) : dayLabel(from) === dayLabel(last) ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(last)}`;
    if (metric === "posts") {
      const c = data.publishedAts.filter((at) => within(at, span)).length;
      out.unshift({ label, value: c, posts: c });
      continue;
    }
    const posts = inPeriod(data.measured, span);
    if (metric === "response-rate") {
      out.unshift({ label, value: rateOf(posts), posts: posts.filter((p) => (p.results.reach ?? 0) > 0).length });
      continue;
    }
    const have = withMetric(posts, metric);
    out.unshift({ label, value: have.length ? have.reduce((sum, h) => sum + h.value, 0) : null, posts: have.length });
  }
  return out;
}

/** The usual post on each platform for a measure, over the period, best first. */
export function byPlatform(metric: PostMetricId, posts: MeasuredPost[]): PlatformLine[] {
  const out: PlatformLine[] = [];
  for (const platform of PLATFORMS) {
    const own = posts.filter((p) => p.platform === platform);
    if (metric === "response-rate") {
      const rate = rateOf(own);
      if (rate !== null) out.push({ platform, usual: rate, posts: own.filter((p) => (p.results.reach ?? 0) > 0).length });
      continue;
    }
    const have = withMetric(own, metric);
    if (have.length) out.push({ platform, usual: median(have.map((h) => h.value)), posts: have.length });
  }
  return out.sort((a, b) => b.usual - a.usual);
}

/** Platforms that shared this measure for at least one post, and the posts that went out where it isn't shared. */
function coverage(metric: PostMetricId, posts: MeasuredPost[]): { have: Platform[]; missing: number } {
  const have = PLATFORMS.filter((pl) => posts.some((p) => p.platform === pl && valueOf(metric, p.results) !== undefined));
  return { have, missing: posts.filter((p) => valueOf(metric, p.results) === undefined).length };
}

const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? ""));

export interface TimeOfDay {
  /** "Evening (5 to 9 PM)". */
  label: string;
  posts: number;
  /** The middle post's responses against the person's usual post on its platform (1 is usual). */
  score: number | null;
}

const TIMES: { label: string; hours: number[] }[] = [
  { label: "Morning (5 to 11 AM)", hours: [5, 6, 7, 8, 9, 10] },
  { label: "Midday (11 AM to 2 PM)", hours: [11, 12, 13] },
  { label: "Afternoon (2 to 5 PM)", hours: [14, 15, 16] },
  { label: "Evening (5 to 9 PM)", hours: [17, 18, 19, 20] },
  { label: "Night (9 PM to 5 AM)", hours: [21, 22, 23, 0, 1, 2, 3, 4] },
];

/** Posts grouped by the time of day they went out, each group against the person's usual post. */
export function timesOfDay(posts: MeasuredPost[]): TimeOfDay[] {
  const usual = new Map<Platform, number>();
  for (const pl of PLATFORMS) {
    const own = posts.filter((p) => p.platform === pl).map((p) => interactions(p.results));
    if (own.length) usual.set(pl, Math.max(1, median(own)));
  }
  return TIMES.map(({ label, hours }) => {
    const group = posts.filter((p) => p.features.hour !== undefined && hours.includes(p.features.hour));
    return { label, posts: group.length, score: group.length ? median(group.map((p) => interactions(p.results) / (usual.get(p.platform) ?? 1))) : null };
  });
}

/** Everything a measure's page shows. */
export function metricPage(metric: PostMetricId, data: Data, days: Period, now: number): MetricPage {
  const s = spans(days, now);
  const summary = summarize(metric, data, days, now);
  const posts = inPeriod(data.measured, s.now);
  const story: string[] = [];
  const info = METRICS[metric];

  if (metric === "best-time") {
    const recent = data.measured.filter((p) => Date.parse(p.publishedAt) >= now - HISTORY_DAYS * DAY);
    const hour = bestHour(data, now);
    const f = timeFinding(recent);
    if (hour !== null) {
      story.push(`Your posts do best when they go out around ${hourWords(hour)}.`);
      if (f) story.push(`Posts that went out then got ${timesWords(f.lift)} the likes, comments, shares and saves of your other posts (${f.posts} posts against ${f.others}).`);
    } else {
      story.push(`Not enough posts yet to say (${recent.length} with results). After about 6, spread over different times of day, I'll know your best time.`);
    }
    story.push(`This looks at your posts from the last ${HISTORY_DAYS} days, in your own time zone.`);
    return { summary, story, bars: [], platforms: [], top: [], times: timesOfDay(recent) };
  }

  if (!summary) {
    const from = SHARED_BY[metric];
    story.push(
      metric === "posts"
        ? `No posts went out through the app in ${periodWords(days)}.`
        : `None of your posts in ${periodWords(days)} have this number yet.${from ? ` Only ${from} ${from.includes(" and ") ? "share" : "shares"} it with apps.` : ""}${days < 90 ? " Try a longer period." : ""}`,
    );
  } else if (metric === "posts") {
    story.push(`${capital(count("posts", Number(summary.value.replace(/,/g, ""))))} in ${periodWords(days)}, about ${n((summary.posts / days) * 7)} a week.`);
  } else if (metric === "response-rate") {
    story.push(`In ${periodWords(days)}, about ${summary.value} people who saw one of your posts liked, commented, shared or saved it.`);
  } else {
    const total = withMetric(posts, metric).reduce((sum, h) => sum + h.value, 0);
    story.push(`In ${periodWords(days)}, your posts got ${count(metric, total)}${summary.posts > 1 ? `, about ${n(total / summary.posts)} a post` : ""}.`);
  }

  const platforms = metric === "posts" ? [] : byPlatform(metric, posts);
  if (platforms.length >= 2) {
    const [first, last] = [platforms[0], platforms.at(-1)!];
    story.push(
      `A usual ${PLATFORM_NAMES[first.platform]} post gets ${shown(metric, first.usual)}${metric === "response-rate" ? " responding" : ""}, against ${shown(metric, last.usual)} on ${PLATFORM_NAMES[last.platform]}. Platforms differ a lot, so each post is best compared with others on the same platform.`,
    );
  }

  const top =
    metric === "posts"
      ? []
      : (metric === "response-rate" ? posts.filter((p) => (p.results.reach ?? 0) > 0).map((p) => ({ post: p, value: valueOf(metric, p.results)! })) : withMetric(posts, metric))
          .sort((a, b) => b.value - a.value)
          .slice(0, 5);
  if (top.length >= 2) {
    const best = top[0];
    story.push(`Your best: “${firstLine(best.post.text) || best.post.projectName}” on ${PLATFORM_NAMES[best.post.platform]}, with ${metric === "response-rate" ? `${rateWords(best.value)} responding` : count(metric, best.value)}.`);
  }

  if (metric !== "posts" && metric !== "responses") {
    const c = coverage(metric, posts);
    if (c.missing > 0 && c.have.length) {
      story.push(`Only ${list(c.have.map((p) => PLATFORM_NAMES[p]))} ${c.have.length === 1 ? "shares" : "share"} this with apps, so ${c.missing === 1 ? "1 post isn't" : `${c.missing} posts aren't`} counted here.`);
    }
  }
  if (!story.length) story.push(info.means);
  return { summary, story, bars: bars(metric, data, days, now), platforms, top, times: [] };
}

/* ---------- One post ---------- */

/** Its first line, cut at a word. */
export function firstLine(text: string, max = 80): string {
  const line = (text.split(/\n+/).find((l) => l.trim()) ?? "").trim();
  if (line.length <= max) return line;
  const head = line.slice(0, max);
  const at = head.lastIndexOf(" ");
  return `${(at > max * 0.6 ? head.slice(0, at) : head).replace(/[\s,;:.!?-]+$/, "")}…`;
}

export interface PostLine {
  metric: PostMetricId;
  value: number;
  /** "about twice your usual Instagram post", or null with too few posts to say. */
  against: string | null;
  ratio: number | null;
}

/** Fewer posts than this on a platform and a post isn't compared with "your usual post" there. */
const MIN_TO_COMPARE = 3;

/** Each number a post has, against the person's usual post on the same platform. */
export function postLines(post: MeasuredPost, data: Data): PostLine[] {
  const peers = data.measured.filter((p) => p.platform === post.platform);
  const out: PostLine[] = [];
  for (const metric of ["responses", "reach", "views", "likes", "comments", "shares", "saves", "response-rate"] as PostMetricId[]) {
    const value = valueOf(metric, post.results);
    if (value === undefined) continue;
    const others = peers.map((p) => valueOf(metric, p.results)).filter((v): v is number => v !== undefined);
    const usual = median(others);
    const ratio = others.length >= MIN_TO_COMPARE && usual > 0 ? value / usual : null;
    out.push({ metric, value, ratio, against: ratio === null ? null : againstWords(ratio, `your usual ${PLATFORM_NAMES[post.platform]} post`) });
  }
  return out;
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** What the post was like, in short plain phrases. */
export function postTraits(post: MeasuredPost): string[] {
  const f = post.features;
  const out: string[] = [];
  if (f.weekday !== undefined && f.hour !== undefined) out.push(`Went out on a ${WEEKDAY_NAMES[f.weekday]} around ${hourWords(f.hour)}`);
  if (f.opening && f.opening in OPENING_WORDS) out.push(`Opened with ${OPENING_WORDS[f.opening as Opening]}`);
  if (f.chars !== undefined) out.push(f.chars < 150 ? "A short caption" : f.chars > 600 ? "A long caption" : "A medium-length caption");
  if (f.photos !== undefined) out.push(f.photos === 1 ? "One photo" : `${f.photos} photos`);
  if (f.hashtags !== undefined) out.push(f.hashtags === 0 ? "No hashtags" : f.hashtags === 1 ? "1 hashtag" : `${f.hashtags} hashtags`);
  return out;
}

/** The one-sentence verdict for a post. */
export function postVerdict(post: MeasuredPost, lines: PostLine[]): string {
  const main = lines.find((l) => l.metric === "responses");
  if (!main || main.ratio === null) {
    return `This post got ${count("responses", main?.value ?? 0)}. After a few more ${PLATFORM_NAMES[post.platform]} posts I can say how that compares.`;
  }
  if (main.ratio >= 1.3) return `This post did well: ${againstWords(main.ratio, `the likes, comments, shares and saves of your usual ${PLATFORM_NAMES[post.platform]} post`)}.`;
  if (main.ratio <= 0.77) return `This post got fewer responses than usual: ${againstWords(main.ratio, `your usual ${PLATFORM_NAMES[post.platform]} post`)}. One quieter post is normal.`;
  return `This post did about as well as your usual ${PLATFORM_NAMES[post.platform]} post.`;
}
