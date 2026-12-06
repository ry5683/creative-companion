"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { MINUTES_BY_HAND, REPORT_KIND_NAMES, monthName, shiftMonth, type MonthlyReport, type ReportKind } from "@/lib/monthlyReport";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { KindIcon } from "./ApprovedView";
import { CheckIcon, ChevronLeftIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { Button } from "./ui";

/**
 * The monthly report page (/report, Studio): a month of the photographer's
 * work in the app, read back to them. How many posts went out and how many
 * were right the first time, about how much writing time that saved, the
 * words that kept landing and the ones they changed, what they asked to
 * change most, the tones they liked, and what the companion learned. One
 * report per voice: their own, or each client's. Built from what they did,
 * with no AI call (lib/monthlyReport.ts).
 */

type Voice = { id: string; name: string; client: boolean };
type Loaded = { report: MonthlyReport; voices: Voice[] };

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
      {report && <Report report={report} />}
    </div>
  );
}

function Report({ report }: { report: MonthlyReport }) {
  const { approved } = report;
  if (approved.total === 0 && report.shoots === 0) {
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

  return (
    <>
      {/* The month in one breath. */}
      <p className="m-0 text-[15px] leading-relaxed text-stone-800">
        You approved <b>{approved.total}</b> {approved.total === 1 ? "post" : "posts"} from <b>{report.shoots}</b>{" "}
        {report.shoots === 1 ? "new shoot" : "new shoots"}
        {approved.total > 0 && (
          <>
            , and <b>{report.firstTry}</b> of them went out as I first wrote them
          </>
        )}
        . {compared(approved.total, report.before.approved)}
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Posts approved" value={String(approved.total)} note={kinds.map((k) => `${approved[k]} ${REPORT_KIND_NAMES[k][approved[k] === 1 ? 0 : 1]}`).join(", ") || "None yet"} />
        <Stat label="Right the first time" value={approved.total ? `${share}%` : "–"} note={`${report.firstTry} with no edits or rewrites`} />
        <Stat
          label="Writing time saved"
          value={report.minutesSaved >= 60 ? `${Math.round(report.minutesSaved / 30) / 2} h` : `${report.minutesSaved} min`}
          note={`An estimate: ${MINUTES_BY_HAND.social} min a caption, ${MINUTES_BY_HAND.tiktok} a TikTok, ${MINUTES_BY_HAND.blog} a blog post.`}
        />
        <Stat label="Rewrites asked for" value={String(report.rewrites)} note={`${report.edited} approved after your own edits`} />
      </div>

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
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="cc-card !gap-1">
      <p className="cc-mono m-0">{label}</p>
      <p className="m-0 font-display text-[28px] font-bold leading-none tracking-[-0.03em] text-[var(--ink)]">{value}</p>
      <p className="m-0 text-xs text-stone-500">{note}</p>
    </div>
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
