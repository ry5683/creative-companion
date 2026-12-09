"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, copyText, jsonRequest } from "@/lib/client";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { FRAME_RATIO, focusOf, frameOf } from "@/lib/postFrame";
import { uploadPostPhotos } from "@/lib/postPhotos";
import { CHANNEL_LABELS, STATUS_WORDS, isPlatform, type AccountView, type ScheduledPost } from "@/lib/social/accounts";
import { whenWords } from "@/lib/social/bestTime";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import type { Project, WeekChannel, WeekPost } from "@/lib/types";
import { CHANNEL_LIMIT, CHANNEL_NAMES, addDays, dayLabel, sortedPosts } from "@/lib/weekPlan";
import { ChannelMark } from "./ChannelMark";
import { CalendarIcon, CheckIcon, CopyIcon } from "./icons";
import { NotifyToggle } from "./NotifyToggle";
import { Button, GrowingTextarea, inputClass } from "./ui";
import type { WorkspaceActions } from "./Workspace";

/**
 * The week planner on the shoot page (Studio): one shoot becomes a week of
 * posts across the photographer's platforms. A strip shows the week at a
 * glance; below it, each day's posts with their time, angle, words and
 * photos.
 *
 * "Put my week on the calendar" hands every post to the Calendar
 * (/calendar), which keeps everything that's planned. When each post's
 * time comes:
 * - on a connected account, it asks first (a notification and an email
 *   with a preview; it goes out once the photographer presses Post it),
 *   or goes out on its own if they chose that;
 * - on TikTok, the blog, or an account that isn't connected (every post,
 *   while direct posting is off), the photographer gets the post on the
 *   Calendar with a Post button that opens the share sheet.
 * Each post here then shows where it is (planned, waiting, posted).
 */

/** Tomorrow in the photographer's own calendar, "YYYY-MM-DD". */
function tomorrow(): string {
  const now = new Date();
  const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return addDays(local, 1);
}

/** "19:00" -> "7:00 PM", as people read times in the US. */
function clock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** The moment a planned post goes out, in the photographer's own time zone. */
function postTime(startsOn: string, post: Pick<WeekPost, "day" | "time">): Date {
  const [y, m, d] = addDays(startsOn, post.day).split("-").map(Number);
  const [h, min] = post.time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min);
}

type Loaded = { posts: ScheduledPost[]; accounts: AccountView[] };

/** The calendar, with when it was read, so the page can tell what's still ahead without reading the clock while drawing. */
const stamped = (r: Loaded): Loaded & { at: number } => ({ posts: r.posts, accounts: r.accounts, at: Date.now() });

/** "Instagram, Bluesky and X". */
function list(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

/** Videos can't be cropped and posted as photos here; the week's photo posts use the photos. */
function isVideo(item: Project["photos"][number] | undefined): boolean {
  return !!item && (item.mediaKind === "video" || !!item.original?.mimeType?.startsWith("video/") || item.original?.mimeType === "application/mxf");
}

export function WeekPlanner({ project, actions }: { project: Project; actions: WorkspaceActions }) {
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has("weekPlanner");
  const [startsOn, setStartsOn] = useState(tomorrow);
  const [choosing, setChoosing] = useState(false);
  const week = project.weekPlan ?? null;
  const planning = actions.busy === "generate:week";
  /** What the Calendar holds for this week, and which accounts are connected. */
  const [calendar, setCalendar] = useState<{ posts: ScheduledPost[]; accounts: AccountView[]; at: number } | null>(null);
  const [askFirst, setAskFirst] = useState(true);
  const [sending, setSending] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const loadCalendar = useCallback(() => {
    if (!plan || locked) return;
    api<{ posts: ScheduledPost[]; accounts: AccountView[] }>("/api/schedule")
      .then((r) => setCalendar(stamped(r)))
      .catch(() => setCalendar(null));
  }, [plan, locked]);
  useEffect(loadCalendar, [loadCalendar, week?.generatedAt]);

  /** Each planned post's place on the Calendar, newest first, leaving out ones taken off. */
  const onCalendar = useMemo(() => {
    const map = new Map<string, ScheduledPost>();
    for (const p of calendar?.posts ?? []) {
      if (p.projectId !== project.id || !p.ref.startsWith("week:") || p.status === "canceled") continue;
      map.set(p.ref.slice(5), p);
    }
    return map;
  }, [calendar, project.id]);

  const makePlan = async () => {
    if (locked) {
      askUpgrade({ plan: "studio", message: "The week planner comes with Studio." });
      return;
    }
    const ok = await actions.run("generate:week", () =>
      api<{ project: Project }>(`/api/projects/${project.id}/week`, jsonRequest("POST", { startsOn })),
    );
    if (ok) {
      setChoosing(false);
      setSent(null);
    }
  };

  const change = (post: WeekPost, body: { caption?: string; done?: boolean }) =>
    actions.run("week:edit", async () => {
      const result = await api<{ project: Project }>(`/api/projects/${project.id}/week`, jsonRequest("PATCH", { postId: post.id, ...body }));
      // New words reach the Calendar too, while the post hasn't gone out.
      const placed = onCalendar.get(post.id);
      if (body.caption !== undefined && placed && (placed.status === "scheduled" || placed.status === "waiting" || placed.status === "failed")) {
        const r = await api<{ posts: ScheduledPost[]; accounts: AccountView[] }>(`/api/schedule/${placed.id}`, jsonRequest("PATCH", { text: body.caption }));
        setCalendar(stamped(r));
      }
      return result;
    });

  const startPicker = (
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-sm text-stone-700">
        Week starts
        <input type="date" className={`${inputClass.replace("w-full", "")} w-[11.5rem] max-w-full`} value={startsOn} min={addDays(tomorrow(), -1)} onChange={(e) => setStartsOn(e.target.value)} />
      </label>
      {week && (
        <Button variant="quiet" disabled={planning} onClick={() => setChoosing(false)}>
          Cancel
        </Button>
      )}
      <Button variant="primary" disabled={planning || actions.busy !== null || !startsOn} onClick={() => void makePlan()}>
        {planning ? "Planning your week…" : week ? "Plan it again" : "Plan my week"}
      </Button>
    </div>
  );

  if (!week) {
    return (
      <section className="cc-card cc-rise" aria-labelledby="week-planner-title" data-guide="week-planner">
        <h2 id="week-planner-title">
          Week planner
          {locked && <span className="cc-mono !ml-auto">Studio</span>}
        </h2>
        <p className="m-0 text-sm text-stone-600">
          Turn this shoot into a week of posts: a different angle and photo each day, spread across your platforms at good times to post. Then put
          it on your calendar, and I&apos;ll {DIRECT_POSTING ? "check with you before each one goes out" : "let you know when each one is ready to post"}.
        </p>
        {startPicker}
      </section>
    );
  }

  const posts = sortedPosts(week);
  const known = new Set(project.photos.map((p) => p.id));
  const connected = new Set((calendar?.accounts ?? []).filter((a) => a.connected && a.status === "ok").map((a) => a.platform));
  // With direct posting off, every post comes back to the person, ready to share.
  const auto = (c: WeekChannel) => DIRECT_POSTING && isPlatform(c) && connected.has(c);
  // Read against when the calendar was last loaded, so drawing never reads the clock.
  const upcoming = posts.filter((p) => postTime(week.startsOn, p).getTime() > (calendar?.at ?? 0) - 60_000);
  const byHand = [...new Set(upcoming.filter((p) => !auto(p.channel)).map((p) => p.channel))];
  const byApp = [...new Set(upcoming.filter((p) => auto(p.channel)).map((p) => p.channel))];
  const unconnected = DIRECT_POSTING ? byHand.filter(isPlatform) : [];
  const scheduled = posts.filter((p) => onCalendar.has(p.id)).length;
  const done = posts.filter((p) => onCalendar.get(p.id)?.status === "published" || (!onCalendar.has(p.id) && p.done)).length;

  const putOnCalendar = async () => {
    setSending("Getting the photos ready…");
    setSendError(null);
    setSent(null);
    try {
      const ratio = FRAME_RATIO[frameOf(project.carousel)];
      const items = [];
      for (const [i, post] of upcoming.entries()) {
        setSending(`Getting the photos ready… ${i + 1} of ${upcoming.length}`);
        const photos = post.photoIds
          .filter((id) => known.has(id) && !isVideo(project.photos.find((p) => p.id === id)))
          .map((id) => ({ url: `/api/projects/${project.id}/photos/${id}`, focus: focusOf(project.carousel, id) }));
        // Platforms get the post's own crop; for TikTok and the blog, the whole photo, to crop there.
        const keys = await uploadPostPhotos(project.id, photos, isPlatform(post.channel) ? ratio : null);
        items.push({ weekPostId: post.id, at: postTime(week.startsOn, post).toISOString(), photos: keys.map((key) => ({ key })) });
      }
      setSending("Putting it on your calendar…");
      const result = await api<{ posts: ScheduledPost[]; accounts: AccountView[]; skipped: number }>(
        "/api/schedule/week",
        jsonRequest("POST", { projectId: project.id, ask: askFirst, tz: new Date().getTimezoneOffset(), posts: items }),
      );
      setCalendar(stamped(result));
      const placed = items.length - result.skipped;
      setSent(
        `${placed === 1 ? "1 post is" : `${placed} posts are`} on your calendar.` +
          (askFirst && byApp.length ? " I'll check with you before each one goes out." : "") +
          (byHand.length
            ? DIRECT_POSTING
              ? ` For ${list(byHand.map((c) => CHANNEL_LABELS[c]))}, I'll send you the photos and words when it's time.`
              : " I'll let you know when each one is ready to post."
            : ""),
      );
    } catch (cause) {
      setSendError((cause as Error).message);
    } finally {
      setSending(null);
    }
  };

  return (
    <section className="cc-card cc-rise" aria-labelledby="week-planner-title" data-guide="week-planner">
      <h2 id="week-planner-title">
        Your week
        <span className="cc-mono !ml-auto">
          {done} of {posts.length} posted
        </span>
      </h2>

      {/* The week at a glance: one column a day, a mark for each post. */}
      <ol className="grid grid-cols-7 gap-1" aria-label="The week at a glance">
        {Array.from({ length: 7 }, (_, day) => {
          const today = posts.filter((p) => p.day === day);
          return (
            <li key={day} className="grid min-w-0 content-start justify-items-center gap-1 rounded-lg bg-[var(--ground)] px-0.5 py-2 text-center">
              <span className="cc-mono truncate fs-11">{dayLabel(week.startsOn, day).split(",")[0]}</span>
              <span className="flex flex-wrap justify-center gap-1">
                {today.map((p) => (
                  <a
                    key={p.id}
                    href={`#week-${p.id}`}
                    title={`${CHANNEL_NAMES[p.channel]}, ${clock(p.time)}`}
                    aria-label={`${CHANNEL_NAMES[p.channel]}, ${clock(p.time)}`}
                    className={onCalendar.get(p.id)?.status === "published" || p.done ? "opacity-40" : ""}
                  >
                    <ChannelMark channel={p.channel} size={16} />
                  </a>
                ))}
              </span>
            </li>
          );
        })}
      </ol>

      <ol className="grid gap-4">
        {Array.from({ length: 7 }, (_, day) => {
          const today = posts.filter((p) => p.day === day);
          if (today.length === 0) return null;
          return (
            <li key={day} className="grid gap-2">
              <h3 className="m-0 text-sm font-semibold text-stone-900">{dayLabel(week.startsOn, day)}</h3>
              <ul className="grid gap-2 lg:grid-cols-2">
                {today.map((post) => (
                  <WeekPostRow
                    key={post.id}
                    post={post}
                    placed={onCalendar.get(post.id) ?? null}
                    projectId={project.id}
                    photoIds={post.photoIds.filter((id) => known.has(id))}
                    busy={actions.busy !== null}
                    onChange={(body) => void change(post, body)}
                  />
                ))}
              </ul>
            </li>
          );
        })}
      </ol>

      {/* The Calendar takes it from here: what happens when each post's time comes. */}
      {!choosing && calendar && upcoming.length > 0 && (
        <div className="grid gap-2 rounded-[14px] border border-[var(--line)] p-3">
          <p className="m-0 flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
            <CalendarIcon /> {scheduled ? "On your calendar" : "When each post's time comes"}
            <Link href="/shoots#planned" className="ml-auto fs-13 font-medium text-[var(--ink-muted)] underline-offset-2 hover:underline">
              Calendar
            </Link>
          </p>
          {byApp.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`For ${list(byApp.map((c) => CHANNEL_LABELS[c]))}`}>
              {(
                [
                  [true, "Ask me first"],
                  [false, "Post on its own"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={askFirst === value}
                  onClick={() => setAskFirst(value)}
                  className={`min-h-9 rounded-full border px-3 fs-13 ${askFirst === value ? "border-[var(--ink)] shadow-[inset_0_0_0_1px_var(--ink)]" : "border-[var(--line)]"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <p className="m-0 fs-13 leading-snug text-stone-600">
            {byApp.length > 0 &&
              (askFirst
                ? `${list(byApp.map((c) => CHANNEL_LABELS[c]))}: you get a notification and an email with a preview, and it goes out when you press Post it. `
                : `${list(byApp.map((c) => CHANNEL_LABELS[c]))}: it goes out on its own at its time. `)}
            {byHand.length > 0 &&
              (DIRECT_POSTING
                ? `${list(byHand.map((c) => CHANNEL_LABELS[c]))}: you get the photos and words, ready to post yourself. `
                : "When each post's time comes, you get a notification and an email, and the post waits on the Calendar with a Post button that opens your phone's share sheet. ")}
            {unconnected.length > 0 && (
              <>
                <Link href="/settings#accounts" className="underline">
                  Connect {list(unconnected.map((c) => CHANNEL_LABELS[c]))}
                </Link>{" "}
                and I can post there for you.
              </>
            )}
          </p>
          {sendError && (
            <p role="alert" className="m-0 fs-13 text-red-700">
              {sendError}
            </p>
          )}
          {sent && (
            <p role="status" className="m-0 fs-13 text-emerald-800">
              {sent}{" "}
              <Link href="/shoots#planned" className="underline">
                See the calendar
              </Link>
            </p>
          )}
          {sent && <NotifyToggle compact />}
          <span>
            <Button variant="primary" disabled={!!sending || actions.busy !== null} onClick={() => void putOnCalendar()}>
              {sending ?? (scheduled ? "Update my calendar" : "Put my week on the calendar")}
            </Button>
          </span>
        </div>
      )}
      {!choosing && calendar && upcoming.length === 0 && (
        <p className="m-0 fs-13 text-stone-600">This week has passed. Plan it again from a new day to keep posting from this shoot.</p>
      )}

      {choosing ? (
        startPicker
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="quiet" disabled={actions.busy !== null || !!sending} onClick={() => setChoosing(true)}>
            Plan it again
          </Button>
        </div>
      )}
      {choosing && scheduled > 0 && (
        <p className="m-0 fs-13 text-stone-600">Planning it again takes this week&apos;s posts off your calendar. You can put the new week on it after.</p>
      )}
    </section>
  );
}

/** Where a planned post is, in words: "Asks you first · Tue 11:00 AM", "Waiting for you", "Posted". */
function placeWords(placed: ScheduledPost): string {
  if (placed.status === "scheduled") return `${placed.mode === "ask" ? "Asks you first" : placed.mode === "hand" ? "You post it" : "Posts on its own"} · ${whenWords(placed.publishAt)}`;
  if (placed.status === "waiting") return placed.mode === "hand" ? "Ready for you to post" : "Waiting for your OK";
  return STATUS_WORDS[placed.status];
}

/** One planned post: when and where, its angle, its words (editable), its photos, and where it is on the Calendar. */
function WeekPostRow({
  post,
  placed,
  projectId,
  photoIds,
  busy,
  onChange,
}: {
  post: WeekPost;
  /** Its place on the Calendar, once it's there. */
  placed: ScheduledPost | null;
  projectId: string;
  photoIds: string[];
  busy: boolean;
  onChange: (body: { caption?: string; done?: boolean }) => void;
}) {
  const [text, setText] = useState(post.caption);
  const [copied, setCopied] = useState(false);
  const limit = CHANNEL_LIMIT[post.channel];
  const finished = placed ? placed.status === "published" : !!post.done;
  const editable = !placed || placed.status === "scheduled" || placed.status === "waiting" || placed.status === "failed";
  return (
    <li id={`week-${post.id}`} className={`grid gap-2 rounded-xl border border-[var(--line)] p-3 ${finished ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <ChannelMark channel={post.channel} size={16} tooSmall="hide" />
        <b className="font-medium text-stone-900">{CHANNEL_NAMES[post.channel]}</b>
        <span className="cc-mono">{clock(post.time)}</span>
        {post.angle && <span className="text-stone-600">· {post.angle}</span>}
      </div>
      {photoIds.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto" aria-label="Photos for this post">
          {photoIds.map((id, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={id}
              src={`/api/projects/${projectId}/photos/${id}?size=thumb`}
              alt={`Photo ${i + 1}`}
              loading="lazy"
              className="h-12 w-12 shrink-0 rounded-md object-cover"
            />
          ))}
        </div>
      )}
      <label className="grid gap-1">
        <span className="sr-only">Words for {CHANNEL_NAMES[post.channel]}</span>
        <GrowingTextarea
          className={`${inputClass} fs-15`}
          value={text}
          maxLength={limit}
          readOnly={!editable}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text !== post.caption && onChange({ caption: text })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="quiet"
          onClick={() =>
            void copyText(text)
              .then(() => setCopied(true))
              .catch(() => undefined)
          }
        >
          <CopyIcon /> {copied ? "Copied" : "Copy words"}
        </Button>
        {placed ? (
          placed.status === "waiting" ? (
            <Link href={`/shoots?ready=${placed.id}#ready`} className="fs-13 font-semibold text-[var(--ink)] underline underline-offset-2">
              {placeWords(placed)}
            </Link>
          ) : placed.status === "published" && placed.url ? (
            <a href={placed.url} target="_blank" rel="noreferrer" className="fs-13 text-[var(--ink-muted)] underline underline-offset-2">
              Posted · see it
            </a>
          ) : (
            <span className={`cc-mono !fs-11 ${placed.status === "failed" ? "!text-red-700" : ""}`}>{placeWords(placed)}</span>
          )
        ) : (
          <Button variant={post.done ? "quiet" : "secondary"} disabled={busy} aria-pressed={!!post.done} onClick={() => onChange({ done: !post.done })}>
            <CheckIcon className="h-4 w-4" /> {post.done ? "Posted" : "Mark posted"}
          </Button>
        )}
        {text.length > limit * 0.9 && (
          <span className="cc-mono">
            {text.length} / {limit}
          </span>
        )}
      </div>
    </li>
  );
}
