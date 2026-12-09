"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { reduceMotion } from "@/lib/access";
import { api } from "@/lib/client";
import { companionSay } from "@/lib/companion/store";
import { localDay, runThrough, spokenRunThrough, type RunLine } from "@/lib/runThrough";
import type { ScheduledPost } from "@/lib/social/accounts";
import type { ProjectSummary } from "@/lib/types";
import { useFeature } from "@/lib/useFeatures";
import { FORWARD } from "./PageMotion";
import { buttonClass } from "./ui";

/**
 * Home's "Today" card, the daily run-through (lib/runThrough.ts): what needs
 * you, most pressing first, each line one tap from doing it. On the first
 * open of the day he also says it in his bubble, and out loud when Read
 * aloud is on. No AI call. Nothing shows when nothing needs you.
 */

/** The day he last ran through things with you, so he says it once a day. */
const SAID_KEY = "cc-run-through-day";

const noSubscription = () => () => {};
/** Now, to the minute, read in the browser only (null while prerendering). */
function useMinuteNow(): number | null {
  return useSyncExternalStore(noSubscription, () => Math.floor(Date.now() / 60000) * 60000, () => null);
}

export function DailyRunThrough({
  projects,
  plannedWaiting,
  replies,
}: {
  projects: ProjectSummary[] | null;
  plannedWaiting: { waiting: number; first: string | null } | null;
  replies: { waiting: number; leads: number } | null;
}) {
  const now = useMinuteNow();
  const planning = useFeature("planReminders");
  const [calendar, setCalendar] = useState<ScheduledPost[] | null>(null);
  useEffect(() => {
    if (!planning) return;
    api<{ posts: ScheduledPost[] }>("/api/schedule")
      .then((r) => setCalendar(r.posts))
      .catch(() => setCalendar(null));
  }, [planning]);

  const lines = projects && now !== null ? runThrough({ projects, plannedWaiting, replies, calendar, now }) : [];
  const spoken = spokenRunThrough(lines);

  // The first open of the day: he says it once, after the rest of Home has had a moment to load.
  useEffect(() => {
    if (!spoken || now === null) return;
    const today = localDay(now);
    if (localStorage.getItem(SAID_KEY) === today) return;
    const timer = window.setTimeout(() => {
      localStorage.setItem(SAID_KEY, today);
      companionSay(`Here's today. ${spoken}`, 7000);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [spoken, now]);

  // Shoots to review alone is already Home's greeting and its list: the card shows only when there's more to the day.
  // (He still says the day out loud, above.)
  if (lines.length === 0 || lines.every((line) => line.id === "review")) return null;

  return (
    <section className="cc-card cc-appear" aria-labelledby="home-today">
      <h2 id="home-today">
        Today
        <button type="button" onClick={() => companionSay(spoken, 7000)}>
          Say it again
        </button>
      </h2>
      <ul className="m-0 grid list-none gap-1 p-0">
        {lines.map((line) => (
          <li key={line.id} className="cc-rise flex items-center justify-between gap-3 py-1">
            <span className="fs-14.5 text-[var(--ink)]">{line.text}</span>
            <LineAction line={line} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A page opens with the usual transition; a part of Home is glided to. */
function LineAction({ line }: { line: RunLine }) {
  const { href, label } = line.action;
  if (!href.startsWith("#")) {
    return (
      <Link href={href} transitionTypes={FORWARD} className={`${buttonClass("secondary")} shrink-0`}>
        {label}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={`${buttonClass("secondary")} shrink-0`}
      onClick={() => document.getElementById(href.slice(1))?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" })}
    >
      {label}
    </button>
  );
}
