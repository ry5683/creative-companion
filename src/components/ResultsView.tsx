"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import {
  METRICS,
  PERIODS,
  WRITING_METRICS,
  firstLine,
  headline,
  metricHref,
  overview,
  periodWords,
  postHref,
  readPeriod,
  whatWorks,
  type Change,
  type Data,
  type Period,
  type Summary,
} from "@/lib/postStats";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { interactions } from "@/lib/social/results";
import type { Feature } from "@/lib/plans";
import { ChevronLeftIcon } from "./icons";
import { BACK, FORWARD } from "./PageMotion";
import { BrandMark } from "./platformIcons";
import { Seg } from "./ui";

/**
 * Results (/results, Studio): how your posts are doing. It opens with the
 * period in a sentence, then one tile per measure (responses, people
 * reached, saves, best time to post...). Every tile opens its own page
 * (MetricView), and every post opens its own page (ResultPostView). Below:
 * what works for you, and each post of the period.
 *
 * This file also holds the pieces the three pages share: loading the
 * posts, the period switch, the back link, a tile, and the Studio lock.
 */

/* ---------- Shared pieces ---------- */

/** The posts with results, loaded once per page. Null while loading. */
export function useResultsData(feature: Feature = "autoPublish") {
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has(feature);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!plan || locked) return;
    let alive = true;
    api<Data>("/api/results")
      .then((d) => alive && setData(d))
      .catch((cause) => alive && setError((cause as Error).message));
    return () => {
      alive = false;
    };
  }, [plan, locked]);
  return { data, error, locked, loading: !plan || (!locked && !data && !error) };
}

/** The period picked (?days=), kept in the address so it carries across pages. */
export function usePeriod(): [Period, (p: Period) => void, string] {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname() ?? "/results";
  const days = readPeriod(params.get("days"));
  const set = (p: Period) => router.replace(p === 30 ? path : `${path}?days=${p}`, { scroll: false });
  return [days, set, days === 30 ? "" : `?days=${days}`];
}

export function PeriodSwitch({ days, onChange }: { days: Period; onChange: (p: Period) => void }) {
  return <Seg label="Period" value={String(days) as `${Period}`} options={PERIODS.map((p) => [String(p) as `${Period}`, `Last ${p} days`])} onChange={(v) => onChange(Number(v) as Period)} />;
}

/** "← Results": the way back up, always top left. */
export function BackTo({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} transitionTypes={BACK} className="inline-flex min-h-[36px] w-fit items-center gap-1 text-sm font-medium text-[var(--ink-muted)] underline-offset-2 hover:text-[var(--ink)] hover:underline">
      <ChevronLeftIcon /> {children}
    </Link>
  );
}

/** Up, down or the same, said in words with an arrow (never by color alone). */
export function ChangeLine({ change }: { change: Change | null }) {
  if (!change) return null;
  const arrow = change.direction === "up" ? "↑" : change.direction === "down" ? "↓" : "→";
  return (
    <p className="m-0 flex items-start gap-1.5 text-[13.5px] leading-snug text-[var(--ink)]">
      <span aria-hidden className="font-semibold">
        {arrow}
      </span>
      <span>{change.words}</span>
    </p>
  );
}

/** A tile for one measure. The whole tile is a link to the measure's page. */
export function MetricTile({ summary, query }: { summary: Summary; query: string }) {
  const info = METRICS[summary.metric];
  return (
    <Link
      href={`${metricHref(summary.metric)}${query}`}
      transitionTypes={FORWARD}
      className="cc-card group !gap-1.5 text-left no-underline transition-colors hover:border-[var(--ink)]"
    >
      <span className="flex items-center justify-between gap-2 text-sm font-semibold text-[var(--ink)]">
        {info.name}
        <ChevronLeftIcon className="h-4 w-4 shrink-0 rotate-180 text-[var(--ink-muted)] transition-transform group-hover:translate-x-0.5" />
      </span>
      <span className="font-display text-[30px] font-bold leading-none tracking-[-0.03em] text-[var(--ink)]">{summary.value}</span>
      <span className="text-[13px] leading-snug text-[var(--ink-muted)]">{summary.caption}</span>
      <ChangeLine change={summary.change} />
    </Link>
  );
}

/** For plans without Results: what it is, and the way to Studio. */
export function ResultsLocked({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="cc-card">
      <h2>
        {title} <span className="cc-mono !ml-auto">Studio</span>
      </h2>
      <p className="m-0 text-sm text-[var(--ink-muted)]">{children}</p>
      <span className="flex justify-end">
        <button type="button" className="cc-b cc-b-sm cc-b-go" onClick={() => askUpgrade({ plan: "studio", message: "Results come with Studio." })}>
          Unlock Studio
        </button>
      </span>
    </section>
  );
}

export const postDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/* ---------- The Results page ---------- */

export function ResultsView() {
  const { data, error, locked, loading } = useResultsData();
  const [days, setDays, query] = usePeriod();
  // One clock for the whole page, so every number agrees.
  const [now] = useState(() => Date.now());

  return (
    <div className="cc-rise grid grid-cols-[minmax(0,1fr)] gap-5">
      <header className="grid gap-2">
        <p className="cc-mono m-0">Results</p>
        <h1 className="cc-h !m-0">How your posts are doing</h1>
        <p className="cc-sub !m-0">Tap any number to see what it means, how it&apos;s changing and what helps.</p>
      </header>

      {locked && (
        <ResultsLocked title="See how every post does">
          When I post for you, I read back how each post did a day and a week later: likes, comments, shares, saves, people reached and your best time to post. Every
          number opens its own page that says what it means and what to do next.
        </ResultsLocked>
      )}
      {error && (
        <p className="m-0 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}
      {loading && <p className="cc-sub">Reading your posts…</p>}
      {data && <Overview data={data} days={days} setDays={setDays} query={query} now={now} />}
    </div>
  );
}

function Overview({ data, days, setDays, query, now }: { data: Data; days: Period; setDays: (p: Period) => void; query: string; now: number }) {
  if (!data.publishedAts.length) {
    return (
      <section className="cc-card">
        <h2>Nothing posted through the app yet</h2>
        <p className="m-0 text-sm text-[var(--ink-muted)]">
          Results show up here once posts go out with “Post it for me” (under an approved post, or in the Calendar). I read how each post did a day after it goes out, and
          again after a week.
        </p>
        <span className="flex justify-end">
          <Link href="/calendar" transitionTypes={FORWARD} className="cc-b cc-b-sm cc-b-go">
            Open the Calendar
          </Link>
        </span>
      </section>
    );
  }
  const tiles = overview(data, days, now);
  const works = whatWorks(data, now);
  const from = now - days * 86_400_000;
  const posts = data.measured.filter((p) => Date.parse(p.publishedAt) >= from && Date.parse(p.publishedAt) < now).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const waiting = data.publishedAts.filter((at) => Date.parse(at) >= from).length - posts.length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <PeriodSwitch days={days} onChange={setDays} />
      </div>

      <section className="cc-card" aria-labelledby="r-short">
        <h2 id="r-short">The short version</h2>
        <p className="m-0 font-display text-[19px] font-semibold leading-snug tracking-[-0.01em] text-[var(--ink)] sm:text-[22px]">{headline(data, days, now)}</p>
        {waiting > 0 && (
          <p className="m-0 text-sm text-[var(--ink-muted)]">
            {waiting === 1 ? "1 post is" : `${waiting} posts are`} still waiting for results: I read them a day after posting, and again after a week.
          </p>
        )}
      </section>

      {tiles.length > 0 && (
        <section aria-labelledby="r-numbers" className="grid gap-3">
          <h2 id="r-numbers" className="m-0 font-display text-[19px] font-bold text-[var(--ink)]">
            Your numbers for {periodWords(days)}
          </h2>
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
            {tiles.map((s) => (
              <MetricTile key={s.metric} summary={s} query={query} />
            ))}
          </div>
        </section>
      )}

      <section className="cc-card" aria-labelledby="r-works">
        <h2 id="r-works">What works for you</h2>
        {works.length ? (
          <ul className="m-0 grid list-none gap-3 p-0">
            {works.map((f) => (
              <li key={f.measure} className="grid gap-0.5">
                <span className="text-[14.5px] leading-snug text-[var(--ink)]">{f.text}</span>
                <span className="text-sm text-[var(--ink-muted)]">
                  <b className="font-semibold text-[var(--ink)]">Try:</b> {f.advice}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-[var(--ink-muted)]">
            Not enough posts yet to say for sure. After about 6 posts with results, I&apos;ll show what works best for you here, like the best time to post or how to open a
            caption.
          </p>
        )}
      </section>

      <section className="cc-card grid-cols-[minmax(0,1fr)]" aria-labelledby="r-posts">
        <h2 id="r-posts">Each post</h2>
        {posts.length ? (
          <>
            <p className="m-0 text-sm text-[var(--ink-muted)]">Newest first. The number is its likes, comments, shares and saves. Tap a post to see everything about it.</p>
            <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-1 p-0">
              {posts.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`${postHref(p.id)}${query}`}
                    transitionTypes={FORWARD}
                    className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm hover:bg-[var(--raised)]"
                  >
                    <BrandMark brand={p.platform} className="h-4 w-4 shrink-0" />
                    <span className="sr-only">{PLATFORM_NAMES[p.platform]}: </span>
                    <span className="min-w-0 flex-1 truncate text-[var(--ink)]">{firstLine(p.text) || p.projectName}</span>
                    <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">
                      {postDay(p.publishedAt)} · <b className="font-semibold text-[var(--ink)]">{interactions(p.results).toLocaleString("en-US")}</b>
                      <span className="sr-only"> likes, comments, shares and saves</span>
                    </span>
                    <ChevronLeftIcon className="h-4 w-4 shrink-0 rotate-180 text-[var(--ink-muted)]" />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="m-0 text-sm text-[var(--ink-muted)]">No results for posts in {periodWords(days)} yet. Try a longer period.</p>
        )}
      </section>

      <section className="cc-card" aria-labelledby="r-writing">
        <h2 id="r-writing">
          How your writing is going
          <Link href="/report" transitionTypes={FORWARD}>
            Monthly report
          </Link>
        </h2>
        <p className="m-0 text-sm text-[var(--ink-muted)]">How well I write like you, month by month.</p>
        <ul className="m-0 grid list-none gap-1 p-0 sm:grid-cols-2">
          {WRITING_METRICS.map((id) => (
            <li key={id}>
              <Link href={metricHref(id)} transitionTypes={FORWARD} className="flex min-h-[44px] items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm text-[var(--ink)] hover:bg-[var(--raised)]">
                <span className="flex-1">{METRICS[id].name}</span>
                <ChevronLeftIcon className="h-4 w-4 shrink-0 rotate-180 text-[var(--ink-muted)]" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
