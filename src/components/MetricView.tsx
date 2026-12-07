"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { monthName, shiftMonth, type MonthlyReport } from "@/lib/monthlyReport";
import { usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import {
  METRICS,
  POST_METRICS,
  againstWords,
  firstLine,
  isPostMetric,
  isWritingMetric,
  metricHref,
  metricPage,
  postHref,
  rateWords,
  shown,
  type Bar,
  type Data,
  type MetricId,
  type Period,
  type PostMetricId,
  type WritingMetricId,
} from "@/lib/postStats";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { FORWARD } from "./PageMotion";
import { BrandMark } from "./platformIcons";
import { BackTo, ChangeLine, PeriodSwitch, ResultsLocked, postDay, usePeriod, useResultsData } from "./ResultsView";

/**
 * One measure's own page (/results/<measure>): every number in Results and
 * in the monthly report opens one. Top to bottom: the number and how it's
 * changing, "in short" (a few plain sentences), what it means and why it
 * matters, how it went over time, where it's strongest, the best posts,
 * and what helps. Writing measures (posts approved, right the first time...)
 * show the last six months from the monthly report.
 */

export function MetricView() {
  const id = String(useParams<{ metric: string }>()?.metric ?? "");
  if (isPostMetric(id)) return <PostMetric metric={id} />;
  if (isWritingMetric(id)) return <WritingMetric metric={id} />;
  return (
    <div className="cc-rise grid grid-cols-[minmax(0,1fr)] gap-4">
      <BackTo href="/results">Results</BackTo>
      <section className="cc-card">
        <h1 className="cc-h !m-0">There&apos;s no page for that</h1>
        <p className="m-0 text-sm text-[var(--ink-muted)]">That measure doesn&apos;t exist. Go back to Results to pick one.</p>
      </section>
    </div>
  );
}

/** The top of a measure's page: its name, and its number when there is one. */
function Head({ metric, value, caption }: { metric: MetricId; value?: string; caption?: string }) {
  return (
    <header className="grid gap-1.5">
      <h1 className="cc-h !m-0">{METRICS[metric].name}</h1>
      {value && (
        <p className="m-0 flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-[40px] font-bold leading-none tracking-[-0.03em] text-[var(--ink)]">{value}</span>
          {caption && <span className="text-[15px] text-[var(--ink-muted)]">{caption}</span>}
        </p>
      )}
    </header>
  );
}

function InShort({ lines }: { lines: string[] }) {
  return (
    <section className="cc-card" aria-labelledby="m-short">
      <h2 id="m-short">In short</h2>
      <ul className="m-0 grid list-disc gap-1.5 pl-5 text-[15px] leading-snug text-[var(--ink)]">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </section>
  );
}

function Meaning({ metric }: { metric: MetricId }) {
  const info = METRICS[metric];
  return (
    <section className="cc-card" aria-labelledby="m-means">
      <h2 id="m-means">What it means</h2>
      <p className="m-0 text-[14.5px] leading-relaxed text-[var(--ink)]">{info.means}</p>
      <p className="m-0 text-[14.5px] leading-relaxed text-[var(--ink-muted)]">
        <b className="font-semibold text-[var(--ink)]">Why it matters:</b> {info.why}
      </p>
    </section>
  );
}

function Helps({ metric }: { metric: MetricId }) {
  return (
    <section className="cc-card" aria-labelledby="m-helps">
      <h2 id="m-helps">What helps</h2>
      <ul className="m-0 grid list-none gap-2 p-0">
        {METRICS[metric].helps.map((h) => (
          <li key={h} className="flex items-start gap-2 text-[14.5px] leading-snug text-[var(--ink)]">
            <span aria-hidden className="mt-[3px] grid h-4 w-4 shrink-0 place-items-center rounded-[4px] bg-[var(--comp-strong)] text-[10px] text-white">
              →
            </span>
            <span>{h}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Bars as rows: label, bar, number. Every value is written out, so the
 * chart reads the same to a screen reader and needs no hovering.
 */
function Bars({ bars, label, format }: { bars: Bar[]; label: string; format: (v: number) => string }) {
  const top = Math.max(0, ...bars.map((b) => b.value ?? 0)) || 1;
  return (
    <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0" aria-label={label}>
      {bars.map((b) => (
        <li key={b.label} className="grid grid-cols-[minmax(84px,30%)_minmax(0,1fr)_auto] items-center gap-2 text-[13px]">
          <span className="truncate text-[var(--ink-muted)]">{b.label}</span>
          <span aria-hidden className="h-2.5 rounded-full bg-[var(--raised)]">
            {b.value !== null && b.value > 0 && <span className="block h-full rounded-full bg-[var(--comp-strong)]" style={{ width: `${Math.max(2, (b.value / top) * 100)}%` }} />}
          </span>
          <span className="min-w-[3.5rem] text-right tabular-nums text-[var(--ink)]">{b.value === null ? <span className="text-[var(--ink-muted)]">No posts</span> : format(b.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Links to the other measures, so you can move between them without going back. */
function Others({ metric, query, names }: { metric: MetricId; query: string; names: MetricId[] }) {
  return (
    <nav aria-label="Other numbers" className="grid gap-2">
      <h2 className="m-0 text-sm font-semibold text-[var(--ink)]">Other numbers</h2>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {names
          .filter((m) => m !== metric)
          .map((m) => (
            <li key={m}>
              <Link href={`${metricHref(m)}${isPostMetric(m) ? query : ""}`} transitionTypes={FORWARD} className="cc-chip">
                {METRICS[m].name}
              </Link>
            </li>
          ))}
      </ul>
    </nav>
  );
}

/* ---------- A measure from the platforms ---------- */

function PostMetric({ metric }: { metric: PostMetricId }) {
  const { data, error, locked, loading } = useResultsData();
  const [days, setDays, query] = usePeriod();
  const [now] = useState(() => Date.now());
  return (
    <div className="cc-rise grid grid-cols-[minmax(0,1fr)] gap-4">
      <BackTo href={`/results${query}`}>Results</BackTo>
      {locked || !data ? (
        <>
          <Head metric={metric} />
          {locked && <ResultsLocked title="See how every post does">{METRICS[metric].means}</ResultsLocked>}
          {error && (
            <p className="m-0 text-sm text-[var(--danger)]" role="alert">
              {error}
            </p>
          )}
          {loading && <p className="cc-sub">Reading your posts…</p>}
        </>
      ) : (
        <PostMetricBody metric={metric} data={data} days={days} setDays={setDays} query={query} now={now} />
      )}
    </div>
  );
}

function PostMetricBody({ metric, data, days, setDays, query, now }: { metric: PostMetricId; data: Data; days: Period; setDays: (p: Period) => void; query: string; now: number }) {
  const page = metricPage(metric, data, days, now);
  const format = (v: number) => shown(metric, v);
  const unit = metric === "response-rate" ? "" : METRICS[metric].unit[1];
  return (
    <>
      <Head metric={metric} value={page.summary?.value} caption={page.summary?.caption} />
      {page.summary?.change && <ChangeLine change={page.summary.change} />}
      {metric !== "best-time" && (
        <div className="flex">
          <PeriodSwitch days={days} onChange={setDays} />
        </div>
      )}

      <InShort lines={page.story} />
      <Meaning metric={metric} />

      {page.bars.some((b) => b.value !== null) && (
        <section className="cc-card grid-cols-[minmax(0,1fr)]" aria-labelledby="m-time">
          <h2 id="m-time">{days === 7 ? "Day by day" : "Week by week"}</h2>
          <p className="m-0 text-sm text-[var(--ink-muted)]">
            {metric === "posts" ? "Posts that went out each " : metric === "response-rate" ? "How many in 100 responded, for posts that went out each " : `All the ${unit} for posts that went out each `}
            {days === 7 ? "day" : "week"}.
          </p>
          <Bars bars={page.bars} label={`${METRICS[metric].name}, ${days === 7 ? "day by day" : "week by week"}`} format={format} />
        </section>
      )}

      {page.times.length > 0 && (
        <section className="cc-card" aria-labelledby="m-times">
          <h2 id="m-times">By time of day</h2>
          <p className="m-0 text-sm text-[var(--ink-muted)]">How your posts did at each time of day, against your usual post on the same platform.</p>
          <ul className="m-0 grid list-none gap-2 p-0">
            {page.times.map((t) => (
              <li key={t.label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-[var(--line)] pb-2 text-[14px] last:border-0 last:pb-0">
                <span className="text-[var(--ink)]">{t.label}</span>
                <span className="text-[var(--ink-muted)]">
                  {t.score === null
                    ? "No posts yet"
                    : `${capital(againstWords(t.score, "your usual post"))} · ${t.posts} ${t.posts === 1 ? "post" : "posts"}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {page.platforms.length >= 2 && (
        <section className="cc-card" aria-labelledby="m-where">
          <h2 id="m-where">By platform</h2>
          <p className="m-0 text-sm text-[var(--ink-muted)]">{metric === "response-rate" ? "How many in 100 responded on each platform." : "A usual post on each platform: half did better, half did worse."}</p>
          <ul className="m-0 grid list-none gap-2 p-0">
            {page.platforms.map((pl) => (
              <li key={pl.platform} className="flex items-center gap-2 text-[14px]">
                <BrandMark brand={pl.platform} className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-[var(--ink)]">{PLATFORM_NAMES[pl.platform]}</span>
                <span className="tabular-nums text-[var(--ink)]">{format(pl.usual)}</span>
                <span className="w-16 text-right text-[13px] text-[var(--ink-muted)]">
                  {pl.posts} {pl.posts === 1 ? "post" : "posts"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {page.top.length > 0 && (
        <section className="cc-card grid-cols-[minmax(0,1fr)]" aria-labelledby="m-top">
          <h2 id="m-top">{page.top.length === 1 ? "The post" : "Best posts"}</h2>
          <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-1 p-0">
            {page.top.map((t) => (
              <li key={t.post.id}>
                <Link
                  href={`${postHref(t.post.id)}${query}`}
                  transitionTypes={FORWARD}
                  className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm hover:bg-[var(--raised)]"
                >
                  <BrandMark brand={t.post.platform} className="h-4 w-4 shrink-0" />
                  <span className="sr-only">{PLATFORM_NAMES[t.post.platform]}: </span>
                  <span className="min-w-0 flex-1 truncate text-[var(--ink)]">{firstLine(t.post.text) || t.post.projectName}</span>
                  <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">
                    {postDay(t.post.publishedAt)} · <b className="font-semibold text-[var(--ink)]">{metric === "response-rate" ? rateWords(t.value) : format(t.value)}</b>
                    <span className="sr-only"> {metric === "response-rate" ? "responded" : METRICS[metric].unit[t.value === 1 ? 0 : 1]}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <Helps metric={metric} />
      <Others metric={metric} query={query} names={[...POST_METRICS]} />
    </>
  );
}

/* ---------- A measure of the writing ---------- */

const MONTHS = 6;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function thisMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function writingValue(metric: WritingMetricId, r: MonthlyReport): number | null {
  if (metric === "approved") return r.approved.total;
  if (metric === "rewrites") return r.rewrites;
  if (metric === "time-saved") return r.minutesSaved;
  return r.approved.total ? Math.round((r.firstTry / r.approved.total) * 100) : null;
}

function writingWords(metric: WritingMetricId, v: number): string {
  if (metric === "first-try") return `${v}%`;
  if (metric === "time-saved") return v >= 60 ? `${Math.round(v / 30) / 2} h` : `${v} min`;
  return v.toLocaleString("en-US");
}

function WritingMetric({ metric }: { metric: WritingMetricId }) {
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has("monthlyReport");
  const [reports, setReports] = useState<MonthlyReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!plan || locked) return;
    let alive = true;
    const last = thisMonth();
    const months = Array.from({ length: MONTHS }, (_, i) => shiftMonth(last, i - MONTHS + 1));
    const tz = String(new Date().getTimezoneOffset());
    Promise.all(months.map((month) => api<{ report: MonthlyReport }>(`/api/report?${new URLSearchParams({ month, creator: "studio", tz })}`).then((r) => r.report)))
      .then((r) => alive && setReports(r))
      .catch((cause) => alive && setError((cause as Error).message));
    return () => {
      alive = false;
    };
  }, [plan, locked]);

  const latest = reports?.at(-1);
  const value = latest ? writingValue(metric, latest) : null;
  const bars: Bar[] = (reports ?? []).map((r) => ({ label: monthName(r.month), value: writingValue(metric, r), posts: r.approved.total }));
  const story = reports ? writingStory(metric, reports) : [];

  return (
    <div className="cc-rise grid grid-cols-[minmax(0,1fr)] gap-4">
      <BackTo href="/report">Monthly report</BackTo>
      <Head metric={metric} value={value === null ? undefined : writingWords(metric, value)} caption={latest ? `in ${monthName(latest.month)} so far` : undefined} />
      {locked && <ResultsLocked title="Your month, read back to you">{METRICS[metric].means}</ResultsLocked>}
      {error && (
        <p className="m-0 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}
      {!locked && !reports && !error && <p className="cc-sub">Reading your months…</p>}
      {reports && (
        <>
          <InShort lines={story} />
          <Meaning metric={metric} />
          <section className="cc-card" aria-labelledby="m-months">
            <h2 id="m-months">Month by month</h2>
            <Bars bars={bars} label={`${METRICS[metric].name}, month by month`} format={(v) => writingWords(metric, v)} />
          </section>
          <Helps metric={metric} />
          <p className="m-0 text-sm">
            <Link href="/learning" transitionTypes={FORWARD} className="font-semibold text-[var(--ink)] underline underline-offset-2">
              Teach me
            </Link>{" "}
            <span className="text-[var(--ink-muted)]">is where you tell me what to keep and what to change.</span>
          </p>
        </>
      )}
      <Others metric={metric} query="" names={["approved", "first-try", "time-saved", "rewrites"]} />
    </div>
  );
}

/** Plain sentences for a writing measure over the last months. */
export function writingStory(metric: WritingMetricId, reports: MonthlyReport[]): string[] {
  const out: string[] = [];
  const latest = reports.at(-1);
  const before = reports.at(-2);
  if (!latest) return out;
  const now = writingValue(metric, latest);
  const then = before ? writingValue(metric, before) : null;
  const month = monthName(latest.month).split(" ")[0];
  const prev = before ? monthName(before.month).split(" ")[0] : "";
  if (now === null) {
    out.push(`No posts approved in ${month} yet.`);
  } else if (metric === "approved") {
    out.push(`You approved ${now} ${now === 1 ? "post" : "posts"} in ${month} so far.`);
  } else if (metric === "first-try") {
    out.push(`${latest.firstTry} of ${latest.approved.total} posts in ${month} (${now}%) went out just as I wrote them.`);
  } else if (metric === "time-saved") {
    out.push(`About ${writingWords(metric, now)} of writing you didn't have to do in ${month}.`);
  } else {
    out.push(`You asked me to rewrite a draft ${now} ${now === 1 ? "time" : "times"} in ${month}.`);
  }
  if (now !== null && then !== null && before) {
    const better = metric === "rewrites" ? now < then : now > then;
    if (now === then) out.push(`The same as ${prev}.`);
    else out.push(`${now > then ? "Up" : "Down"} from ${writingWords(metric, then)} in ${prev}${metric === "rewrites" || metric === "first-try" ? (better ? ", a good sign" : "") : ""}.`);
  }
  const values = reports.map((r) => writingValue(metric, r)).filter((v): v is number => v !== null);
  if (values.length >= 3 && metric !== "first-try") {
    const total = values.reduce((a, b) => a + b, 0);
    out.push(`Over the last ${reports.length} months: ${writingWords(metric, total)} in all.`);
  }
  return out;
}
