"use client";

/*
 * The monthly report page (/report), for the photographer or one client.
 *
 * The numbers come from /api/report: lib/monthlyReportServer.ts gathers the
 * month's shoots, edits and approvals, and lib/monthlyReport.ts counts them.
 * Only the part about results reads connected accounts. A number that looks
 * wrong is usually wrong there, not here.
 */

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { MINUTES_BY_HAND, REPORT_KIND_NAMES, monthName, shiftMonth, type MonthlyReport, type ReportKind } from "@/lib/monthlyReport";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { GLOSSARY, tellMonth, type ResultsMonth } from "@/lib/reportStory";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { RESULT_NAMES, type PostResults } from "@/lib/social/results";
import { metricHref, postHref, type WritingMetricId } from "@/lib/postStats";
import { KindIcon } from "./ApprovedView";
import { CheckIcon, ChevronLeftIcon, OpenIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { BrandMark } from "./platformIcons";
import { photoUrl } from "./ShootQueue";
import { Button } from "./ui";

/**
 * The monthly report page (/report, Studio), written for people who don't
 * read reports. It opens with the month in one sentence, three things to
 * know and what to do next (lib/reportStory.ts). Then, on their own
 * accounts, how the posts did: the best post, every post against their
 * usual one, and what works for them. Then how the writing went: posts
 * right the first time, time saved, words that landed, what they changed,
 * what the companion learned. Every number says what it means, and a
 * glossary at the end explains the words. One report per voice: their
 * own, or each client's. No AI call.
 */

type Voice = { id: string; name: string; client: boolean };
type Loaded = { report: MonthlyReport; results: ResultsMonth | null; voices: Voice[] };

function thisMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** "up from 4", "down from 9", "the same as", or nothing when there's no month before. */
function compared(now: number, before: number): string {
  if (before === 0) return "";
  if (now > before) return `Up from ${before} the month before.`;
  if (now < before) return `Down from ${before} the month before.`;
  return "The same as the month before.";
}

export function MonthlyReportView() {
  const creator = useSearchParams().get("creator") || "studio";
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has("monthlyReport");
  const [month, setMonth] = useState(thisMonth);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!plan || locked) return;
    let alive = true;
    const query = new URLSearchParams({ month, creator, tz: String(new Date().getTimezoneOffset()) });
    api<Loaded>(`/api/report?${query}`)
      .then((r) => {
        if (!alive) return;
        setLoaded(r);
        setError(null);
      })
      .catch((cause) => alive && setError((cause as Error).message));
    return () => {
      alive = false;
    };
  }, [month, creator, plan, locked]);

  const current = thisMonth();
  const header = (
    <header className="grid gap-1">
      <p className="cc-mono m-0">Monthly report{loaded && loaded.report.creatorId !== "studio" ? ` · ${loaded.report.creatorName}` : ""}</p>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="cc-h !m-0">{monthName(month)}</h1>
        {!locked && (
          <span className="ml-auto flex gap-1">
            <Button variant="quiet" aria-label="The month before" onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeftIcon />
            </Button>
            <Button variant="quiet" aria-label="The month after" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))}>
              <ChevronLeftIcon className="h-4 w-4 rotate-180" />
            </Button>
          </span>
        )}
      </div>
    </header>
  );

  if (locked) {
    return (
      <div className="cc-rise grid gap-4">
        {header}
        <section className="cc-card">
          <h2>
            Your month, read back to you <span className="cc-mono !ml-auto">Studio</span>
          </h2>
          <p className="m-0 text-sm text-stone-600">
            Each month: how many posts went out and how many were right the first time, how much writing time that saved, the words that
            kept landing, what you changed most, and what I learned from you. One report for you and one for each client.
          </p>
          <span>
            <Button variant="primary" onClick={() => askUpgrade({ plan: "studio", message: "The monthly report comes with Studio." })}>
              Unlock Studio
            </Button>
          </span>
        </section>
      </div>
    );
  }

  const report = loaded?.report.month === month ? loaded.report : null;
  const voices = loaded?.voices ?? [];

  return (
    <div className="cc-rise grid gap-4">
      {header}
      {voices.length > 1 && (
        <nav className="flex flex-wrap gap-2" aria-label="Whose report">
          {voices.map((v) => (
            <Link
              key={v.id}
              href={v.id === "studio" ? "/report" : `/report?creator=${encodeURIComponent(v.id)}`}
              aria-current={v.id === creator ? "page" : undefined}
              className={`cc-chip ${v.id === creator ? "!border-[var(--ink)] shadow-[inset_0_0_0_1px_var(--ink)]" : ""}`}
            >
              {v.id === "studio" ? "You" : v.name}
            </Link>
          ))}
        </nav>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      {!report && !error && <p className="cc-sub">Reading your month…</p>}
      {report && <Report report={report} results={loaded?.results ?? null} />}
    </div>
  );
}

function Report({ report, results }: { report: MonthlyReport; results: ResultsMonth | null }) {
  const { approved } = report;
  if (approved.total === 0 && report.shoots === 0 && !results?.published) {
    return (
      <section className="cc-card">
        <h2>Nothing here yet</h2>
        <p className="m-0 text-sm text-stone-600">
          No shoots or approved posts in {monthName(report.month)}. Once you approve posts, this page shows what worked and which words landed.
        </p>
        <span>
          <Link href="/new" transitionTypes={FORWARD} className="cc-b cc-b-sm cc-b-go">
            Start a shoot
          </Link>
        </span>
      </section>
    );
  }
  const share = approved.total ? Math.round((report.firstTry / approved.total) * 100) : 0;
  const kinds = (["social", "blog", "tiktok"] as ReportKind[]).filter((k) => approved[k] > 0);

  const story = tellMonth(report, results);

  return (
    <>
      {/* The month in one sentence, then what to know and what to do. */}
      <section className="cc-card !gap-4" aria-labelledby="r-story">
        <p id="r-story" className="m-0 font-display fs-22 font-semibold leading-snug tracking-[-0.01em] text-[var(--ink)] sm:fs-26">
          {story.headline}
        </p>
        {story.takeaways.length > 0 && (
          <div className="grid gap-2">
            <h2 className="!m-0 !fs-15">{story.takeaways.length === 1 ? "One thing to know" : `${story.takeaways.length === 2 ? "Two" : "Three"} things to know`}</h2>
            <ol className="m-0 grid list-none gap-3 p-0 md:grid-cols-3">
              {story.takeaways.map((t, i) => (
                <li key={t.title} className="grid content-start gap-1 rounded-[14px] border border-[var(--line)] p-3">
                  <span className="cc-mono">
                    {i + 1} · {t.title}
                  </span>
                  <span className="fs-14.5 leading-snug text-[var(--ink)]">{t.text}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="grid gap-2">
          <h2 className="!m-0 !fs-15">What to do next</h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {story.next.map((step) => (
              <li key={step.text} className="flex items-start gap-2 fs-14.5 leading-snug text-[var(--ink)]">
                <span aria-hidden className="mt-[3px] grid h-4 w-4 shrink-0 place-items-center rounded-[4px] bg-[var(--comp)] fs-10 text-white">
                  →
                </span>
                <span>
                  {step.text}
                  {step.href && (
                    <>
                      {" "}
                      <Link href={step.href} transitionTypes={FORWARD} className="font-semibold underline underline-offset-2">
                        {step.link}
                      </Link>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {results && results.published > 0 && <Results results={results} month={report.month} />}

      <h2 className="!mb-0 mt-4 font-display fs-22">How your writing went</h2>
      <p className="m-0 -mt-2 text-sm text-stone-600">
        You approved {approved.total} {approved.total === 1 ? "post" : "posts"} from {report.shoots} {report.shoots === 1 ? "new shoot" : "new shoots"}.{" "}
        {compared(approved.total, report.before.approved)}
      </p>

      {approved.total > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat metric="approved" label="Posts approved" value={String(approved.total)} note={kinds.map((k) => `${approved[k]} ${REPORT_KIND_NAMES[k][approved[k] === 1 ? 0 : 1]}`).join(", ") || "None yet"} />
        <Stat
          metric="first-try"
          label="Right the first time"
          value={approved.total ? `${share}%` : "–"}
          note={`${report.firstTry} of ${approved.total} approved with no edits and nothing asked to change. Higher means I'm writing more like you.`}
        />
        <Stat
          metric="time-saved"
          label="Writing time saved"
          value={report.minutesSaved >= 60 ? `${Math.round(report.minutesSaved / 30) / 2} h` : `${report.minutesSaved} min`}
          note={`An estimate: ${MINUTES_BY_HAND.social} min a caption, ${MINUTES_BY_HAND.tiktok} a TikTok, ${MINUTES_BY_HAND.blog} a blog post.`}
        />
        <Stat metric="rewrites" label="Rewrites asked for" value={String(report.rewrites)} note={`Times you asked me to write a draft again. ${report.edited} more were approved after your own edits.`} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="cc-card" aria-labelledby="r-landed">
          <h2 id="r-landed">Words that landed</h2>
          {report.wordsLanded.length ? (
            <>
              <p className="m-0 text-sm text-stone-600">The words that kept coming back in what you approved. They&apos;re your voice; I lean on them.</p>
              <Chips words={report.wordsLanded} />
            </>
          ) : (
            <p className="m-0 text-sm text-stone-600">Approve a few more posts and the words you keep using show up here.</p>
          )}
          {(report.wordsAdded.length > 0 || report.wordsCut.length > 0) && (
            <div className="grid gap-3 border-t border-[var(--line)] pt-3 sm:grid-cols-2">
              {report.wordsAdded.length > 0 && (
                <div className="grid gap-1.5">
                  <p className="m-0 text-sm font-medium text-stone-900">You brought in</p>
                  <Chips words={report.wordsAdded} />
                </div>
              )}
              {report.wordsCut.length > 0 && (
                <div className="grid gap-1.5">
                  <p className="m-0 text-sm font-medium text-stone-900">You took out</p>
                  <Chips words={report.wordsCut} struck />
                </div>
              )}
            </div>
          )}
        </section>

        <section className="cc-card" aria-labelledby="r-worked">
          <h2 id="r-worked">What worked</h2>
          {report.posts.length ? (
            <ul className="grid gap-2">
              {report.posts.slice(0, 8).map((post) => (
                <li key={`${post.projectId}:${post.kind}`} className="flex min-w-0 items-center gap-2 text-sm">
                  <KindIcon kind={post.kind} className="h-4 w-4 shrink-0 text-stone-500" />
                  <Link href={`/projects/${post.projectId}`} transitionTypes={FORWARD} className="min-w-0 truncate text-stone-800 hover:underline">
                    {post.title || post.projectName}
                  </Link>
                  {post.firstTry && (
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-emerald-700">
                      <CheckIcon className="h-3.5 w-3.5" /> First try
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-stone-600">No posts approved this month yet.</p>
          )}
        </section>

        <section className="cc-card" aria-labelledby="r-changed">
          <h2 id="r-changed">What you changed most</h2>
          {report.changedMost.length || report.partsChanged.length ? (
            <>
              {report.changedMost.length > 0 && (
                <ul className="grid gap-1.5">
                  {report.changedMost.map((c) => (
                    <li key={c.text} className="flex gap-2 text-sm text-stone-800">
                      <span className="min-w-0">“{c.text}”</span>
                      {c.times > 1 && <span className="cc-mono ml-auto shrink-0">×{c.times}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {report.partsChanged.length > 0 && (
                <p className="m-0 text-sm text-stone-600">
                  Mostly: {report.partsChanged.map((p) => `${p.part.toLowerCase()} (${p.times})`).join(", ")}.
                </p>
              )}
            </>
          ) : (
            <p className="m-0 text-sm text-stone-600">You didn&apos;t ask me to change anything this month.</p>
          )}
        </section>

        <section className="cc-card" aria-labelledby="r-learned">
          <h2 id="r-learned">
            What I learned
            <Link href={report.creatorId === "studio" ? "/learning" : `/learning?creator=${encodeURIComponent(report.creatorId)}`}>Teach me</Link>
          </h2>
          {report.learned.length ? (
            <ul className="grid list-disc gap-1 pl-5 text-sm text-stone-800">
              {report.learned.map((l) => (
                <li key={l.text}>{l.text}</li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-stone-600">Nothing new this month. I&apos;m using what I already knew.</p>
          )}
          {report.tones.length > 0 && (
            <p className="m-0 border-t border-[var(--line)] pt-3 text-sm text-stone-600">
              Tones:{" "}
              {report.tones
                .map((t) => `${t.name} ${t.yes ? `yes ${t.yes}` : ""}${t.yes && t.no ? ", " : ""}${t.no ? `not now ${t.no}` : ""}`)
                .join(" · ")}
            </p>
          )}
        </section>
      </div>

      <details className="cc-card">
        <summary className="cursor-pointer font-semibold text-[var(--ink)]">What these words mean</summary>
        <dl className="m-0 mt-3 grid gap-3">
          {GLOSSARY.map((g) => (
            <div key={g.word} className="grid gap-0.5">
              <dt className="text-sm font-semibold text-[var(--ink)]">{g.word}</dt>
              <dd className="m-0 text-sm text-stone-600">{g.means}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}

/** "184 likes, 15 comments and 1,656 people reached": every number a platform gave, in words. */
function resultsWords(r: PostResults): string {
  const parts = (Object.keys(RESULT_NAMES) as (keyof PostResults)[])
    .filter((k) => r[k] !== undefined)
    .map((k) => `${r[k]!.toLocaleString("en-US")} ${r[k] === 1 ? RESULT_NAMES[k].replace(/s$/, "").replace("people", "person") : RESULT_NAMES[k]}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

const postDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** How the month's posts did on the person's own accounts. */
function Results({ results, month }: { results: ResultsMonth; month: string }) {
  const { best, posts } = results;
  const waiting = results.published - results.measured;
  const top = Math.max(1, ...posts.map((p) => p.interactions));
  return (
    <>
      <h2 className="!mb-0 mt-4 flex flex-wrap items-baseline gap-x-3 font-display fs-22">
        How your posts did
        <Link href="/results" transitionTypes={FORWARD} className="font-sans text-sm font-semibold text-[var(--ink)] underline underline-offset-2">
          See every number
        </Link>
      </h2>
      <p className="m-0 -mt-2 text-sm text-stone-600">
        {results.published} {results.published === 1 ? "post" : "posts"} went out through the app in {monthName(month).split(" ")[0]}.
        {waiting > 0 && ` ${waiting === 1 ? "1 is" : `${waiting} are`} still waiting for results: I read them a day after posting, and again after a week.`}
      </p>

      {best && posts.length > 1 && (
        <section className="cc-card" aria-labelledby="r-best">
          <h2 id="r-best">Your best post</h2>
          <div className={`grid gap-3 ${best.coverPhotoId ? "sm:grid-cols-[140px_minmax(0,1fr)]" : ""}`}>
            {best.coverPhotoId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl(best.projectId, best.coverPhotoId)} alt="" className="aspect-square w-full max-w-[140px] rounded-[12px] object-cover" />
            )}
            <div className="grid content-start gap-1.5">
              <p className="m-0 flex items-center gap-2 fs-13 text-[var(--ink-muted)]">
                <BrandMark brand={best.platform} size={16} tooSmall="hide" /> {PLATFORM_NAMES[best.platform]} · {postDay(best.publishedAt)} · {best.projectName}
              </p>
              <p className="m-0 fs-15 leading-snug text-[var(--ink)]">
                <Link href={postHref(best.id)} transitionTypes={FORWARD} className="underline-offset-2 hover:underline">
                  “{best.title || best.projectName}”
                </Link>
              </p>
              <p className="m-0 text-sm text-stone-700">{resultsWords(best.results)}.</p>
              {best.vsUsual >= 1.3 && (
                <p className="m-0 text-sm text-stone-600">
                  That&apos;s about {best.vsUsual >= 1.9 && best.vsUsual < 2.2 ? "twice" : `${best.vsUsual} times`} the likes, comments, shares and saves of your
                  usual {PLATFORM_NAMES[best.platform]} post.
                </p>
              )}
              {best.url && (
                <a href={best.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 fs-13 text-[var(--ink-muted)] underline-offset-2 hover:underline">
                  See it on {PLATFORM_NAMES[best.platform]} <OpenIcon className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </section>
      )}

      {posts.length > 1 && (
        <section className="cc-card" aria-labelledby="r-each">
          <h2 id="r-each">Each post this month</h2>
          <p className="m-0 text-sm text-stone-600">
            The longer the bar, the more people liked, commented, shared or saved it. The dashed line is the middle of this month&apos;s posts ({results.usual.toLocaleString("en-US")}): half did better, half did worse.
          </p>
          <ul className="m-0 grid list-none gap-2 p-0">
            {posts.map((p) => (
              <li key={p.id} className="grid gap-1" title={`${PLATFORM_NAMES[p.platform]}, ${postDay(p.publishedAt)}: ${resultsWords(p.results)}`}>
                <div className="flex min-w-0 items-center gap-2 fs-13">
                  <BrandMark brand={p.platform} size={16} tooSmall="word" />
                  <Link href={postHref(p.id)} transitionTypes={FORWARD} className="min-w-0 truncate text-[var(--ink)] underline-offset-2 hover:underline">
                    {p.title || p.projectName}
                  </Link>
                  <span className="ml-auto shrink-0 tabular-nums text-[var(--ink-muted)]">
                    {postDay(p.publishedAt)} · <b className="font-semibold text-[var(--ink)]">{p.interactions.toLocaleString("en-US")}</b>
                  </span>
                </div>
                <div className="relative h-2.5 rounded-full bg-[var(--line)]">
                  <div
                    className={`h-full rounded-full ${p.id === best?.id ? "bg-[var(--comp-strong)]" : "bg-[var(--comp)]"}`}
                    style={{ width: `${Math.max(2, (p.interactions / top) * 100)}%` }}
                  />
                  <div aria-hidden className="absolute -top-1 -bottom-1 border-l-2 border-dashed border-[var(--ink)] opacity-50" style={{ left: `${(results.usual / top) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="cc-card" aria-labelledby="r-works">
        <h2 id="r-works">What works for you</h2>
        {results.findings.length ? (
          <>
            <ul className="m-0 grid list-none gap-3 p-0">
              {results.findings.map((f) => (
                <li key={f.measure} className="grid gap-0.5">
                  <span className="fs-14.5 leading-snug text-[var(--ink)]">{f.text}</span>
                  <span className="text-sm text-stone-600">
                    <b className="font-semibold text-[var(--ink)]">Try:</b> {f.advice}
                  </span>
                </li>
              ))}
            </ul>
            <p className="m-0 fs-12.5 text-[var(--ink-muted)]">
              From your last {results.basedOn} posts with results (3 months). I only say something when the difference is clear and shows up in at least 3 posts, so a lucky post doesn&apos;t count. I also use this when writing your next posts and when picking Best time.
            </p>
          </>
        ) : (
          <p className="m-0 text-sm text-stone-600">
            Not enough posts yet to say for sure ({results.basedOn} with results). After about 6, I&apos;ll show what works best for you here, like the best time to post or how
            to open a caption.
          </p>
        )}
      </section>
    </>
  );
}

/** One writing number. The whole tile opens the number's own page (MetricView). */
function Stat({ metric, label, value, note }: { metric: WritingMetricId; label: string; value: string; note: string }) {
  return (
    <Link href={metricHref(metric)} transitionTypes={FORWARD} className="cc-card group !gap-1 no-underline transition-colors hover:border-[var(--ink)]">
      <span className="cc-mono flex items-center justify-between gap-1">
        {label}
        <ChevronLeftIcon className="h-3.5 w-3.5 shrink-0 rotate-180 transition-transform group-hover:translate-x-0.5" />
      </span>
      <span className="font-display fs-28 font-bold leading-none tracking-[-0.03em] text-[var(--ink)]">{value}</span>
      <span className="text-xs text-[var(--ink-muted)]">{note}</span>
    </Link>
  );
}

function Chips({ words, struck = false }: { words: { word: string; posts: number }[]; struck?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {words.map((w) => (
        <li
          key={w.word}
          className={`rounded-full border border-[var(--line)] bg-[var(--ground)] px-2.5 py-1 text-sm text-stone-800 ${struck ? "line-through decoration-stone-400" : ""}`}
          title={`In ${w.posts} ${w.posts === 1 ? "post" : "posts"}`}
        >
          {w.word}
          {w.posts > 1 && <span className="ml-1 text-xs text-stone-500">{w.posts}</span>}
        </li>
      ))}
    </ul>
  );
}
