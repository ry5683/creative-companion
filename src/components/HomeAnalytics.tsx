"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { PerformanceSummary } from "@/lib/social/performance";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { FORWARD } from "./PageMotion";
import { BrandMark } from "./platformIcons";
import { photoUrl } from "./ShootQueue";

type Metric = "engagements" | "views" | "reach";

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 10_000) return `${Math.round(n / 1_000)}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

/**
 * YouTube Studio-style performance & engagement overview on Home.
 * Shows views, reach, engagements, a daily trend chart, and top-performing posts.
 */
export function HomeAnalytics() {
  const [days, setDays] = useState<7 | 28>(28);
  const [metric, setMetric] = useState<Metric>("engagements");
  const [summary, setSummary] = useState<PerformanceSummary | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ summary: PerformanceSummary }>(`/api/analytics/performance?days=${days}`)
      .then((r) => {
        if (alive) setSummary(r.summary);
      })
      .catch(() => {
        if (alive) setSummary(null);
      });
    return () => {
      alive = false;
    };
  }, [days]);

  const s = summary;
  const series = s?.series ?? [];
  const maxVal = Math.max(1, ...series.map((pt) => pt[metric]));
  const hovered = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : null;

  // Build SVG polyline + area path for the trend chart.
  const W = 320;
  const H = 88;
  const coords = series.map((pt, i) => {
    const x = series.length <= 1 ? W / 2 : (i / (series.length - 1)) * W;
    const y = H - 8 - (pt[metric] / maxVal) * (H - 18);
    return { x, y, pt };
  });
  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
  const areaPath = coords.length > 0 ? `${linePath} L${W} ${H} L0 ${H} Z` : "";

  return (
    <section className="cc-card min-[761px]:col-span-2" aria-labelledby="home-analytics">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="home-analytics" className="!m-0">
            Post analytics
          </h2>
          <p className="cc-hint m-0">
            {s
              ? s.totals.posts > 0
                ? `Overall performance across ${s.totals.posts} ${s.totals.posts === 1 ? "post" : "posts"} in the last ${days} days`
                : s.hasAccounts
                  ? "Connected accounts are ready. Engagement numbers show up 24 hours after posts publish."
                  : "Connect your social accounts in Settings to track views, reach, and engagement."
              : "Loading performance…"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-stone-200 bg-surface p-0.5 text-xs" role="group" aria-label="Time window">
            {([7, 28] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => setDays(d)}
                className={`rounded-md px-2 py-1 font-medium transition-colors ${
                  days === d ? "bg-stone-900 text-white" : "text-stone-600 hover:text-stone-900"
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
          <Link href="/report" transitionTypes={FORWARD} className="text-xs font-medium text-[var(--comp-strong)] hover:underline">
            Monthly report
          </Link>
        </div>
      </div>

      {s && (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => setMetric("views")}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                metric === "views"
                  ? "border-[var(--comp)] bg-[color-mix(in_srgb,var(--comp)_8%,transparent)]"
                  : "border-stone-200/80 bg-surface hover:border-stone-300"
              }`}
            >
              <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-stone-500">Views</span>
              <b className="mt-0.5 block font-display text-xl font-bold tabular-nums text-stone-900">
                {compact(s.totals.views)}
              </b>
            </button>
            <button
              type="button"
              onClick={() => setMetric("engagements")}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                metric === "engagements"
                  ? "border-[var(--comp)] bg-[color-mix(in_srgb,var(--comp)_8%,transparent)]"
                  : "border-stone-200/80 bg-surface hover:border-stone-300"
              }`}
            >
              <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-stone-500">Engagements</span>
              <b className="mt-0.5 block font-display text-xl font-bold tabular-nums text-stone-900">
                {compact(s.totals.engagements)}
              </b>
            </button>
            <button
              type="button"
              onClick={() => setMetric("reach")}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                metric === "reach"
                  ? "border-[var(--comp)] bg-[color-mix(in_srgb,var(--comp)_8%,transparent)]"
                  : "border-stone-200/80 bg-surface hover:border-stone-300"
              }`}
            >
              <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-stone-500">Reach</span>
              <b className="mt-0.5 block font-display text-xl font-bold tabular-nums text-stone-900">
                {compact(s.totals.reach)}
              </b>
            </button>
            <div className="rounded-xl border border-stone-200/80 bg-surface px-3 py-2.5">
              <span className="block font-mono text-[10px] uppercase tracking-[0.06em] text-stone-500">Engagement rate</span>
              <b className="mt-0.5 block font-display text-xl font-bold tabular-nums text-stone-900">
                {s.totals.engagementRate === null ? "–" : `${(s.totals.engagementRate * 100).toFixed(1)}%`}
              </b>
            </div>
          </div>

          {s.totals.posts > 0 ? (
            <div className="grid gap-4 min-[761px]:grid-cols-[1.2fr_1fr]">
              <div className="rounded-xl border border-stone-200/80 bg-surface p-3">
                <div className="mb-1.5 flex items-center justify-between text-xs text-stone-600">
                  <span className="font-medium capitalize">{metric} over time</span>
                  <span className="font-mono text-[11px] tabular-nums text-stone-500">
                    {hovered ? `${hovered.label}: ${hovered[metric].toLocaleString()}` : `Last ${days} days`}
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="h-24 w-full overflow-visible"
                  role="img"
                  aria-label={`${metric} trend over the last ${days} days`}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  <defs>
                    <linearGradient id="ccPerfArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--comp)" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="var(--comp)" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  <line x1="0" y1={H - 8} x2={W} y2={H - 8} stroke="var(--line)" strokeWidth="1" />
                  {areaPath && <path d={areaPath} fill="url(#ccPerfArea)" />}
                  {linePath && <path d={linePath} fill="none" stroke="var(--comp-strong)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
                  {coords.map((c, i) => (
                    <g key={c.pt.day} onMouseEnter={() => setHoverIdx(i)}>
                      <rect x={Math.max(0, c.x - W / series.length / 2)} y={0} width={W / series.length} height={H} fill="transparent" />
                      {(hoverIdx === i || c.pt[metric] > 0) && (
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={hoverIdx === i ? 4 : 2.2}
                          fill={hoverIdx === i ? "var(--ink)" : "var(--comp-strong)"}
                        />
                      )}
                    </g>
                  ))}
                </svg>
                <div className="mt-1 flex justify-between text-[11px] text-stone-400">
                  <span>{series[0]?.label}</span>
                  <span>
                    {s.totals.likes.toLocaleString()} likes · {s.totals.comments.toLocaleString()} comments ·{" "}
                    {(s.totals.shares + s.totals.saves).toLocaleString()} shares &amp; saves
                  </span>
                  <span>{series.at(-1)?.label}</span>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-stone-200/80 bg-surface p-3">
                <p className="m-0 text-xs font-semibold text-stone-700">Top performing posts</p>
                {s.topPosts.map((post) => (
                  <Link
                    key={post.id}
                    href={`/projects/${post.projectId}`}
                    transitionTypes={FORWARD}
                    className="flex items-center gap-2.5 rounded-lg p-1.5 transition-colors hover:bg-stone-100/80"
                  >
                    {post.coverPhotoId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photoUrl(post.projectId, post.coverPhotoId)}
                        alt=""
                        className="h-9 w-9 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-stone-100">
                        <BrandMark brand={post.platform} className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-xs font-semibold text-stone-900">{post.projectName}</p>
                      <p className="m-0 flex items-center gap-1.5 text-[11px] text-stone-500">
                        <BrandMark brand={post.platform} className="h-3 w-3 shrink-0" />
                        <span>{PLATFORM_NAMES[post.platform]}</span>
                        <span>·</span>
                        <span className="tabular-nums">{compact(post.engagements)} eng</span>
                        {post.views > 0 && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">{compact(post.views)} views</span>
                          </>
                        )}
                      </p>
                    </div>
                    {post.score >= 1.3 && (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                        {post.score.toFixed(1)}×
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-stone-200 px-3.5 py-3 text-sm text-stone-600">
              <span>
                {s.hasAccounts
                  ? "No measured posts in this window yet. Schedule or publish a post to see your engagement breakdown."
                  : "No social accounts connected yet. Connect one to track views, likes, comments, saves, and top posts."}
              </span>
              {!s.hasAccounts && (
                <Link href="/settings#accounts" transitionTypes={FORWARD} className="cc-b cc-b-sm">
                  Connect accounts
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
