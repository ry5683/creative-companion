"use client";

import Link from "next/link";
import { useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { addTask, endJob, setTask, startJob, undoJob } from "@/lib/companion/jobs";
import { companionReact } from "@/lib/companion/store";
import type { DraftState, ProjectSummary } from "@/lib/types";
import { SHOOTS_CHANGED } from "./AccountBar";
import { FORWARD } from "./PageMotion";
import { photoUrl } from "./ShootQueue";
import { buttonClass } from "./ui";

/**
 * "Ready for your yes" on Home: one card per export the companion handled
 * start to finish (lib/exportReady.ts). He picked the cover and wrote the
 * posts; you approve them all with one tap, or look first. When a post holds
 * a name or number you never gave, Look first is the only way on: approving
 * waits until you've confirmed it on the shoot. Approve all lands on his
 * jobs board, with Undo there and on the card.
 */

const POST_NAME: Record<DraftState["kind"], string> = { carousel: "social post", blog: "blog post", reel: "TikTok script" };

function list(words: string[]): string {
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? "posts");
}

/** The posts he wrote and that wait for you. */
const waitingKinds = (shoot: ProjectSummary) => (shoot.drafts ?? []).filter((d) => d.state === "check").map((d) => d.kind);

export function ReadyForYes({ projects, onChanged }: { projects: ProjectSummary[] | null; onChanged: () => void }) {
  /** Shoots approved from here, kept on screen with Undo until you leave Home. */
  const [approved, setApproved] = useState<Record<string, { shoot: ProjectSummary; job: string; count: number }>>({});
  const ready = (projects ?? []).filter((p) => p.ready && !approved[p.id]);
  const shown = [...ready, ...Object.values(approved).map((a) => a.shoot)];
  if (shown.length === 0) return null;

  return (
    <section aria-labelledby="ready-title" className="grid gap-3">
      <h2 id="ready-title" className="cc-q-title">
        Ready for your yes
      </h2>
      {shown.map((shoot) => (
        <ReadyCard
          key={shoot.id}
          shoot={shoot}
          done={approved[shoot.id]}
          onApproved={(job, count) => {
            setApproved((now) => ({ ...now, [shoot.id]: { shoot, job, count } }));
            onChanged();
          }}
          onUndone={() => {
            setApproved((now) => {
              const next = { ...now };
              delete next[shoot.id];
              return next;
            });
            onChanged();
          }}
        />
      ))}
    </section>
  );
}

function ReadyCard({
  shoot,
  done,
  onApproved,
  onUndone,
}: {
  shoot: ProjectSummary;
  done?: { job: string; count: number };
  onApproved: (job: string, count: number) => void;
  onUndone: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kinds = waitingKinds(shoot);
  const toConfirm = shoot.ready?.toConfirm ?? 0;
  const posts = shoot.ready?.posts ?? kinds.length;
  const cover = shoot.coverPhotoId;

  async function approveAll() {
    if (working) return;
    setWorking(true);
    setError(null);
    const job = startJob(`Approve ${shoot.name}`);
    let count = 0;
    for (const kind of kinds) {
      const task = addTask(job, `Approving ${shoot.name}'s ${POST_NAME[kind]}`, {
        undo: async () => {
          await api(`/api/projects/${shoot.id}`, jsonRequest("PATCH", { [kind]: { approved: false } }));
          return true;
        },
      });
      try {
        await api(`/api/projects/${shoot.id}`, jsonRequest("PATCH", { [kind]: { approved: true } }));
        setTask(job, task, { state: "done", label: `Approved ${shoot.name}'s ${POST_NAME[kind]}` });
        count += 1;
      } catch (cause) {
        setTask(job, task, { state: "failed", label: `Couldn't approve ${shoot.name}'s ${POST_NAME[kind]}`, note: (cause as Error).message });
        setError((cause as Error).message);
      }
    }
    endJob(job, count ? `Approved ${count} ${count === 1 ? "post" : "posts"} for ${shoot.name}.` : "Nothing approved.", count === 0);
    window.dispatchEvent(new Event(SHOOTS_CHANGED));
    setWorking(false);
    if (count > 0) {
      companionReact("joy", "stage");
      onApproved(job, count);
    }
  }

  async function undo() {
    if (!done || working) return;
    setWorking(true);
    await undoJob(done.job);
    window.dispatchEvent(new Event(SHOOTS_CHANGED));
    setWorking(false);
    onUndone();
  }

  return (
    <article className="cc-card cc-appear !grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 max-[560px]:gap-3" aria-labelledby={`ready-${shoot.id}`}>
      {cover ? (
        // The cover he picked: the photo you marked best in Lightroom.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl(shoot.id, cover)} alt="" decoding="async" className="h-20 w-20 rounded-[14px] object-cover max-[560px]:h-14 max-[560px]:w-14" />
      ) : (
        <span className="cc-hrow-blank h-20 w-20 max-[560px]:h-14 max-[560px]:w-14" aria-hidden />
      )}
      <div className="grid gap-2">
        <h3 id={`ready-${shoot.id}`} className="m-0 font-display fs-17 font-bold leading-tight text-[var(--ink)]">
          {done ? `${shoot.name}: approved` : `${shoot.name} is ready`}
        </h3>
        {/* Swaps with a fade (cc-appear on a new key), never a jump. */}
        <p key={done ? "done" : "ask"} className="cc-appear m-0 fs-14.5 text-[var(--ink-muted)]">
          {done
            ? `${done.count === 1 ? "Your post is" : `All ${done.count} posts are`} in Approved, ready to post.`
            : toConfirm > 0
              ? `I wrote your ${list(kinds.map((k) => POST_NAME[k]))}. ${toConfirm === 1 ? "One name or number" : `${toConfirm} names or numbers`} I couldn't find in your notes ${toConfirm === 1 ? "needs" : "need"} your OK first.`
              : `I picked the cover and wrote your ${list(kinds.map((k) => POST_NAME[k]))}. ${posts === 1 ? "Approve it" : posts === 2 ? "Approve both" : `Approve all ${posts}`}, or look first?`}
        </p>
        {error && (
          <p role="alert" className="cc-rise m-0 text-sm text-red-700">
            {error}
          </p>
        )}
        {/* The main button goes last, on the right. */}
        <div key={done ? "done-actions" : "ask-actions"} className="cc-appear flex flex-wrap justify-end gap-2">
          {done ? (
            <>
              <button type="button" className={buttonClass("quiet")} disabled={working} onClick={() => void undo()}>
                {working ? "Undoing…" : "Undo"}
              </button>
              <Link href="/shoots#approved" transitionTypes={FORWARD} className={buttonClass("secondary")}>
                See it in Approved
              </Link>
            </>
          ) : (
            <>
              <Link href={`/projects/${shoot.id}`} transitionTypes={FORWARD} className={buttonClass(toConfirm > 0 ? "primary" : "secondary")}>
                Look first
              </Link>
              {toConfirm === 0 && (
                <button type="button" className={buttonClass("primary")} disabled={working} aria-busy={working} onClick={() => void approveAll()}>
                  {working ? "Approving…" : posts === 1 ? "Approve" : "Approve all"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
