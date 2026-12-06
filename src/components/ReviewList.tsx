"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client";
import type { ProjectSummary } from "@/lib/types";
import { photoUrl, shootMeta } from "./HomeSummary";
import { PlusIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { buttonClass } from "./ui";

/**
 * The Review page: shoots with drafts ready to review, shoots still starting,
 * and shoots that are done, each with its thumbnails and where it came from
 * (Lightroom, Resolve or uploaded).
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

function Thumbs({ project }: { project: ProjectSummary }) {
  const ids = project.photoIds?.length ? project.photoIds : project.coverPhotoId ? [project.coverPhotoId] : [];
  if (ids.length === 0) return <span className="block h-[52px] w-[52px] rounded-[11px] bg-stone-100" aria-hidden />;
  return (
    <span className="cc-thumbs" aria-hidden>
      {ids.map((id) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={id} src={photoUrl(project.id, id)} alt="" decoding="async" />
      ))}
    </span>
  );
}

const noSubscription = () => () => {};

/**
 * Review: every shoot with posts waiting, the first one ready to go, shoots
 * still waiting for a line about them, and (folded away) the ones done.
 */
export function ReviewList() {
  const [projects, setProjects] = useState<ProjectSummary[] | null | "error">(null);
  const day = useSyncExternalStore(noSubscription, () => new Date().toLocaleDateString([], { weekday: "long" }), () => "");

  useEffect(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((r) => setProjects(r.projects))
      .catch(() => setProjects("error"));
  }, []);

  const list = Array.isArray(projects) ? projects : [];
  const ready = list.filter((p) => p.stage === "drafts");
  const starting = list.filter((p) => p.stage === "start");
  const done = list.filter((p) => p.stage === "done");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <span className="cc-mono">
            {day ? `${day} · ` : ""}
            {projects === null ? "Checking" : `${ready.length} waiting`}
          </span>
          <h1 className="cc-h">Ready for review</h1>
          <p className="cc-sub">Nothing posts until you approve it.</p>
        </div>
        <Link href="/#new-shoot" className={buttonClass("secondary", "lg")}>
          <PlusIcon />
          New shoot
        </Link>
      </div>

      {projects === "error" && <p className="mt-7 text-stone-600">Couldn&apos;t load your shoots. Try again in a moment.</p>}
      {projects === null && <p className="mt-7 text-stone-600">Finding what&apos;s waiting…</p>}
      {Array.isArray(projects) && ready.length === 0 && (
        <p className="cc-loaded mt-7 text-stone-600">
          You&apos;re all caught up. New shoots show up here when you export from Lightroom or Resolve.
        </p>
      )}

      <div className="mt-7 grid gap-2.5">
        {ready.map((p, i) => (
          <div key={p.id} className="cc-row cc-loaded">
            <Thumbs project={p} />
            <div className="min-w-0">
              <h2 className="truncate font-display text-[22px] font-bold leading-[1.1] text-stone-900">{p.name}</h2>
              <span className="cc-mono mt-1 inline-flex items-center gap-[7px]">
                <SourceBadge source={p.source} />
                {shootMeta(p)}
              </span>
            </div>
            <Link
              href={`/projects/${p.id}`}
              transitionTypes={FORWARD}
              className={`${buttonClass("secondary", "lg")} ${i === 0 ? "cc-b-pri" : ""}`}
              aria-label={`Review ${p.name}`}
            >
              Review
            </Link>
          </div>
        ))}
        {starting.map((p) => (
          <div key={p.id} className="cc-row cc-loaded">
            <Thumbs project={p} />
            <div className="min-w-0">
              <h2 className="truncate font-display text-[22px] font-bold leading-[1.1] text-stone-900">{p.name}</h2>
              <span className="cc-mono mt-1 inline-flex items-center gap-[7px]">
                <SourceBadge source={p.source} />
                {p.photoCount} {p.photoCount === 1 ? "photo" : "photos"}
              </span>
            </div>
            <Link href={`/projects/${p.id}`} transitionTypes={FORWARD} className={buttonClass("quiet")}>
              Add a line about it
            </Link>
          </div>
        ))}
      </div>

      {done.length > 0 && (
        <details className="cc-past mt-7">
          <summary>Done ({done.length})</summary>
          <div className="mt-3 grid gap-2.5">
            {done.map((p) => (
              <div key={p.id} className="cc-row !bg-transparent !shadow-none">
                <Thumbs project={p} />
                <div className="min-w-0">
                  <h2 className="truncate font-display text-[20px] font-bold leading-[1.1] text-stone-900">{p.name}</h2>
                  <span className="cc-mono mt-1 inline-flex items-center gap-[7px]">
                    <SourceBadge source={p.source} />
                    All approved
                  </span>
                </div>
                <Link href={`/projects/${p.id}`} transitionTypes={FORWARD} className={buttonClass("quiet")}>
                  Open
                </Link>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
