"use client";

import { ViewTransition, startTransition, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { ago } from "@/lib/admin/board";
import type { FeedbackInbox, FeedbackItem } from "@/lib/admin/types";

/**
 * The feedback inbox: every note people send from the Feedback button, with
 * who sent it and the page it came from. Mark one done and it slides out to
 * Done, where it can be opened again. Notes are still emailed too.
 */
export function FeedbackSection({ onOpenCount }: { onOpenCount: (open: number) => void }) {
  const [showDone, setShowDone] = useState(false);
  const [inbox, setInbox] = useState<(FeedbackInbox & { sample: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(
    (done: boolean) =>
      api<FeedbackInbox & { sample: boolean }>(`/api/admin/feedback${done ? "?done=1" : ""}`)
        .then((next) => {
          startTransition(() => setInbox(next));
          onOpenCount(next.open);
          setError(null);
        })
        .catch((e: Error) => setError(e.message)),
    [onOpenCount],
  );

  useEffect(() => {
    void load(showDone);
  }, [load, showDone]);

  async function mark(item: FeedbackItem, done: boolean) {
    setBusy(item.id);
    try {
      await api("/api/admin/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: item.id, done }) });
      // The note leaves this list with a short slide (the view transition), then the counts update.
      startTransition(() =>
        setInbox((now) =>
          now
            ? { ...now, items: now.items.filter((i) => i.id !== item.id), open: now.open + (done ? -1 : 1), done: now.done + (done ? 1 : -1) }
            : now,
        ),
      );
      onOpenCount((inbox?.open ?? 1) + (done ? -1 : 1));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show">
        <button type="button" aria-pressed={!showDone} onClick={() => setShowDone(false)} className={`cc-b cc-b-sm ${!showDone ? "cc-b-pri" : "cc-b-ghost"}`}>
          To read <span className="tabular-nums opacity-75">{inbox?.open ?? ""}</span>
        </button>
        <button type="button" aria-pressed={showDone} onClick={() => setShowDone(true)} className={`cc-b cc-b-sm ${showDone ? "cc-b-pri" : "cc-b-ghost"}`}>
          Done <span className="tabular-nums opacity-75">{inbox?.done ?? ""}</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="m-0 cc-rise text-[var(--danger)]">
          {error}
        </p>
      )}

      {inbox && inbox.items.length === 0 && (
        <p className="m-0 cc-rise fs-14 text-[var(--ink-muted)]">{showDone ? "Nothing marked done yet." : "All read. New notes land here as people send them."}</p>
      )}

      <ul className="m-0 grid list-none gap-3 p-0">
        {inbox?.items.map((item) => (
          <ViewTransition key={item.id} enter="cc-pane" exit="cc-pane" update="cc-glide" default="none">
            <li className="cc-card cc-loaded gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 fs-13">
                <b className="min-w-0 truncate font-semibold text-[var(--ink)]">{item.email ?? "Account deleted"}</b>
                <span className="text-[var(--ink-muted)]">
                  {ago(item.createdAt)} · from <code className="fs-12.5">{item.page}</code>
                </span>
              </div>
              <p className="m-0 whitespace-pre-wrap fs-15 leading-relaxed text-[var(--ink)]">{item.message}</p>
              <div className="cc-actions gap-2">
                {item.email && (
                  <a className="cc-b cc-b-sm cc-b-ghost" href={`mailto:${item.email}?subject=${encodeURIComponent("About your Creative Companion feedback")}`}>
                    Reply by email
                  </a>
                )}
                <button type="button" className="cc-b cc-b-sm cc-b-pri" disabled={busy === item.id} onClick={() => void mark(item, !showDone)}>
                  {showDone ? "Move back to To read" : "Mark done"}
                </button>
              </div>
            </li>
          </ViewTransition>
        ))}
      </ul>
    </div>
  );
}
