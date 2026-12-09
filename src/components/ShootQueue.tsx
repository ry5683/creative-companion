"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { DraftState, ProjectSummary } from "@/lib/types";
import { FORWARD } from "./PageMotion";

/**
 * "Waiting for your review" on Home: every shoot that needs you, one row each, in
 * the order to do them. A row is one big link to the shoot: its photos, its
 * name and where it came from, which drafts are waiting (to check, or still
 * to write), and a Review button. Shoots without posts yet follow, asking
 * for photos or for their posts to be written. Also exports the small source badge
 * (Lr, DR, Up) that the shoot page reuses.
 */

const BADGE = { lightroom: ["lr", "Lr", "Lightroom"], resolve: ["dr", "DR", "DaVinci Resolve"], upload: ["up", "Up", "Uploaded"] } as const;

/** Where a shoot came from, as a small badge: Lr, DR or Up. */
export function SourceBadge({ source }: { source: ProjectSummary["source"] }) {
  const [key, short, long] = BADGE[source ?? "upload"];
  return (
    <span className="cc-badge" data-src={key} title={long}>
      {short}
      <span className="sr-only"> ({long})</span>
    </span>
  );
}

export function photoUrl(projectId: string, photoId: string) {
  return `/api/projects/${projectId}/photos/${photoId}?size=thumb`;
}

/** Up to three photos of the shoot, overlapping; a blank tile when it has none. */
function Thumbs({ project }: { project: ProjectSummary }) {
  const ids = (project.photoIds?.length ? project.photoIds : project.coverPhotoId ? [project.coverPhotoId] : []).slice(0, 3);
  if (ids.length === 0) return <span className="cc-q-blank" aria-hidden />;
  return (
    <span className="cc-q-thumbs" aria-hidden>
      {ids.map((id) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={id} src={photoUrl(project.id, id)} alt="" decoding="async" />
      ))}
    </span>
  );
}

const DRAFT_NAME: Record<DraftState["kind"], string> = { carousel: "Social post", blog: "Blog post", reel: "TikTok" };
const STATE_NAME: Record<DraftState["state"], string> = { check: "to check", write: "to write", approved: "approved" };

/** The shoot's drafts as small tags: "Social post · to check", "Blog post · approved". */
function DraftTags({ drafts }: { drafts: DraftState[] }) {
  return (
    <span className="cc-q-tags">
      {drafts.map((d) => (
        <span key={d.kind} className="cc-q-tag" data-state={d.state}>
          <i aria-hidden />
          {DRAFT_NAME[d.kind]}
          <span className="cc-q-state"> · {STATE_NAME[d.state]}</span>
        </span>
      ))}
    </span>
  );
}

/** About how long a shoot takes to review: a minute a draft left, at least one. */
export function reviewMinutes(project: ProjectSummary): number {
  return Math.max(1, project.waitingCount ?? project.draftCount);
}

function photosLabel(count: number): string {
  return `${count} ${count === 1 ? "photo" : "photos"}`;
}

/** One row: the whole row opens the shoot. */
function Row({ project, action, children }: { project: ProjectSummary; action: string; children: ReactNode }) {
  return (
    <Link href={`/projects/${project.id}`} transitionTypes={FORWARD} className="cc-q-row cc-loaded">
      <Thumbs project={project} />
      <span className="cc-q-text">
        <span className="cc-q-name">{project.name}</span>
        {children}
      </span>
      {/* Read last, as it is seen: the row's name is the shoot, what it holds, then the action. */}
      <span className="cc-b cc-q-go">
        {action}
      </span>
    </Link>
  );
}

/**
 * Every shoot that needs you: shoots with drafts first, most recently
 * changed first, then shoots that still need photos or posts written.
 */
export function ShootQueue({ projects }: { projects: ProjectSummary[] | null }) {
  // Shoots with a "Ready for your yes" card just above (ReadyForYes.tsx) aren't listed twice.
  const ready = projects?.filter((p) => p.stage === "drafts" && !p.ready) ?? [];
  const starting = projects?.filter((p) => p.stage === "start") ?? [];
  /** Every shoot the number beside Home counts, ready cards included. */
  const waiting = projects?.filter((p) => p.stage === "drafts").length ?? 0;
  // While loading, and when nothing is waiting, the greeting above says so: no empty box here.
  if (ready.length + starting.length === 0) return null;

  return (
    <section id="waiting" aria-labelledby="waiting-title" className="scroll-mt-24">
      <h2 id="waiting-title" className="cc-q-title">
        Waiting for your review
      </h2>
      {/* Ties the number beside Home (top bar, or the phone's Home tab) to this list. */}
      {ready.length > 0 && ready.length === waiting && (
        <p className="cc-hint cc-q-why">
          The{" "}
          <span className="cc-count">{ready.length}</span> on Home counts the shoots waiting here for your review. It goes away once you approve{" "}
          {ready.length === 1 ? "its posts" : "their posts"}.
        </p>
      )}
      <div className="cc-q-list">
        {ready.map((p) => (
          <Row key={p.id} project={p} action="Review">
            <span className="cc-q-meta">
              <SourceBadge source={p.source} />
              {photosLabel(p.photoCount)} · about {reviewMinutes(p)} min
            </span>
            {p.drafts && p.drafts.length > 0 && <DraftTags drafts={p.drafts} />}
          </Row>
        ))}
        {starting.map((p) => (
          <Row key={p.id} project={p} action={p.writing ? "Watch" : p.photoCount === 0 ? "Add photos" : "Write posts"}>
            <span className="cc-q-meta">
              <SourceBadge source={p.source} />
              {p.photoCount === 0 ? "No photos yet" : `${photosLabel(p.photoCount)} · ${p.writing ? "I'm writing the posts now" : "posts to write"}`}
            </span>
          </Row>
        ))}
      </div>
    </section>
  );
}
