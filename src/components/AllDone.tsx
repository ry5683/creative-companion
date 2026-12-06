"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { useShownMode } from "@/lib/companion/store";
import type { Project, ProjectSummary } from "@/lib/types";
import { CompanionMark } from "./icons";
import { BACK, FORWARD } from "./PageMotion";
import { PhoneHandoff } from "./PhoneHandoff";

/** "40 seconds", "3 min 12 s". */
function took(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  return sec < 60 ? `${sec} ${sec === 1 ? "second" : "seconds"}` : `${Math.floor(sec / 60)} min ${sec % 60} s`;
}

/**
 * The prototype's All done screen: every post on the shoot is approved. In
 * Lively the pair rushes to the stage above the title (data-companion-stage);
 * in Calm and Quiet the big mark stands there. Then the tally, sending the
 * posts to your phone, and the next shoot waiting (or back to Review).
 */
export function AllDone({
  project,
  tookMs,
  onSeePosts,
}: {
  project: Project;
  /** How long this review took, when it was finished during this visit. */
  tookMs: number | null;
  onSeePosts: () => void;
}) {
  const mode = useShownMode();
  const [next, setNext] = useState<ProjectSummary | null>(null);
  const [phone, setPhone] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const approved = [project.carousel, project.blog, project.reel].filter((d) => d?.approved).length;

  // This screen replaces a long page of posts, so you arrive scrolled far
  // down. Jump to the top before it paints: a smooth scroll here could be
  // cut short on phones (the page shrinks under it), leaving the title
  // hidden under the top bar and the stage for the companion off screen.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, []);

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

  return (
    <section className="cc-loaded cc-done" aria-labelledby="all-done">
      {mode === "lively" ? (
        <div data-companion-stage className="cc-stage" aria-hidden />
      ) : (
        <CompanionMark className="h-[150px] w-[150px]" idea={1} />
      )}
      <span className="cc-mono">{project.name}</span>
      <h1 id="all-done" ref={heading} tabIndex={-1} className="cc-h !m-0 outline-none">
        All done.
      </h1>
      <div className="cc-tally">
        <span>{approved} approved</span>
        {tookMs !== null && <span>{took(tookMs)}</span>}
      </div>
      <p className="cc-sub">
        {project.carousel
          ? "Send them to your phone and post when you're ready. The link works for 48 hours."
          : "Everything here is approved. Copy it from Approved whenever you're ready to post."}
      </p>
      <div className="flex flex-wrap justify-center gap-2.5">
        {project.carousel && (
          <button type="button" className="cc-b cc-b-go" aria-expanded={phone} onClick={() => setPhone((v) => !v)}>
            Send to phone
          </button>
        )}
        {next ? (
          <Link href={`/projects/${next.id}`} transitionTypes={FORWARD} className="cc-b">
            Next: {next.name}
          </Link>
        ) : (
          <Link href="/review" transitionTypes={BACK} className="cc-b">
            Back to review
          </Link>
        )}
      </div>
      {phone && project.carousel && (
        <div className="cc-rise w-full text-left">
          <PhoneHandoff projectId={project.id} />
        </div>
      )}
      <button type="button" className="min-h-10 text-sm text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]" onClick={onSeePosts}>
        See the posts again
      </button>
    </section>
  );
}
