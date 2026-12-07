import type { Platform } from "./accounts";
import { interactions, scores, type MeasuredPost } from "./results";

export interface PerformancePoint {
  day: string;
  label: string;
  posts: number;
  views: number;
  reach: number;
  engagements: number;
}

export interface TopPostItem {
  id: string;
  platform: Platform;
  projectId: string;
  projectName: string;
  text: string;
  url: string | null;
  coverPhotoId: string | null;
  publishedAt: string;
  views: number;
  reach: number;
  engagements: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  score: number;
}

export interface PerformanceSummary {
  days: number;
  hasAccounts: boolean;
  totals: {
    posts: number;
    views: number;
    reach: number;
    engagements: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    engagementRate: number | null;
  };
  series: PerformancePoint[];
  topPosts: TopPostItem[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function shortLabel(key: string): string {
  const [, m, d] = key.split("-");
  return `${Number(m)}/${Number(d)}`;
}

/**
 * Builds a YouTube-Analytics-style performance summary from measured social posts:
 * headline views/reach/engagements, daily trend buckets, and top posts ranked by
 * interactions + platform-relative score.
 */
export function buildPerformanceSummary(
  posts: MeasuredPost[],
  options: { days?: number; hasAccounts?: boolean; nowMs?: number } = {},
): PerformanceSummary {
  const days = Math.max(7, Math.min(90, options.days ?? 28));
  const hasAccounts = options.hasAccounts ?? false;
  const nowMs = options.nowMs ?? Date.now();
  const cutoff = nowMs - (days - 1) * DAY_MS;

  const recent = posts.filter((p) => {
    const t = Date.parse(p.publishedAt);
    return Number.isFinite(t) && t >= cutoff - DAY_MS;
  });

  const bucketMap = new Map<string, PerformancePoint>();
  for (let i = days - 1; i >= 0; i--) {
    const key = dayKey(nowMs - i * DAY_MS);
    bucketMap.set(key, { day: key, label: shortLabel(key), posts: 0, views: 0, reach: 0, engagements: 0 });
  }

  let views = 0;
  let reach = 0;
  let engagements = 0;
  let likes = 0;
  let comments = 0;
  let shares = 0;
  let saves = 0;

  for (const post of recent) {
    const r = post.results;
    const postViews = r.views ?? r.reach ?? 0;
    const postReach = r.reach ?? r.views ?? 0;
    const postEng = interactions(r);
    views += postViews;
    reach += postReach;
    engagements += postEng;
    likes += r.likes ?? 0;
    comments += r.comments ?? 0;
    shares += r.shares ?? 0;
    saves += r.saves ?? 0;

    const k = dayKey(Date.parse(post.publishedAt));
    const bucket = bucketMap.get(k);
    if (bucket) {
      bucket.posts += 1;
      bucket.views += postViews;
      bucket.reach += postReach;
      bucket.engagements += postEng;
    }
  }

  const denominator = views > 0 ? views : reach;
  const engagementRate = denominator > 0 ? engagements / denominator : null;
  const scoreMap = scores(recent);

  const topPosts: TopPostItem[] = [...recent]
    .sort((a, b) => {
      const diff = interactions(b.results) - interactions(a.results);
      if (diff !== 0) return diff;
      return (b.results.views ?? b.results.reach ?? 0) - (a.results.views ?? a.results.reach ?? 0);
    })
    .slice(0, 3)
    .map((p) => ({
      id: p.id,
      platform: p.platform,
      projectId: p.projectId,
      projectName: p.projectName,
      text: p.text,
      url: p.url,
      coverPhotoId: p.coverPhotoId,
      publishedAt: p.publishedAt,
      views: p.results.views ?? p.results.reach ?? 0,
      reach: p.results.reach ?? p.results.views ?? 0,
      engagements: interactions(p.results),
      likes: p.results.likes ?? 0,
      comments: p.results.comments ?? 0,
      shares: p.results.shares ?? 0,
      saves: p.results.saves ?? 0,
      score: scoreMap.get(p.id) ?? 1,
    }));

  return {
    days,
    hasAccounts,
    totals: {
      posts: recent.length,
      views,
      reach,
      engagements,
      likes,
      comments,
      shares,
      saves,
      engagementRate,
    },
    series: [...bucketMap.values()],
    topPosts,
  };
}
