"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client";
import type { ProjectSummary } from "@/lib/types";
import { ApprovedRow, useApproved } from "./ApprovedView";
import { FORWARD } from "./PageMotion";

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
 * The top of Home: a greeting, what's waiting for you (and the way in), this
 * week at a glance, and the posts you approved most recently.
 */
export function HomeSummary() {
  const hourNow = useHourNow();
  const hello = hourNow === null ? "Welcome back" : greeting(new Date(hourNow * HOUR).getHours());
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const approved = useApproved();

  useEffect(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((r) => setProjects(r.projects))
      .catch(() => setProjects([]));
  }, []);

  const waiting = projects?.filter((p) => p.stage === "drafts").length ?? 0;
  const posts = Array.isArray(approved) ? approved : [];
  const thisWeek = hourNow === null ? 0 : posts.filter((p) => (hourNow + 1) * HOUR - Date.parse(p.at) < WEEK).length;

  return (
    <section className="mb-10">
      <h1 className="text-4xl font-bold leading-[0.95] text-stone-900 sm:text-6xl">{hello}.</h1>
      <p className="mt-3 text-stone-600">
        {projects === null
          ? "Checking what's new…"
          : waiting === 0
            ? "Nothing is waiting for you. New shoots arrive here from Lightroom or Resolve."
            : `${waiting === 1 ? "One shoot has" : `${waiting} shoots have`} posts waiting for you.`}
      </p>
      {waiting > 0 && (
        <Link
          href="/review"
          transitionTypes={FORWARD}
          className="accent-gradient mt-5 inline-flex min-h-[46px] items-center gap-2.5 rounded-[13px] px-5 font-semibold"
        >
          Review now
        </Link>
      )}

      <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-stone-200 bg-surface p-4">
          <dt className="font-mono text-[11.5px] uppercase tracking-[0.06em] text-stone-500">Waiting for you</dt>
          <dd className="mt-1 font-display text-3xl font-bold text-stone-900">{projects === null ? "–" : waiting}</dd>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-surface p-4">
          <dt className="font-mono text-[11.5px] uppercase tracking-[0.06em] text-stone-500">Approved this week</dt>
          <dd className="mt-1 font-display text-3xl font-bold text-stone-900">{approved === null ? "–" : thisWeek}</dd>
        </div>
        <div className="hidden rounded-2xl border border-stone-200 bg-surface p-4 sm:block">
          <dt className="font-mono text-[11.5px] uppercase tracking-[0.06em] text-stone-500">Shoots</dt>
          <dd className="mt-1 font-display text-3xl font-bold text-stone-900">{projects === null ? "–" : projects.length}</dd>
        </div>
      </dl>

      {posts.length > 0 && (
        <div className="mt-10">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-2xl font-bold text-stone-900">Recently approved</h2>
            <Link href="/approved" transitionTypes={FORWARD} className="text-sm font-medium text-violet-700 hover:underline">
              See all
            </Link>
          </div>
          <ul className="mt-4 grid gap-2.5">
            {posts.slice(0, 3).map((post) => (
              <ApprovedRow key={post.id} post={post} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
