"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client";
import { prefersReducedMotion, STAGE_DONE_MS, useShownMode } from "@/lib/companion/store";
import type { Project, ProjectSummary } from "@/lib/types";
import { CompanionMark } from "./icons";
import { BACK, FORWARD } from "./PageMotion";
import { qrSvg, usePostKitQr } from "./PhoneHandoff";
import { loadKit } from "./PostKitView";
import { PostTiles } from "./PostTiles";
import { usePhoneShare } from "./PostToApp";
import { Button, buttonClass } from "./ui";
import type { PostKit } from "@/lib/kit";
import { copyNow } from "@/lib/shareToApp";
import { useHosted } from "@/lib/useHosted";
import { mayPost } from "@/lib/okToPost";
import { scrollPageTo } from "@/lib/pageScroll";

/** Asks the shoot page to open its week planner ("Plan my week" on All done). */
export const OPEN_WEEK_EVENT = "cc-open-week";

/** Reduced motion is read once; nothing to subscribe to. */
const noSubscription = () => () => {};

/** "40 seconds", "3 min 12 s". */
function took(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  return sec < 60 ? `${sec} ${sec === 1 ? "second" : "seconds"}` : `${Math.floor(sec / 60)} min ${sec % 60} s`;
}

/**
 * The prototype's All done screen: every post on the shoot is approved.
 * Finished just now, the companion comes up out of the voice bar to the
 * stage above the title (data-companion-stage): in Lively the pair rushes
 * there, in Calm and Quiet the bar's mark flies up (BarCompanion). The
 * finale plays, they fly back down into the bar, and the stage's room
 * folds away. Opened later, or with reduced motion in Calm and Quiet, the
 * big mark simply stands there. Then the tally, sending the posts to your
 * phone, and the next shoot waiting (or back home).
 */
export function AllDone({
  project,
  tookMs,
  onSeePosts,
  week = false,
}: {
  project: Project;
  /** The week planner is on for this shoot. */
  week?: boolean;
  /** How long this review took, when it was finished during this visit. */
  tookMs: number | null;
  onSeePosts: () => void;
}) {
  const mode = useShownMode();
  const [next, setNext] = useState<ProjectSummary | null>(null);
  const phone = usePhoneShare();
  const [kit, setKit] = useState<PostKit | null | "loading">("loading");
  const heading = useRef<HTMLHeadingElement>(null);
  /** Finished during this visit: the finale plays. */
  const celebrating = tookMs !== null;
  const still = useSyncExternalStore(noSubscription, prefersReducedMotion, () => false);
  const [stageGone, setStageGone] = useState(false);
  /** The big mark stands on the stage instead of flying up from the bar. */
  const standing = mode !== "lively" && (!celebrating || still);
  // Once they're back in the bar, the stage's room folds away.
  useEffect(() => {
    if (!celebrating || standing) return;
    const timer = setTimeout(() => setStageGone(true), STAGE_DONE_MS);
    return () => clearTimeout(timer);
  }, [celebrating, standing]);
  const approved = [project.carousel, project.blog, project.reel].filter((d) => d?.approved).length;

  // This screen replaces a long page of posts, so you arrive scrolled far
  // down. Jump to the top before it paints: a smooth scroll here could be
  // cut short on phones (the page shrinks under it), leaving the title
  // hidden under the top bar and the stage for the companion off screen.
  useLayoutEffect(() => {
    scrollPageTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, []);

  // On the phone the tiles need the posts, photos and captions, as the post kit has them.
  useEffect(() => {
    if (!phone) return;
    let live = true;
    loadKit(null, null, project.id, "")
      .then((r) => live && setKit(r.state === "ready" ? r.kit : null))
      .catch(() => live && setKit(null));
    return () => {
      live = false;
    };
  }, [phone, project.id]);

  useEffect(() => {
    let live = true;
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((r) => {
        if (live) setNext(r.projects.find((p) => p.stage === "drafts" && p.id !== project.id) ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [project.id]);

  const posting = mayPost(project) && !!(project.carousel?.approved || project.reel?.approved || project.blog?.approved);
  const nextLink = next ? (
    <Link href={`/projects/${next.id}`} transitionTypes={FORWARD} className={buttonClass("primary")}>
      Next: {next.name} <span aria-hidden>→</span>
    </Link>
  ) : (
    <Link href="/" transitionTypes={BACK} className={buttonClass(posting ? "primary" : "secondary")}>
      Back home
    </Link>
  );
  const planWeek = week && posting && (
    <Button
      variant={phone ? "quiet" : "secondary"}
      onClick={() => {
        onSeePosts();
        // The shoot page comes back first, then its week planner opens.
        window.setTimeout(() => window.dispatchEvent(new Event(OPEN_WEEK_EVENT)), 350);
      }}
    >
      {phone ? "Plan for later" : "Plan my week"}
    </Button>
  );
  const seePosts = (
    <button type="button" className="min-h-10 text-sm text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]" onClick={onSeePosts}>
      See the posts again
    </button>
  );
  const title = (
    <>
      <span className="cc-mono">{project.name}</span>
      <h1 id="all-done" ref={heading} tabIndex={-1} className="cc-h !m-0 outline-none">
        All done.
      </h1>
      <div className="cc-tally">
        <span>{approved} approved</span>
        {tookMs !== null && <span>{took(tookMs)}</span>}
      </div>
    </>
  );

  return (
    <section className={`cc-loaded cc-done ${phone ? "" : "min-[900px]:!max-w-[1060px]"}`} aria-labelledby="all-done">
      {standing ? (
        <CompanionMark className="h-[150px] w-[150px]" idea={1} />
      ) : (
        <div data-companion-stage className="cc-stage" data-gone={stageGone || !celebrating ? "" : undefined} aria-hidden />
      )}
      {phone ? (
        // On the phone: nothing to send or scan. One tile per app, like the share sheet.
        <>
          {title}
          {posting ? (
            <>
              <p className="cc-sub">Tap where to post. I copy the caption and open the app.</p>
              {kit === "loading" ? (
                <p className="cc-sub" role="status">
                  Getting your posts ready…
                </p>
              ) : kit === null ? (
                <p className="cc-sub">Everything here is approved. Copy it from the shoot whenever you&apos;re ready to post.</p>
              ) : (
                <PostTiles kit={kit} more={planWeek} />
              )}
              {next && (
                <Link href={`/projects/${next.id}`} transitionTypes={FORWARD} className={buttonClass("secondary")}>
                  Next: {next.name} <span aria-hidden>→</span>
                </Link>
              )}
            </>
          ) : (
            <>
              <p className="cc-sub">Everything here is approved. This shoot is set to Don&apos;t post, so it stays here.</p>
              {nextLink}
            </>
          )}
          {seePosts}
        </>
      ) : (
        // On a computer: what you did and what's next on the left, the code for your phone on the right.
        <div className="cc-done-web">
          <div className="grid justify-items-center gap-4 min-[900px]:justify-items-start">
            {title}
            <p className="cc-sub !m-0">
              {!posting
                ? "Everything here is approved. This shoot is set to Don't post, so it stays here."
                : "Your posts are ready. Post them from your phone, or plan them for this week."}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              {planWeek}
              {nextLink}
            </div>
            {seePosts}
          </div>
          {posting && <PhoneCode project={project} />}
        </div>
      )}
    </section>
  );
}

/**
 * The QR code for the phone, on show from the start: it opens the post kit
 * on the app tiles, so the app is picked on the phone, not here. Locally a
 * phone can't reach this computer, so the kit opens here instead; a sample
 * shoot's code just opens the app.
 */
function PhoneCode({ project }: { project: Project }) {
  const hosted = useHosted();
  const qr = usePostKitQr(project.id);
  const [code, setCode] = useState<{ svg: string; link: string } | "failed" | null>(null);
  const [copied, setCopied] = useState(false);
  const local = !hosted && !project.sample;

  useEffect(() => {
    if (local) return;
    let live = true;
    const made = project.sample
      ? qrSvg(window.location.origin + "/").then((svg) => ({ svg, link: window.location.origin + "/" }))
      : qr.makeAll();
    made.then((c) => live && setCode(c)).catch(() => live && setCode("failed"));
    return () => {
      live = false;
    };
    // The kit is made once per shoot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.sample, local]);

  return (
    <div className="cc-panel grid w-full justify-items-center gap-3 rounded-[22px] p-6 text-center">
      <h2 className="cc-q-title !m-0 !text-lg">Post from your phone</h2>
      <p className="m-0 text-sm text-[var(--ink-muted)]">
        Point your camera here. Your phone opens with every app ready: one tap copies the caption and hands it the photos.
      </p>
      {local ? (
        <a href={`/kit?project=${encodeURIComponent(project.id)}`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
          Open the post kit here
        </a>
      ) : code === "failed" ? (
        <p className="m-0 text-sm text-red-700" role="alert">
          Couldn&apos;t make the code. Reload the page to try again.
        </p>
      ) : (
        <div
          className="h-48 w-48 overflow-hidden rounded-xl border border-[var(--line)] bg-white p-1"
          role="img"
          aria-label="QR code to post from your phone"
          aria-busy={!code || undefined}
          dangerouslySetInnerHTML={code ? { __html: code.svg } : undefined}
        />
      )}
      {code && code !== "failed" && !project.sample && (
        <Button
          variant="quiet"
          onClick={() =>
            void copyNow(code.link).then((ok) => setCopied(ok))
          }
        >
          {copied ? "Link copied. It works for 48 hours." : "Copy the link"}
        </Button>
      )}
    </div>
  );
}
