"use client";

import { useState } from "react";
import { api, copyText, downloadText, jsonRequest } from "@/lib/client";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import type { Project, WeekChannel, WeekPost } from "@/lib/types";
import { CHANNEL_LIMIT, CHANNEL_NAMES, addDays, dayLabel, sortedPosts, weekCalendar } from "@/lib/weekPlan";
import { BlogIcon, CheckIcon, CopyIcon } from "./icons";
import { BrandMark } from "./platformIcons";
import { Button, GrowingTextarea, inputClass } from "./ui";
import type { WorkspaceActions } from "./Workspace";

/**
 * The week planner on the shoot page (Studio): one shoot becomes a week of
 * posts across the photographer's platforms. A strip shows the week at a
 * glance; below it, each day's posts with their time, angle, words and
 * photos. Words can be edited, copied, and ticked off once posted, and the
 * whole week can go into the photographer's calendar.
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

function ChannelMark({ channel, className = "h-4 w-4" }: { channel: WeekChannel; className?: string }) {
  return channel === "blog" ? <BlogIcon className={className} /> : <BrandMark brand={channel} className={className} />;
}

export function WeekPlanner({ project, actions }: { project: Project; actions: WorkspaceActions }) {
  const plan = usePlan();
  const locked = !!plan && !PLANS[plan.plan].features.has("weekPlanner");
  const [startsOn, setStartsOn] = useState(tomorrow);
  const [choosing, setChoosing] = useState(false);
  const week = project.weekPlan ?? null;
  const planning = actions.busy === "generate:week";

  const makePlan = async () => {
    if (locked) {
      askUpgrade({ plan: "studio", message: "The week planner comes with Studio." });
      return;
    }
    const ok = await actions.run("generate:week", () =>
      api<{ project: Project }>(`/api/projects/${project.id}/week`, jsonRequest("POST", { startsOn })),
    );
    if (ok) setChoosing(false);
  };

  const change = (post: WeekPost, body: { caption?: string; done?: boolean }) =>
    actions.run("week:edit", () => api<{ project: Project }>(`/api/projects/${project.id}/week`, jsonRequest("PATCH", { postId: post.id, ...body })));

  const startPicker = (
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-sm text-stone-700">
        Week starts
        <input type="date" className={`${inputClass} w-auto`} value={startsOn} min={addDays(tomorrow(), -1)} onChange={(e) => setStartsOn(e.target.value)} />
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
      <section className="cc-card" aria-labelledby="week-planner-title" data-guide="week-planner">
        <h2 id="week-planner-title">
          Week planner
          {locked && <span className="cc-mono !ml-auto">Studio</span>}
        </h2>
        <p className="m-0 text-sm text-stone-600">
          Turn this shoot into a week of posts: a different angle and photo each day, spread across your platforms at good times to post.
        </p>
        {startPicker}
      </section>
    );
  }

  const posts = sortedPosts(week);
  const posted = posts.filter((p) => p.done).length;
  const known = new Set(project.photos.map((p) => p.id));

  return (
    <section className="cc-card" aria-labelledby="week-planner-title" data-guide="week-planner">
      <h2 id="week-planner-title">
        Your week
        <span className="cc-mono !ml-auto">
          {posted} of {posts.length} posted
        </span>
      </h2>

      {/* The week at a glance: one column a day, a mark for each post. */}
      <ol className="grid grid-cols-7 gap-1" aria-label="The week at a glance">
        {Array.from({ length: 7 }, (_, day) => {
          const today = posts.filter((p) => p.day === day);
          return (
            <li key={day} className="grid min-w-0 content-start justify-items-center gap-1 rounded-lg bg-[var(--ground)] px-0.5 py-2 text-center">
              <span className="cc-mono truncate text-[11px]">{dayLabel(week.startsOn, day).split(",")[0]}</span>
              <span className="flex flex-wrap justify-center gap-1">
                {today.map((p) => (
                  <a key={p.id} href={`#week-${p.id}`} title={`${CHANNEL_NAMES[p.channel]}, ${clock(p.time)}`} className={p.done ? "opacity-40" : ""}>
                    <ChannelMark channel={p.channel} className="h-4 w-4" />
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

      {choosing ? (
        startPicker
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => downloadText(`${project.name.replace(/[^\w -]+/g, "").trim() || "week"} - week.ics`, weekCalendar(week, project.name))}>
            Add to my calendar
          </Button>
          <Button variant="quiet" disabled={actions.busy !== null} onClick={() => setChoosing(true)}>
            Plan it again
          </Button>
        </div>
      )}
    </section>
  );
}

/** One planned post: when and where, its angle, its words (editable), its photos, Copy and Posted. */
function WeekPostRow({
  post,
  projectId,
  photoIds,
  busy,
  onChange,
}: {
  post: WeekPost;
  projectId: string;
  photoIds: string[];
  busy: boolean;
  onChange: (body: { caption?: string; done?: boolean }) => void;
}) {
  const [text, setText] = useState(post.caption);
  const [copied, setCopied] = useState(false);
  const limit = CHANNEL_LIMIT[post.channel];
  return (
    <li id={`week-${post.id}`} className={`grid gap-2 rounded-xl border border-[var(--line)] p-3 ${post.done ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <ChannelMark channel={post.channel} />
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
          className={`${inputClass} text-[15px]`}
          value={text}
          maxLength={limit}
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
        <Button variant={post.done ? "quiet" : "secondary"} disabled={busy} aria-pressed={!!post.done} onClick={() => onChange({ done: !post.done })}>
          <CheckIcon className="h-4 w-4" /> {post.done ? "Posted" : "Mark posted"}
        </Button>
        {text.length > limit * 0.9 && (
          <span className="cc-mono">
            {text.length} / {limit}
          </span>
        )}
      </div>
    </li>
  );
}
