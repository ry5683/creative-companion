"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, jsonRequest, sendDirect } from "@/lib/client";
import { companionReact, companionSay } from "@/lib/companion/store";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { mediaProblems } from "@/lib/platforms";
import { useFeature } from "@/lib/useFeatures";
import { preparePhotos } from "@/lib/postPhotos";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { API_MAX_PHOTOS, PLATFORM_NAMES, STATUS_WORDS, textProblem, type AccountView, type Platform, type ScheduledPost } from "@/lib/social/accounts";
import { nextGoodTime, toLocalInput, whenWords } from "@/lib/social/bestTime";
import type { PhotoFocus } from "@/lib/types";
import { ChannelMark } from "./ChannelMark";
import { CalendarIcon } from "./icons";
import { BrandMark } from "./platformIcons";
import { Button, Hint } from "./ui";

/**
 * "Post it for me" on an approved post (Studio): pick the connected
 * accounts, pick a time (a good one is filled in), and it goes out on its
 * own. The photos are cropped here exactly as previewed, made small enough
 * for every platform, and uploaded once. Shows what's already scheduled
 * for this post.
 *
 * With direct posting off (lib/social/directPosting.ts) it is "Remind me to
 * post it" instead: the same picks, from the person's own platforms, and at
 * the time a notification and an email lead to the post on the Calendar,
 * with its Post button (the share sheet).
 */

export function SchedulePost({
  projectId,
  captionFor,
  photos,
  ratio,
  platforms = [],
}: {
  projectId: string;
  /** The words for each platform, as previewed. */
  captionFor: (platform: Platform) => string;
  /** The post's photos and videos, in order. `kind` and `seconds` are checked against each platform's rules. */
  photos: { url: string; focus?: PhotoFocus; kind?: "image" | "video"; seconds?: number }[];
  ratio: number | null;
  /** The person's platforms, offered for reminders while direct posting is off. */
  platforms?: Platform[];
}) {
  const plan = usePlan();
  // Shown only once planning works end to end, and Pinterest and Google only once their own step is done (lib/readiness.ts).
  const planning = useFeature("planReminders");
  const pinterestGoogle = useFeature("pinterestGoogle");
  const remind = !DIRECT_POSTING;
  const title = remind ? "Remind me to post it" : "Post it for me";
  const locked = !!plan && !PLANS[plan.plan].features.has("autoPublish");
  const [accounts, setAccounts] = useState<AccountView[] | null>(null);
  const [mine, setMine] = useState<ScheduledPost[]>([]);
  /** The person's own best hours from their results, when there are enough. */
  const [ownHours, setOwnHours] = useState<Partial<Record<Platform | "all", number[]>>>({});
  const [picked, setPicked] = useState<Platform[] | null>(null);
  const [mode, setMode] = useState<"best" | "now" | "pick">("best");
  const [when, setWhen] = useState("");
  /** Tell me when it's time, with a preview, and post once I say so. */
  const [askFirst, setAskFirst] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!plan || locked || !planning) return;
    let alive = true;
    api<{ posts: ScheduledPost[]; accounts: AccountView[]; bestHours?: Partial<Record<Platform | "all", number[]>> }>("/api/schedule")
      .then((r) => {
        if (!alive) return;
        setAccounts(r.accounts);
        setOwnHours(r.bestHours ?? {});
        setMine(r.posts.filter((p) => p.projectId === projectId && p.ref === "social" && p.status !== "canceled"));
      })
      .catch((cause) => alive && setError((cause as Error).message));
    return () => {
      alive = false;
    };
  }, [plan, locked, planning, projectId]);

  const connected = useMemo(
    () =>
      (remind ? platforms : (accounts ?? []).filter((a) => a.connected && a.status === "ok").map((a) => a.platform)).filter(
        (p) => pinterestGoogle || (p !== "pinterest" && p !== "google"),
      ),
    [remind, platforms, accounts, pinterestGoogle],
  );
  const chosen = picked ?? connected;
  // With one platform picked, its own best hours; with several, the best hours across all of them.
  const learnedHours = (chosen.length === 1 ? ownHours[chosen[0]] : undefined) ?? ownHours.all;
  const best = useMemo(() => nextGoodTime(chosen, new Date(), learnedHours), [chosen, learnedHours]);
  const at = mode === "now" ? "now" : mode === "best" ? best.toISOString() : when ? new Date(when).toISOString() : "";
  // Posting for you sends photos only for now: a video would go out as its still frame, so it isn't offered.
  const videoBlock = photos.some((p) => p.kind === "video")
    ? remind
      ? "Reminders hold photos only for now, so a video would come back as a still. Post this one with the Post button above."
      : "Posting videos for you isn't ready yet: the video would go out as a still. Post this one from your phone instead."
    : null;
  const problems = chosen
    .map((p) => {
      const media = mediaProblems(p, photos.slice(0, API_MAX_PHOTOS[p]).map((m) => ({ kind: m.kind ?? "image", seconds: m.seconds })));
      return [p, textProblem(p, captionFor(p), Math.min(photos.length, API_MAX_PHOTOS[p])) ?? media[0] ?? null] as const;
    })
    .filter(([, why]) => why);

  if (locked) {
    return (
      <div className="grid gap-2 rounded-[14px] border border-dashed border-[var(--line)] p-3">
        <p className="m-0 flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
          <CalendarIcon /> {title} <span className="cc-mono !ml-auto">Studio</span>
        </p>
        <p className="m-0 fs-13 text-stone-600">
          {remind
            ? "Pick a time, and when it comes you get a notification with the post ready to share."
            : "Pick a time and it goes out on its own, to every account you connect."}
        </p>
        <span>
          <Button
            onClick={() =>
              askUpgrade({ plan: "studio", message: remind ? "Planning posts on a calendar comes with Studio." : "Posting for you, on a calendar, comes with Studio." })
            }
          >
            Unlock Studio
          </Button>
        </span>
      </div>
    );
  }
  if (!accounts) return error ? <Hint>{error}</Hint> : null;

  async function go() {
    if (!at) return setError("Pick a day and time.");
    setBusy("Getting the photos ready…");
    setError(null);
    setDone(null);
    try {
      const blobs = photos.length ? await preparePhotos(photos, ratio) : [];
      setBusy("Uploading…");
      const { photos: targets } = await api<{ photos: { key: string; target: { url: string; headers: Record<string, string> } }[] }>(
        "/api/schedule/photos",
        jsonRequest("POST", { projectId, count: blobs.length }),
      );
      for (const [i, blob] of blobs.entries()) await sendDirect(targets[i].target, blob);
      setBusy(mode === "now" ? "Posting…" : "Scheduling…");
      const texts = Object.fromEntries(chosen.map((p) => [p, captionFor(p)]));
      const r = await api<{ posts: ScheduledPost[]; accounts: AccountView[] }>(
        "/api/schedule",
        jsonRequest("POST", {
          projectId,
          ref: "social",
          platforms: chosen,
          at,
          texts,
          photos: targets.map((t) => ({ key: t.key })),
          tz: new Date().getTimezoneOffset(),
          mode: remind ? "hand" : askFirst && mode !== "now" ? "ask" : "auto",
        }),
      );
      setAccounts(r.accounts);
      setMine(r.posts.filter((p) => p.projectId === projectId && p.ref === "social" && p.status !== "canceled"));
      const names = chosen.map((p) => PLATFORM_NAMES[p]);
      const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
      setDone(
        remind
          ? `Planned for ${whenWords(at)} on ${list}. I'll send you a notification and an email then, with the post ready to share.`
          : mode === "now"
          ? `Sending to ${list} now.`
          : askFirst
            ? `Planned for ${whenWords(at)} on ${list}. I'll check with you then.`
            : `Scheduled for ${whenWords(at)} on ${list}.`,
      );
      companionReact("joy");
      companionSay(remind ? "It's on the calendar. I'll remind you then." : mode === "now" ? "Off it goes." : "It's on the calendar. I'll post it then.", 2400);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!planning) return null;

  return (
    <div data-guide="schedule-post" className="cc-rise grid gap-3 rounded-[14px] border border-[var(--line)] p-3">
      <p className="m-0 flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
        <CalendarIcon /> {title}
        <Link href="/calendar" className="ml-auto fs-13 font-medium text-[var(--ink-muted)] underline-offset-2 hover:underline">
          Calendar
        </Link>
      </p>

      {mine.length > 0 && (
        <ul className="m-0 grid list-none gap-1 p-0 fs-13">
          {mine.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <ChannelMark channel={p.platform} size={16} tooSmall="word" />
              <span className={p.status === "failed" ? "text-red-700" : "text-stone-700"}>
                {STATUS_WORDS[p.status]} {p.status === "published" && p.publishedAt ? whenWords(p.publishedAt) : whenWords(p.publishAt)}
              </span>
              {p.url && (
                <a href={p.url} target="_blank" rel="noreferrer" className="ml-auto text-[var(--ink-muted)] underline">
                  View
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      {connected.length === 0 ? (
        remind ? (
          <p className="m-0 fs-13 text-stone-600">
            Pick the platforms you post to in{" "}
            <Link href="/settings" className="underline">
              Settings
            </Link>{" "}
            and I&apos;ll remind you to post this at the time you pick.
          </p>
        ) : (
        <p className="m-0 fs-13 text-stone-600">
          Connect your accounts in{" "}
          <Link href="/settings#accounts" className="underline">
            Settings
          </Link>{" "}
          and I&apos;ll post this for you at the time you pick.
        </p>
        )
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Where to post">
            {connected.map((p) => {
              const on = chosen.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked(on ? chosen.filter((x) => x !== p) : connected.filter((x) => x === p || chosen.includes(x)))}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 fs-13 ${on ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--ground)]" : "border-[var(--line)] text-[var(--ink)]"}`}
                >
                  <BrandMark brand={p} size={16} tooSmall="hide" row={connected} />
                  {PLATFORM_NAMES[p]}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="When">
            {(
              [
                ["best", `Best time · ${whenWords(best.toISOString())}`],
                ["now", "Now"],
                ["pick", "Pick a time"],
              ] as const
            )
              // A reminder for now is the Post button itself.
              .filter(([id]) => !(remind && id === "now"))
              .map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={mode === id}
                onClick={() => {
                  setMode(id);
                  if (id === "pick" && !when) setWhen(toLocalInput(best));
                }}
                className={`min-h-9 rounded-full border px-3 fs-13 ${mode === id ? "border-[var(--ink)] shadow-[inset_0_0_0_1px_var(--ink)]" : "border-[var(--line)]"}`}
              >
                {label}
              </button>
            ))}
            {mode === "pick" && (
              <input
                type="datetime-local"
                value={when}
                min={toLocalInput(new Date())}
                onChange={(e) => setWhen(e.target.value)}
                aria-label="Day and time to post"
                className="min-h-9 rounded-[10px] border border-[var(--field-edge)] bg-[var(--ground)] px-2 fs-14 text-[var(--ink)]"
              />
            )}
          </div>
          {mode !== "now" && !remind && (
            <label className="flex items-start gap-2 fs-13.5 text-stone-700">
              <input type="checkbox" className="mt-1" checked={askFirst} onChange={(e) => setAskFirst(e.target.checked)} />
              <span>Ask me first. When it&apos;s time, you get a notification and an email with a preview, and it goes out once you press Post it.</span>
            </label>
          )}
          {mode === "best" && (
            <p className="m-0 fs-12.5 text-[var(--ink-muted)]">
              {learnedHours?.length ? "Picked from how your own posts have done." : "A usual good hour for these platforms. Once your posts have results, it picks from yours."}
            </p>
          )}
          {videoBlock && <p className="m-0 fs-13 text-amber-800">{videoBlock}</p>}
          {problems.map(([p, why]) => (
            <p key={p} className="m-0 fs-13 text-amber-800">
              {PLATFORM_NAMES[p]}: {why}
            </p>
          ))}
          {error && (
            <p role="alert" className="m-0 fs-13 text-red-700">
              {error}
            </p>
          )}
          {done && (
            <p role="status" className="m-0 fs-13 text-emerald-800">
              {done}{" "}
              <Link href="/calendar" className="underline">
                See the calendar
              </Link>
            </p>
          )}
          <span>
            <Button variant="primary" disabled={!!busy || chosen.length === 0 || problems.length > 0 || !!videoBlock || !at} onClick={() => void go()}>
              {busy ?? (remind ? "Remind me" : mode === "now" ? "Post now" : "Schedule")}
            </Button>
          </span>
        </>
      )}
    </div>
  );
}
