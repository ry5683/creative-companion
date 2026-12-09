"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { companionReact, companionSay } from "@/lib/companion/store";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { CHANNEL_LABELS, PLATFORM_NAMES, STATUS_WORDS, type AccountView, type ScheduledPost } from "@/lib/social/accounts";
import { toLocalInput } from "@/lib/social/bestTime";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { RESULT_NAMES, type PostResults } from "@/lib/social/results";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";
import { useFeature } from "@/lib/useFeatures";
import { runFillWeek } from "@/lib/voiceAgent/fillWeekJob";
import { ChannelMark } from "./ChannelMark";
import { CalendarIcon, OpenIcon } from "./icons";
import { NotifyToggle } from "./NotifyToggle";
import { FORWARD } from "./PageMotion";
import { BrandMark } from "./platformIcons";
import { ReadyPostCard } from "./ReadyPostCard";
import { Button } from "./ui";

/**
 * The calendar (/calendar, Studio): what's going out and what went out,
 * as a list by day. Posts whose time came and that wait for the person
 * sit at the top ("Ready for you"): ones that ask first, with a preview and
 * Post it, and ones to post by hand, with their photos and words. A
 * notification opens the page on that post (?ready=<id>). Anything that
 * didn't go out comes next, with the reason in plain words and a way to
 * fix it. Every post can be moved, sent now or taken off before it goes.
 */

type Loaded = { posts: ScheduledPost[]; accounts: AccountView[]; at: number };

/** The answer, with when it came, so the page can say what's recent without reading the clock while drawing. */
const stamp = (r: Omit<Loaded, "at">): Loaded => ({ ...r, at: Date.now() });

/** "Today", "Tomorrow", "Wednesday, Dec 10". */
function dayName(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(at) - startOf(now)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return at.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/** "184 likes · 15 comments · 1,656 people reached": the numbers a platform gave, in words. */
function resultsLine(r: PostResults): string {
  return (Object.keys(RESULT_NAMES) as (keyof PostResults)[])
    .filter((k) => r[k] !== undefined)
    .map((k) => `${r[k]!.toLocaleString("en-US")} ${r[k] === 1 ? RESULT_NAMES[k].replace(/s$/, "").replace("people", "person") : RESULT_NAMES[k]}`)
    .join(" · ");
}

function byDay(posts: ScheduledPost[], at: (p: ScheduledPost) => string): [string, ScheduledPost[]][] {
  const groups = new Map<string, ScheduledPost[]>();
  for (const p of posts) {
    const day = dayName(at(p));
    groups.set(day, [...(groups.get(day) ?? []), p]);
  }
  return [...groups];
}

/** A new time to offer for a post: its own time, or an hour from now if that's sooner. */
function laterThan(p: ScheduledPost): string {
  return toLocalInput(new Date(Math.max(Date.parse(p.publishAt), Date.now() + 3_600_000)));
}

/** `embedded`: inside Shoots (its Planned part), so the page title is Shoots, not Calendar. */
export function CalendarView({ embedded = false }: { embedded?: boolean }) {
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has("autoPublish");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<{ id: string; when: string } | null>(null);
  /** The post a notification opened the page on. */
  const [focusId, setFocusId] = useState<string | null>(null);
  /** Bumped to read the calendar again, after he fills the week. */
  const [reads, setReads] = useState(0);
  const [filling, setFilling] = useState(false);
  const planning = useFeature("planReminders");

  const loadedOnce = loaded !== null;
  useEffect(() => {
    if (!focusId || !loadedOnce) return;
    document.getElementById(`ready-${focusId}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focusId, loadedOnce]);

  useEffect(() => {
    if (!plan || locked) return;
    let alive = true;
    const load = () =>
      api<Omit<Loaded, "at">>("/api/schedule")
        .then((r) => {
          if (!alive) return;
          setLoaded(stamp(r));
          // A notification opens the page on its post: /calendar?ready=<id>.
          setFocusId(new URLSearchParams(window.location.search).get("ready"));
        })
        .catch((cause) => alive && setError((cause as Error).message));
    void load();
    // Posts change state on their own as they go out.
    const every = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, [plan, locked, reads]);

  /** "Fill my week": he spreads your approved posts over the empty days ahead (lib/fillWeek.ts), on his board. */
  async function fillMyWeek() {
    setFilling(true);
    try {
      let said = "";
      await runFillWeek((line) => {
        said = line;
        companionSay(line, 5000);
      });
      if (said.startsWith("Planned")) companionReact("joy");
      setReads((n) => n + 1);
    } finally {
      setFilling(false);
    }
  }

  async function act(id: string, request: RequestInit, path = `/api/schedule/${id}`) {
    setBusy(id);
    setError(null);
    try {
      setLoaded(stamp(await api<Omit<Loaded, "at">>(path, request)));
      setMoving(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const header = embedded ? null : (
    <header className="grid gap-1">
      <p className="cc-mono m-0">{DIRECT_POSTING ? "Publish for you" : "Your posting plan"}</p>
      <h1 className="cc-h !m-0">Calendar</h1>
    </header>
  );

  if (locked) {
    return (
      <div className="cc-rise grid gap-4">
        {header}
        <section className="cc-card">
          <h2>
            {DIRECT_POSTING ? "Posts that go out on their own" : "Posts planned ahead"} <span className="cc-mono !ml-auto">Studio</span>
          </h2>
          {DIRECT_POSTING ? (
            <p className="m-0 text-sm text-stone-600">
              Connect Instagram, Facebook, Threads, LinkedIn, X and Bluesky once. Approve a post, pick a time, and it goes out by itself. Everything
              you&apos;ve scheduled is here, and anything that didn&apos;t go out says why and how to fix it.
            </p>
          ) : (
            <p className="m-0 text-sm text-stone-600">
              Approve a post, pick a time, or plan a whole week. When each post&apos;s time comes, you get a notification and an email, and the
              post waits here ready to share to the app with one tap.
            </p>
          )}
          <span>
            <Button variant="primary" onClick={() => askUpgrade({ plan: "studio", message: "Posting for you, on a calendar, comes with Studio." })}>
              Unlock Studio
            </Button>
          </span>
        </section>
      </div>
    );
  }

  const posts = loaded?.posts ?? [];
  const ready = posts.filter((p) => p.status === "waiting");
  const needsYou = posts.filter((p) => p.status === "failed");
  const ahead = posts.filter((p) => p.status === "scheduled" || p.status === "publishing");
  const since = (loaded?.at ?? 0) - 30 * 86_400_000;
  const out = posts
    .filter((p) => p.status === "published" && Date.parse(p.publishedAt ?? p.publishAt) > since)
    .sort((a, b) => (b.publishedAt ?? b.publishAt).localeCompare(a.publishedAt ?? a.publishAt));
  const connected = (loaded?.accounts ?? []).filter((a) => a.connected);

  const moveControls = (p: ScheduledPost) =>
    moving?.id === p.id && (
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="datetime-local"
          value={moving.when}
          min={toLocalInput(new Date())}
          onChange={(e) => setMoving({ id: p.id, when: e.target.value })}
          aria-label="New day and time"
          className="min-h-9 w-[15rem] max-w-full rounded-[10px] border border-[var(--field-edge)] bg-[var(--ground)] px-2 fs-14 text-[var(--ink)]"
        />
        <Button variant="quiet" onClick={() => setMoving(null)}>
          Cancel
        </Button>
        <Button variant="primary" disabled={busy === p.id || !moving.when} onClick={() => void act(p.id, jsonRequest("PATCH", { at: new Date(moving.when).toISOString() }))}>
          Save time
        </Button>
      </div>
    );

  const moveLater = (p: ScheduledPost) => setMoving({ id: p.id, when: laterThan(p) });

  const row = (p: ScheduledPost, when: string) => (
    <li key={p.id} className="grid gap-1.5 border-t border-[var(--line)] py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2 fs-13.5">
        <ChannelMark channel={p.platform} size={16} tooSmall="hide" />
        <span className="font-semibold text-[var(--ink)]">
          {new Date(when).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} · {CHANNEL_LABELS[p.platform]}
        </span>
        <span className={`cc-mono !fs-11 ${p.status === "failed" ? "!text-red-700" : ""}`}>{STATUS_WORDS[p.status]}</span>
        {p.status === "scheduled" && p.mode !== "auto" && <span className="cc-mono !fs-11">{p.mode === "ask" ? "Asks you first" : "You post it"}</span>}
        <Link href={`/projects/${p.projectId}`} transitionTypes={FORWARD} className="ml-auto truncate fs-13 text-[var(--ink-muted)] underline-offset-2 hover:underline">
          {p.projectName}
        </Link>
      </div>
      <p className="m-0 line-clamp-2 fs-14 leading-snug text-stone-700">
        {p.text || <em>Photos only</em>}
        {p.photos > 0 && <span className="text-[var(--ink-muted)]"> · {p.photos === 1 ? "1 photo" : `${p.photos} photos`}</span>}
      </p>
      {p.status === "failed" && p.error && <p className="m-0 fs-13 text-red-700">{p.error}</p>}
      {SHOW_ANALYTICS && p.status === "published" && p.results && <p className="m-0 fs-13 text-[var(--ink-muted)]">{resultsLine(p.results)}</p>}
      {p.status !== "published" && p.status !== "publishing" && p.status !== "canceled" && (
        <div className="flex flex-wrap items-center gap-1.5">
          {moving?.id === p.id ? (
            moveControls(p)
          ) : (
            <>
              {p.mode !== "hand" && (
                <Button
                  disabled={busy === p.id}
                  onClick={() => void act(p.id, jsonRequest("PATCH", p.mode === "ask" ? { action: "approve" } : { at: "now" }))}
                >
                  {p.status === "failed" ? "Try again now" : "Post now"}
                </Button>
              )}
              <Button variant="quiet" disabled={busy === p.id} onClick={() => moveLater(p)}>
                Change time
              </Button>
              <Button variant="quiet" disabled={busy === p.id} onClick={() => void act(p.id, { method: "DELETE" })}>
                {p.status === "failed" ? "Remove" : "Don't post"}
              </Button>
            </>
          )}
        </div>
      )}
      {p.url && (
        <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 fs-13 text-[var(--ink-muted)] underline-offset-2 hover:underline">
          See it on {CHANNEL_LABELS[p.platform]} <OpenIcon className="h-3.5 w-3.5" />
        </a>
      )}
    </li>
  );

  const days = (list: ScheduledPost[], at: (p: ScheduledPost) => string) =>
    byDay(list, at).map(([day, items]) => (
      <div key={day} className="grid gap-0">
        <h3 className="m-0 mt-2 fs-13 font-semibold uppercase tracking-wide text-[var(--ink-muted)]">{day}</h3>
        <ul className="m-0 list-none p-0">{items.map((p) => row(p, at(p)))}</ul>
      </div>
    ));

  return (
    <div className="cc-rise grid gap-4">
      {header}
      {loaded && !DIRECT_POSTING && (
        <p className="m-0 fs-13.5 text-stone-600">
          When a post&apos;s time comes, it waits here with a Post button that opens your phone&apos;s share sheet.
        </p>
      )}
      {loaded && DIRECT_POSTING && (
        <p className="m-0 flex flex-wrap items-center gap-2 fs-13.5 text-stone-600">
          {connected.length ? (
            <>
              Posting to
              {connected.map((a) => (
                <span key={a.platform} className="inline-flex items-center gap-1">
                  <BrandMark brand={a.platform} size={16} tooSmall="hide" row={connected.map((x) => x.platform)} />
                  {PLATFORM_NAMES[a.platform]}
                </span>
              ))}
              <Link href="/settings#accounts" className="underline">
                Change
              </Link>
            </>
          ) : (
            <>
              No accounts connected yet.{" "}
              <Link href="/settings#accounts" className="underline">
                Connect them in Settings
              </Link>
            </>
          )}
        </p>
      )}
      {loaded && planning && (
        <div className="cc-appear flex flex-wrap items-center gap-3">
          <Button disabled={filling} onClick={() => void fillMyWeek()}>
            {filling ? "Filling your week…" : "Fill my week"}
          </Button>
          <span className="fs-13 text-[var(--ink-muted)]">
            I&apos;ll put your approved posts on the empty days ahead, one a day at a good time.{" "}
            {DIRECT_POSTING ? "Each one checks with you before it goes out." : "You get a reminder when each one is ready to share."}
          </span>
        </div>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      {!loaded && !error && <p className="cc-sub">Opening the calendar…</p>}

      {ready.length > 0 && (
        <section id="ready" className="cc-card scroll-mt-20" aria-labelledby="ready-title">
          <h2 id="ready-title">{ready.length === 1 ? "1 post is ready for you" : `${ready.length} posts are ready for you`}</h2>
          <div className="grid gap-3">
            {ready.map((p) => (
              <div key={p.id} className="grid gap-2">
                <ReadyPostCard
                  post={p}
                  busy={busy === p.id}
                  highlighted={focusId === p.id}
                  onPost={(text) => void act(p.id, jsonRequest("PATCH", { action: "approve", text }))}
                  onPosted={() => void act(p.id, jsonRequest("PATCH", { action: "posted" }))}
                  onSkip={() => void act(p.id, { method: "DELETE" })}
                  onMove={() => moveLater(p)}
                />
                {moveControls(p)}
              </div>
            ))}
          </div>
        </section>
      )}
      {loaded && <NotifyToggle />}

      {needsYou.length > 0 && (
        <section className="cc-card !border-red-200">
          <h2>
            {needsYou.length === 1 ? "1 post didn't go out" : `${needsYou.length} posts didn't go out`}
          </h2>
          <ul className="m-0 list-none p-0">{needsYou.map((p) => row(p, p.publishAt))}</ul>
        </section>
      )}

      {loaded && (
        <section className="cc-card">
          <h2>
            <CalendarIcon /> Coming up
          </h2>
          {ahead.length ? (
            days(ahead, (p) => p.publishAt)
          ) : (
            <p className="m-0 text-sm text-stone-600">
              Nothing scheduled. Approve a post on a shoot and press <b>{DIRECT_POSTING ? "Schedule" : "Remind me"}</b> under its preview, or plan a
              week of posts on a shoot and put it on the calendar.
            </p>
          )}
        </section>
      )}

      {out.length > 0 && (
        <section className="cc-card">
          <h2>Posted in the last 30 days</h2>
          {days(out, (p) => p.publishedAt ?? p.publishAt)}
        </section>
      )}
      {loaded && <p className="m-0 fs-12.5 text-[var(--ink-muted)]">Times are in your time zone.{" "}
          {DIRECT_POSTING ? "Scheduled posts go out within a minute or two of their time." : "Each post comes to you within a minute or two of its time."}</p>}
    </div>
  );
}

