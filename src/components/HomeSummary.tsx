"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { api } from "@/lib/client";
import { useProfile } from "@/lib/companion/store";
import type { ApprovedPost } from "@/lib/approved";
import type { ProjectSummary } from "@/lib/types";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";
import { useApproved } from "./ApprovedView";
import { PlusIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { ShootQueue, photoUrl, reviewMinutes } from "./ShootQueue";
import { HomeAnalytics } from "./HomeAnalytics";
import { ThrowbackCard } from "./ThrowbackCard";
import { ReadyForYes } from "./ReadyForYes";
import { DailyRunThrough } from "./DailyRunThrough";
import { ShootCommands } from "./ProjectList";
import { buttonClass } from "./ui";

/**
 * Home: what needs you and nothing else. A greeting with the way in (the
 * first shoot waiting) and New shoot, every shoot waiting for you, then one
 * quiet line for the week. Home is also the review list: there is no
 * separate Review page. Everything else lives in Shoots and You.
 */

const HOUR = 60 * 60 * 1000;
const WEEK = 7 * 24 * HOUR;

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

/**
 * The day and what's waiting, a greeting, the way in (the first shoot
 * waiting) beside a fan of its photos, the list of what's waiting, and a
 * line for this week.
 */
export function HomeSummary({ voiceCard }: { voiceCard?: ReactNode }) {
  const hourNow = useHourNow();
  const now = hourNow === null ? null : hourNow * HOUR;
  const hello = now === null ? "Welcome back" : greeting(new Date(now).getHours());
  const profile = useProfile();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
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

  return (
    // Computers: what needs you on the left, a side column (your voice, this week) on the right. Phones: one column.
    <div className="cc-home">
      <div className="cc-home-main grid content-start gap-6 sm:gap-8">
      <section className="grid items-center gap-6">
        <div>
          <span className="cc-mono">
            {day ? `${day} · ` : ""}
            {projects === null ? "Checking" : projects.length === 0 ? "Your first shoot" : statusLine(ready.length, projects.filter((p) => p.stage === "start").length)}
          </span>
          <h1 className="cc-h !mb-2">
            {hello}
            {name ? `, ${name}` : ""}.
          </h1>
          <p className="cc-sub mb-[18px]">
            {projects === null
              ? "Checking what's new…"
              : first
                ? ready.length === 1
                  ? `One shoot is ready. About ${reviewMinutes(first)} ${reviewMinutes(first) === 1 ? "minute" : "minutes"}.`
                  : `${ready.length} shoots are ready. About ${Math.max(1, Math.round(ready.reduce((sum, p) => sum + reviewMinutes(p), 0) / ready.length))} minutes each.`
                : toStart
                  ? `Nothing to check yet. ${toStart.name} is waiting for its posts to be written.`
                  : projects.length === 0
                    ? "Add photos from a finished shoot and say what happened. Your first posts are ready in about a minute."
                    : "You're all caught up. Add your next shoot once it's edited."}
          </p>
          {/* Phones: the buttons span the page, one above the other. Computers: New shoot is in the top bar. */}
          <div className="flex flex-wrap gap-2 max-[760px]:flex-col max-[760px]:[&>*]:w-full">
            {first ? (
              <>
                <Link href={`/projects/${first.id}`} transitionTypes={FORWARD} className={buttonClass("primary", "lg")}>
                  Review {first.name}
                </Link>
                <Link href="/new" transitionTypes={FORWARD} data-guide="new-shoot" className={`${buttonClass("secondary", "lg")} min-[761px]:!hidden`}>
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
                {posts.length > 0 && (
                  <Link href="/shoots#approved" transitionTypes={FORWARD} className={`${buttonClass("secondary", "lg")} cc-rise`}>
                    See what you approved
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
        {/* On phones the fan is left out when shoots are waiting: their rows show the photos, and the list starts higher. */}
        {fanShown.length > 0 && !first && (
          <div aria-hidden className={`cc-fan max-[760px]:order-first ${first ? "max-[560px]:hidden" : ""}`}>
            {fanShown.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt="" decoding="async" />
            ))}
          </div>
        )}
      </section>

      {/* The daily run-through: what needs you today, one tap each (lib/runThrough.ts). */}
      <DailyRunThrough projects={projects} plannedWaiting={readyPosts} replies={replies} />
      {/* Exports he handled start to finish: approve all, or look first (lib/exportReady.ts). */}
      <ReadyForYes projects={projects} onChanged={loadProjects} />
      <ShootQueue projects={projects} />
      <ShootCommands projects={projects} />
      </div>
      <aside className="cc-home-side grid content-start gap-[18px]">
      {/* Teaching your voice comes after what's waiting: reviewing first, then this, until he knows you. */}
      {voiceCard}
      {/* Computers: this week as a small card in the side column. */}
      {projects !== null && projects.length > 0 && (
        <section className="cc-card cc-appear max-[899px]:!hidden" data-guide="home-week" aria-labelledby="home-week-title">
          <h2 id="home-week-title">This week</h2>
          <p className="m-0 fs-13.5 text-[var(--ink-muted)]">
            {approved === null ? "–" : thisWeek} {thisWeek === 1 ? "post" : "posts"} approved · {ready.length} to review ·{" "}
            {projects.length === 1 ? "1 shoot" : `${projects.length} shoots`}
          </p>
          <p className="m-0 fs-13.5">
            <Link href="/shoots#all" transitionTypes={FORWARD} className="font-medium text-[var(--ink)] underline underline-offset-2">
              All shoots
            </Link>
          </p>
        </section>
      )}

      {/* Only on a slow week, with a past shoot to share again (lib/throwback.ts). */}
      <ThrowbackCard />
      {DIRECT_POSTING && SHOW_ANALYTICS && <HomeAnalytics />}

      {/* Phones: this week in one quiet line. The rest lives in Shoots (Approved, All) and You (Teach me). */}
      {projects !== null && projects.length > 0 && (
        <p className="cc-appear m-0 text-center fs-13.5 text-[var(--ink-muted)] min-[900px]:hidden" data-guide="home-week">
          <Link href="/shoots#approved" transitionTypes={FORWARD} className="underline-offset-2 hover:underline">
            {approved === null ? "–" : thisWeek} {thisWeek === 1 ? "post" : "posts"} approved this week
          </Link>
          {" · "}
          <Link href="/shoots#all" transitionTypes={FORWARD} className="font-medium text-[var(--ink)] underline underline-offset-2">
            All shoots
          </Link>
        </p>
      )}
      </aside>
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
