"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client";
import { useProfile } from "@/lib/companion/store";
import type { ApprovedPost } from "@/lib/approved";
import type { ProjectSummary } from "@/lib/types";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";
import { KIND_LABEL, useApproved } from "./ApprovedView";
import { FolderIcon, PlusIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { ShootQueue, photoUrl, reviewMinutes } from "./ShootQueue";
import { TeachVoice } from "./TeachVoice";
import type { VoiceConfidence } from "@/lib/voiceConfidence";
import { HomeAnalytics } from "./HomeAnalytics";
import { ThrowbackCard } from "./ThrowbackCard";
import { ReadyForYes } from "./ReadyForYes";
import { ShootCommands } from "./ProjectList";
import type { ShootGroups } from "@/lib/shootGroups";
import { buttonClass } from "./ui";
import { reduceMotion } from "@/lib/access";

/**
 * The top of Home: a greeting with the way in (the first shoot waiting),
 * every shoot waiting for you, then this week, recent approvals, how your
 * voice is coming along, and where shoots come from. Home is also the
 * review list: there is no separate Review page.
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const noSubscription = () => () => {};
/** The current hour since the epoch, read in the browser only (null while prerendering). */
function useHourNow(): number | null {
  return useSyncExternalStore(noSubscription, () => Math.floor(Date.now() / HOUR), () => null);
}

function greeting(hour: number): string {
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function whenLabel(iso: string, now: number): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const age = now - at.getTime();
  if (age < DAY && at.getDate() === new Date(now).getDate()) return `Today, ${time}`;
  if (age < WEEK) return `${at.toLocaleDateString([], { weekday: "long" })}, ${time}`;
  return at.toLocaleDateString([], { month: "short", day: "numeric" });
}

type Voice = { said: { text: string; at: string }[] };
type Learning = { preferences: { status: string }[]; confidence?: VoiceConfidence };
type Studio = { voice: { samples: { text: string }[] } };

/**
 * Home, as in the prototype: the day and what's waiting, a greeting, the way
 * in (the first shoot waiting) beside a fan of its photos, then cards for
 * what's waiting, this week, what you approved lately, how your voice is
 * coming along, and where shoots come from.
 */
export function HomeSummary() {
  const hourNow = useHourNow();
  const now = hourNow === null ? null : hourNow * HOUR;
  const hello = now === null ? "Welcome back" : greeting(new Date(now).getHours());
  const profile = useProfile();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [voice, setVoice] = useState<Voice | null>(null);
  const [habits, setHabits] = useState<number | null>(null);
  /** How well he knows your voice (lib/voiceConfidence): the card stops asking you to teach once he does. */
  const [confidence, setConfidence] = useState<VoiceConfidence | null>(null);
  const [posted, setPosted] = useState<number | null>(null);
  const approved = useApproved();
  const [replies, setReplies] = useState<{ waiting: number; leads: number } | null>(null);
  /** Planned posts whose time came, waiting for the person (Calendar's "Ready for you"). */
  const [readyPosts, setReadyPosts] = useState<{ waiting: number; first: string | null } | null>(null);

  const loadProjects = () => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((r) => setProjects(r.projects))
      .catch(() => setProjects((now) => now ?? []));
  };
  useEffect(loadProjects, []);
  // While he writes an export's posts (lib/exportDrafts.ts), look again now and then so its card arrives by itself.
  const writing = projects?.some((p) => p.writing) ?? false;
  useEffect(() => {
    if (!writing) return;
    const timer = setInterval(loadProjects, 15_000);
    return () => clearInterval(timer);
  }, [writing]);

  const loadVoice = () => {
    api<Voice>("/api/creators/studio/voice")
      .then(setVoice)
      .catch(() => setVoice(null));
    api<Learning>("/api/creators/studio/learning")
      .then((r) => {
        setHabits(r.preferences.filter((p) => p.status === "active").length);
        setConfidence(r.confidence ?? null);
      })
      .catch(() => setHabits(null));
    api<Studio>("/api/studio")
      .then((r) => setPosted(r.voice.samples.filter((s) => s.text.trim()).length))
      .catch(() => setPosted(null));
  };
  useEffect(loadVoice, []);
  useEffect(() => {
    // Comments and messages waiting on an answer (Studio's Replies); nothing shows when there are none.
    if (DIRECT_POSTING) {
      api<{ waiting: number; leads: number }>("/api/replies/waiting")
        .then(setReplies)
        .catch(() => setReplies(null));
    }
    api<{ waiting: number; first: string | null }>("/api/schedule/waiting")
      .then(setReadyPosts)
      .catch(() => setReadyPosts(null));
  }, []);

  const ready = projects?.filter((p) => p.stage === "drafts") ?? [];
  const first = ready[0];
  /** A shoot with no posts yet, mentioned when nothing is ready to check. */
  const toStart = projects?.find((p) => p.stage === "start");
  const posts: ApprovedPost[] = Array.isArray(approved) ? approved : [];
  const thisWeek = now === null ? 0 : posts.filter((p) => now + HOUR - Date.parse(p.at) < WEEK).length;
  const fan = (first?.photoIds ?? []).slice(0, 3).map((id) => photoUrl(first!.id, id));
  // Several approved posts can share a photo: each one is fanned out once.
  const fromPosts = [...new Set(posts.filter((p) => p.photoId).map((p) => photoUrl(p.projectId, p.photoId!)))].slice(0, 3);
  const fanShown = fan.length > 0 ? fan : fromPosts;
  const day = now === null ? "" : new Date(now).toLocaleDateString([], { weekday: "long" });
  const name = profile.name?.trim();
  const latest = voice?.said.at(-1)?.text;
  /** Samples are posts you pasted plus things you told me; null until both have loaded. */
  const samples = voice && posted !== null ? voice.said.length + posted : null;

  return (
    <div className="grid gap-6 sm:gap-8">
      <section className="grid items-center gap-6 min-[761px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div>
          <span className="cc-mono">
            {day ? `${day} · ` : ""}
            {projects === null ? "Checking" : statusLine(ready.length, projects.filter((p) => p.stage === "start").length)}
          </span>
          <h1 className="cc-h !mb-2">
            {hello}
            {name ? `, ${name}` : ""}.
          </h1>
          <p className="cc-sub mb-[18px]">
            {projects === null
              ? "Checking what's new…"
              : first
                ? `${ready.length === 1 ? "One shoot is" : `${ready.length} shoots are`} ready for you. ${first.name} first? About ${reviewMinutes(first)} ${reviewMinutes(first) === 1 ? "minute" : "minutes"}.`
                : toStart
                  ? `Nothing to check yet. ${toStart.name} is waiting for its posts to be written.`
                  : "You're all caught up. New shoots show up here when you export from Lightroom or Resolve."}
          </p>
          {readyPosts && readyPosts.waiting > 0 && (
            <p className="-mt-2 mb-[18px] fs-14.5">
              <Link
                href={readyPosts.waiting === 1 && readyPosts.first ? `/calendar?ready=${readyPosts.first}#ready` : "/calendar#ready"}
                transitionTypes={FORWARD}
                className="font-semibold text-[var(--ink)] underline underline-offset-2"
              >
                {readyPosts.waiting === 1 ? "A planned post is ready for you" : `${readyPosts.waiting} planned posts are ready for you`}
              </Link>
              .
            </p>
          )}
          {replies && replies.waiting > 0 && (
            <p className="-mt-2 mb-[18px] fs-14.5">
              <Link href="/replies" transitionTypes={FORWARD} className="font-semibold text-[var(--ink)] underline underline-offset-2">
                {replies.leads > 0
                  ? `${replies.leads === 1 ? "1 person is" : `${replies.leads} people are`} asking to book or buy`
                  : `${replies.waiting === 1 ? "1 reply is" : `${replies.waiting} replies are`} ready to send`}
              </Link>
              {replies.leads > 0 && replies.waiting > replies.leads ? `, and ${replies.waiting - replies.leads} more to answer.` : "."}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {first ? (
              <>
                <Link href={`/projects/${first.id}`} transitionTypes={FORWARD} className={buttonClass("primary", "lg")}>
                  Review {first.name}
                </Link>
                <Link href="/new" transitionTypes={FORWARD} data-guide="new-shoot" className={buttonClass("secondary", "lg")}>
                  <PlusIcon />
                  New shoot
                </Link>
              </>
            ) : (
              <>
                <Link href="/new" transitionTypes={FORWARD} data-guide="new-shoot" className={buttonClass("primary", "lg")}>
                  <PlusIcon />
                  New shoot
                </Link>
                <Link href="/approved" transitionTypes={FORWARD} className={buttonClass("secondary", "lg")}>
                  See what you approved
                </Link>
              </>
            )}
            {/* Beside New shoot, so it's plain from the start that shoots can be sorted into your own groups. */}
            {projects && projects.length > 0 && (
              <Link href="/shoots" transitionTypes={FORWARD} data-guide="organize-shoots" className={buttonClass("secondary", "lg")}>
                <FolderIcon />
                Organize shoots
              </Link>
            )}
          </div>
        </div>
        {/* On phones the fan is left out when shoots are waiting: their rows show the photos, and the list starts higher. */}
        {fanShown.length > 0 && (
          <div aria-hidden className={`cc-fan max-[760px]:order-first ${first ? "max-[560px]:hidden" : ""}`}>
            {fanShown.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt="" decoding="async" />
            ))}
          </div>
        )}
      </section>

      {/* Exports he handled start to finish: approve all, or look first (lib/exportReady.ts). */}
      <ReadyForYes projects={projects} onChanged={loadProjects} />
      <ShootQueue projects={projects} />
      <ShootCommands projects={projects} />

      <div className="grid gap-4 min-[761px]:grid-cols-2">
        {/* Only on a slow week: a past shoot to share again (lib/throwback.ts). */}
        <ThrowbackCard />
        <section className="cc-card" aria-labelledby="home-week">
          <h2 id="home-week">This week</h2>
          {/* Each number opens its own place: what you approved, the shoots waiting (or the one waiting), every shoot. */}
          <div className="cc-stats">
            <Link href="/approved" transitionTypes={FORWARD} className="cc-stat-link">
              <b>{approved === null ? "–" : thisWeek}</b>
              <span>{thisWeek === 1 ? "post approved" : "posts approved"}</span>
            </Link>
            {ready.length > 0 ? (
              <Link
                href={ready.length === 1 ? `/projects/${ready[0].id}` : "/#waiting"}
                transitionTypes={ready.length === 1 ? FORWARD : undefined}
                className="cc-stat-link"
                onClick={(event) => {
                  // The list is just above on this page: glide to it instead of jumping.
                  if (ready.length === 1) return;
                  const list = document.getElementById("waiting");
                  if (!list) return;
                  event.preventDefault();
                  list.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
                  history.replaceState(null, "", "#waiting");
                }}
              >
                <b>{ready.length}</b>
                <span>{ready.length === 1 ? "shoot to review" : "shoots to review"}</span>
              </Link>
            ) : (
              <Link href="/shoots" transitionTypes={FORWARD} className="cc-stat-link">
                <b>{projects === null ? "–" : 0}</b>
                <span>shoots to review</span>
              </Link>
            )}
            <Link href="/shoots" transitionTypes={FORWARD} className="cc-stat-link">
              <b>{projects === null ? "–" : projects.length}</b>
              <span>{projects?.length === 1 ? "shoot in all" : "shoots in all"}</span>
            </Link>
          </div>
        </section>

        <section className="cc-card" aria-labelledby="home-approved">
          <h2 id="home-approved">
            Recently approved
            <Link href="/approved" transitionTypes={FORWARD}>
              All
            </Link>
          </h2>
          {posts.length === 0 && <p className="cc-hint m-0">Nothing yet. Posts you approve show up here.</p>}
          {posts.slice(0, 3).map((post) => (
            <div key={post.id} className="cc-hrow">
              {post.photoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoUrl(post.projectId, post.photoId)} alt="" decoding="async" />
              ) : (
                <span className="cc-hrow-blank" />
              )}
              <div>
                <b>{post.title || "Untitled"}</b>
                <small>
                  {post.projectName} · {KIND_LABEL[post.kind]}
                  {now !== null ? ` · ${whenLabel(post.at, now)}` : ""}
                </small>
              </div>
              <Link href={`/projects/${post.projectId}`} transitionTypes={FORWARD} className={buttonClass("quiet")}>
                Open
              </Link>
            </div>
          ))}
        </section>

        <section className="cc-card" aria-labelledby="home-voice">
          <h2 id="home-voice">
            {confidence?.level === "knows" ? "Your voice" : "Learning your voice"}
            <Link href="/learning" transitionTypes={FORWARD}>
              {confidence?.level === "new" ? "Teach me" : "See what I've learned"}
            </Link>
          </h2>
          {/* What he knows and where it came from. He learns from what you already do, so there's nothing here to do. */}
          <p key={confidence?.level ?? "loading"} className="cc-appear m-0">
            {confidence ? confidence.line : latest ? `“${latest}”` : "\u00a0"}
          </p>
          {/* Each number opens Teach me at its own list. */}
          <div className="cc-stats !grid-cols-2">
            {confidence && confidence.recent.approved > 0 ? (
              <Link href="/learning#lately" transitionTypes={FORWARD} className="cc-stat-link">
                <b>
                  {confidence.recent.asWritten}/{confidence.recent.approved}
                </b>
                <span>approved as written lately</span>
              </Link>
            ) : (
              <Link href="/learning#samples" transitionTypes={FORWARD} className="cc-stat-link">
                <b>{samples ?? "–"}</b>
                <span>{samples === 1 ? "sample" : "samples"}</span>
              </Link>
            )}
            <Link href="/learning#habits" transitionTypes={FORWARD} className="cc-stat-link">
              <b>{habits ?? "–"}</b>
              <span>{habits === 1 ? "habit" : "habits"}</span>
            </Link>
          </div>
          {/* Only until he has something to go on: after that, approving and editing teach him. */}
          {confidence?.level === "new" && (
            <div className="cc-appear">
              <TeachVoice label="Talk to me" onTaught={loadVoice} />
            </div>
          )}
        </section>

        <YourShoots projects={projects} />

        {DIRECT_POSTING && SHOW_ANALYTICS && <HomeAnalytics />}
      </div>
    </div>
  );
}

/**
 * The small line above the greeting. A bare "0 waiting" read like an error
 * or a count of nothing, so it says what state things are in instead:
 * shoots with drafts to approve, else shoots still being written, else
 * caught up.
 */
export function statusLine(toApprove: number, inProgress: number): string {
  if (toApprove > 0) return `${toApprove} to review`;
  if (inProgress > 0) return `${inProgress} in progress`;
  return "All caught up";
}

/**
 * Your shoots, on Home: how many, the groups you sorted them into (each
 * opens Your shoots at that group), and the way to all of them.
 */
function YourShoots({ projects }: { projects: ProjectSummary[] | null }) {
  const [groups, setGroups] = useState<ShootGroups | null>(null);
  useEffect(() => {
    api<ShootGroups>("/api/shoots/groups")
      .then(setGroups)
      .catch(() => setGroups(null));
  }, []);
  const ids = new Set(projects?.map((p) => p.id) ?? []);
  const countOf = (group: string) => Object.entries(groups?.of ?? {}).filter(([shoot, g]) => g === group && ids.has(shoot)).length;
  return (
    <section className="cc-card" aria-labelledby="home-shoots" data-guide="home-shoots">
      <h2 id="home-shoots">
        Your shoots
        <Link href="/shoots" transitionTypes={FORWARD}>
          All
        </Link>
      </h2>
      <p className="m-0">
        {projects === null
          ? "Loading…"
          : projects.length === 0
            ? "No shoots yet. Start one with New shoot."
            : groups && groups.groups.length > 0
              ? `${projects.length === 1 ? "1 shoot" : `${projects.length} shoots`}, sorted into your groups.`
              : `${projects.length === 1 ? "1 shoot" : `${projects.length} shoots`}. Sort them into groups, like Weddings or Portraits.`}
      </p>
      {groups && groups.groups.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {groups.groups.map((g) => (
            <li key={g.id}>
              <Link href={`/shoots#group-${g.id}`} transitionTypes={FORWARD} className="cc-chip-link">
                {g.name}
                <span className="cc-mono !fs-11">{countOf(g.id)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Link href="/shoots" transitionTypes={FORWARD} className={buttonClass("secondary")}>
          {groups && groups.groups.length > 0 ? "Open your shoots" : "Organize your shoots"}
        </Link>
      </div>
    </section>
  );
}
