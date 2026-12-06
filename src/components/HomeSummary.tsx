"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client";
import { useProfile } from "@/lib/companion/store";
import type { ApprovedPost } from "@/lib/approved";
import type { ProjectSummary } from "@/lib/types";
import { KIND_LABEL, useApproved } from "./ApprovedView";
import { PlusIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { TeachVoice } from "./TeachVoice";
import { buttonClass } from "./ui";

/**
 * The top of Home: a greeting, the shoots waiting for review, this week,
 * recent approvals, how your voice is coming along, and where shoots come
 * from. Exports the photo address and shoot label helpers that Review reuses.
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

/** About how long a shoot takes to review: a minute a draft, at least one. */
export function reviewMinutes(project: ProjectSummary): number {
  return Math.max(1, project.waitingCount ?? project.draftCount);
}

export function photoUrl(projectId: string, photoId: string) {
  return `/api/projects/${projectId}/photos/${photoId}?size=thumb`;
}

/** "4 photos · 3 drafts · about 3 min" */
export function shootMeta(project: ProjectSummary): string {
  const drafts = project.waitingCount ?? project.draftCount;
  return [
    `${project.photoCount} ${project.photoCount === 1 ? "photo" : "photos"}`,
    `${drafts} ${drafts === 1 ? "draft" : "drafts"}`,
    `about ${reviewMinutes(project)} min`,
  ].join(" · ");
}

export function whenLabel(iso: string, now: number): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const age = now - at.getTime();
  if (age < DAY && at.getDate() === new Date(now).getDate()) return `Today, ${time}`;
  if (age < WEEK) return `${at.toLocaleDateString([], { weekday: "long" })}, ${time}`;
  return at.toLocaleDateString([], { month: "short", day: "numeric" });
}

type Voice = { tones: { id: string; name: string; status: string }[]; said: { text: string; at: string }[] };
type Learning = { preferences: { status: string }[] };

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
  const approved = useApproved();

  useEffect(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((r) => setProjects(r.projects))
      .catch(() => setProjects([]));
  }, []);

  const loadVoice = () => {
    api<Voice>("/api/creators/studio/voice")
      .then(setVoice)
      .catch(() => setVoice(null));
    api<Learning>("/api/creators/studio/learning")
      .then((r) => setHabits(r.preferences.filter((p) => p.status === "active").length))
      .catch(() => setHabits(null));
  };
  useEffect(loadVoice, []);

  const ready = projects?.filter((p) => p.stage === "drafts") ?? [];
  const writing = projects?.filter((p) => p.stage === "start" && p.photoCount > 0) ?? [];
  const first = ready[0];
  const posts: ApprovedPost[] = Array.isArray(approved) ? approved : [];
  const thisWeek = now === null ? 0 : posts.filter((p) => now + HOUR - Date.parse(p.at) < WEEK).length;
  const fan = (first?.photoIds ?? []).slice(0, 3).map((id) => photoUrl(first!.id, id));
  // Several approved posts can share a photo: each one is fanned out once.
  const fromPosts = [...new Set(posts.filter((p) => p.photoId).map((p) => photoUrl(p.projectId, p.photoId!)))].slice(0, 3);
  const fanShown = fan.length > 0 ? fan : fromPosts;
  const day = now === null ? "" : new Date(now).toLocaleDateString([], { weekday: "long" });
  const name = profile.name?.trim();
  const latest = voice?.said.at(-1)?.text;
  /** A session from that app is running right now. */
  const liveFrom = (app: "lightroom" | "resolve") => projects?.some((p) => p.connected && p.source === app) ?? false;

  return (
    <div className="grid gap-6 sm:gap-8">
      <section className="grid items-center gap-6 min-[761px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div>
          <span className="cc-mono">
            {day ? `${day} · ` : ""}
            {projects === null ? "Checking" : `${ready.length} waiting`}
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
                : "You're all caught up. New shoots show up here when you export from Lightroom or Resolve."}
          </p>
          <div className="flex flex-wrap gap-2">
            {first ? (
              <>
                <Link href={`/projects/${first.id}`} transitionTypes={FORWARD} className={buttonClass("primary", "lg")}>
                  Review {first.name}
                </Link>
                <Link href="/new" transitionTypes={FORWARD} className={buttonClass("secondary", "lg")}>
                  <PlusIcon />
                  New shoot
                </Link>
              </>
            ) : (
              <>
                <Link href="/new" transitionTypes={FORWARD} className={buttonClass("primary", "lg")}>
                  <PlusIcon />
                  New shoot
                </Link>
                <Link href="/approved" transitionTypes={FORWARD} className={buttonClass("secondary", "lg")}>
                  See what you approved
                </Link>
              </>
            )}
          </div>
        </div>
        {fanShown.length > 0 && (
          <div aria-hidden className="cc-fan max-[760px]:order-first">
            {fanShown.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt="" decoding="async" />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-4 min-[761px]:grid-cols-2">
        <section className="cc-card" aria-labelledby="home-waiting">
          <h2 id="home-waiting">
            Waiting for you
            <Link href="/review" transitionTypes={FORWARD}>
              All
            </Link>
          </h2>
          {projects !== null && ready.length === 0 && writing.length === 0 && <p className="cc-hint m-0">Nothing waiting. Nice.</p>}
          {ready.slice(0, 3).map((p) => (
            <div key={p.id} className="cc-hrow">
              {p.coverPhotoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoUrl(p.id, p.coverPhotoId)} alt="" decoding="async" />
              ) : (
                <span className="cc-hrow-blank" />
              )}
              <div>
                <b>{p.name}</b>
                <small>{shootMeta(p)}</small>
              </div>
              <Link href={`/projects/${p.id}`} transitionTypes={FORWARD} className={buttonClass("secondary")} aria-label={`Review ${p.name}`}>
                Review
              </Link>
            </div>
          ))}
          {writing.slice(0, 2).map((p) => (
            <div key={p.id} className="cc-hrow">
              {p.coverPhotoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photoUrl(p.id, p.coverPhotoId)} alt="" decoding="async" />
              ) : (
                <span className="cc-hrow-blank" />
              )}
              <div>
                <b>{p.name}</b>
                <small>Waiting for a line about the shoot</small>
              </div>
              <Link href={`/projects/${p.id}`} transitionTypes={FORWARD} className={buttonClass("quiet")}>
                Open
              </Link>
            </div>
          ))}
        </section>

        <section className="cc-card" aria-labelledby="home-week">
          <h2 id="home-week">This week</h2>
          <div className="cc-stats">
            <div>
              <b>{approved === null ? "–" : thisWeek}</b>
              <span>{thisWeek === 1 ? "post approved" : "posts approved"}</span>
            </div>
            <div>
              <b>{projects === null ? "–" : ready.length}</b>
              <span>{ready.length === 1 ? "shoot waiting" : "shoots waiting"}</span>
            </div>
            <div>
              <b>{projects === null ? "–" : projects.length}</b>
              <span>{projects?.length === 1 ? "shoot in all" : "shoots in all"}</span>
            </div>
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
            Learning your voice
            <Link href="/learning" transitionTypes={FORWARD}>
              See all
            </Link>
          </h2>
          <p className="m-0">{latest ? `“${latest}”` : "Nothing yet. Talk to me for a minute and I'll start sounding like you."}</p>
          <div className="cc-stats">
            <div>
              <b>{voice ? voice.said.length : "–"}</b>
              <span>samples</span>
            </div>
            <div>
              <b>{habits ?? "–"}</b>
              <span>habits</span>
            </div>
            <div>
              <b>{voice ? voice.tones.filter((t) => t.status === "resting").length : "–"}</b>
              <span>tones resting</span>
            </div>
          </div>
          <div>
            <TeachVoice label="Teach me your voice" onTaught={loadVoice} />
          </div>
        </section>

        <section className="cc-card min-[761px]:col-span-2" aria-labelledby="home-connected">
          <h2 id="home-connected">Connected</h2>
          <div className="cc-conn">
            <span>
              <i data-on={liveFrom("lightroom") || undefined} />
              Lightroom Classic
            </span>
            <span>
              <i data-on={liveFrom("resolve") || undefined} />
              DaVinci Resolve
            </span>
          </div>
          <p className="cc-hint m-0">Export a shoot from either one and it shows up here, ready to review.</p>
        </section>
      </div>
    </div>
  );
}
