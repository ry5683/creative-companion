"use client";

import { useEffect, useRef } from "react";
import type { Project } from "@/lib/types";
import { PhotoStackIcon } from "./icons";
import { CreditsSection } from "./CreditsSection";
import { OkToPostSection } from "./OkToPostSection";
import { OK_TO_POST_LABELS } from "@/lib/okToPost";
import { QuestionPanel } from "./QuestionPanel";
import { ContextSection, PhotosSection } from "./sections";
import { Button } from "./ui";
import type { WorkspaceActions } from "./Workspace";
import { reduceMotion } from "@/lib/access";
import { GALLERY_SERVICES } from "@/lib/gallery";
import { monthWords } from "@/lib/throwback";

/** The id the page scrolls to when someone asks for Photos and notes. */
export const MATERIAL_ID = "photos-and-notes";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "8 photos · 2 notes · 3 details · 4 vendors", for the folded section. */
export function materialSummary(project: Project): string {
  const notes = project.notes.filter((n) => n.text.trim()).length;
  const details = project.details.filter((d) => d.value.trim()).length;
  const parts = [plural(project.photos.length, "photo")];
  parts.push(notes ? plural(notes, "note") : "no notes yet");
  if (details) parts.push(plural(details, "detail"));
  const credits = project.credits?.length ?? 0;
  if (credits) parts.push(plural(credits, "vendor"));
  if (project.okToPost) parts.push(OK_TO_POST_LABELS[project.okToPost]);
  return parts.join(" · ");
}

/**
 * What the posts are written from: photos, notes, details and the
 * companion's questions. Step 1 of every shoot, so it sits above the
 * posts, right on the page (no sheet to open, and nothing scrolls inside
 * anything else). Open until the posts are written, then folded to one
 * line that says what's in it; open it again to add or change something.
 */
export function ShootMaterial({
  open,
  onOpenChange,
  focusKey,
  onTypingChange,
  project,
  actions,
  onError,
  quiet = false,
}: {
  /** Once posts are written: no card until it's opened (from the page's Photos and notes button or ··· menu). */
  quiet?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Changes each time someone asks to see this section, so the page scrolls to it. */
  focusKey: number;
  /** True while a field in here has focus, so background suggestions wait until they're done typing. */
  onTypingChange?: (typing: boolean) => void;
  project: Project;
  actions: WorkspaceActions;
  onError: (message: string) => void;
}) {
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!focusKey) return;
    const reduce = reduceMotion();
    section.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    section.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [focusKey]);

  return (
    <section ref={section} id={MATERIAL_ID} aria-labelledby="material-title" data-guide="sheet" className={`grid scroll-mt-24 gap-3 ${quiet && !open ? "hidden" : ""}`}>
      <div className={`cc-card !flex flex-wrap items-center justify-between gap-3 ${quiet && !open ? "!hidden" : ""}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] bg-[var(--raised)] font-mono text-xs font-semibold text-[var(--ink)]" aria-hidden>
            1
          </span>
          <div className="min-w-0">
            <h2
              id="material-title"
              tabIndex={-1}
              className="m-0 font-display fs-17 font-bold leading-tight tracking-[-0.02em] text-[var(--ink)] focus:outline-none"
            >
              <span className="sr-only">Step 1: </span>Photos and notes
            </h2>
            <p className="m-0 mt-0.5 text-sm text-stone-600">
              {open ? "What I write your posts from. The more you tell me, the better they get." : materialSummary(project)}
            </p>
          </div>
        </div>
        <Button
          data-guide="add-photos"
          aria-expanded={open}
          aria-controls="material-body"
          onClick={() => onOpenChange(!open)}
        >
          {open ? (
            "Hide"
          ) : (
            <>
              <PhotoStackIcon /> Show and edit
            </>
          )}
        </Button>
      </div>
      {open && (
        <div
          id="material-body"
          className="cc-rise grid gap-3"
          onFocus={(event) => {
            if (event.target.matches("input, textarea")) onTypingChange?.(true);
          }}
          onBlur={(event) => {
            if (event.target.matches("input, textarea")) onTypingChange?.(false);
          }}
        >
          {project.throwbackOf && (
            <p className="cc-card m-0 text-sm text-stone-700">
              A throwback to {project.throwbackOf.projectId ? `“${project.throwbackOf.name}”` : "a past shoot"}, from {monthWords(project.throwbackOf.when)}. The posts look back to then.
              {project.gallery ? " Want other photos? Download them from the gallery below and add them here." : ""}
            </p>
          )}
          {project.testimonial && (
            <figure className="cc-card m-0 grid gap-1 text-sm text-stone-700">
              <blockquote className="m-0 whitespace-pre-wrap text-stone-900">“{project.testimonial.quote}”</blockquote>
              <figcaption>
                {project.testimonial.name || "Your client"}, about {project.testimonial.shoot ? `“${project.testimonial.shoot}”` : "their shoot"}. The post is written around these words, quoted exactly.
              </figcaption>
            </figure>
          )}
          {project.gallery && (
            <p className="cc-card m-0 text-sm text-stone-700">
              From the client gallery
              {project.gallery.service !== "other" && GALLERY_SERVICES[project.gallery.service] ? ` on ${GALLERY_SERVICES[project.gallery.service].name}` : ""}
              {project.gallery.title ? `, “${project.gallery.title}”` : ""}.{" "}
              <a href={project.gallery.url} target="_blank" rel="noopener noreferrer" className="font-medium text-stone-900 underline underline-offset-2">
                Open the gallery<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>
          )}
          <PhotosSection project={project} actions={actions} onError={onError} />
          <ContextSection project={project} actions={actions} />
          <OkToPostSection project={project} actions={actions} />
          <CreditsSection project={project} actions={actions} />
          <QuestionPanel project={project} actions={actions} />
        </div>
      )}
    </section>
  );
}
