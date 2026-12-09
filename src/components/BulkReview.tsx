"use client";

import { useEffect, useRef, useState } from "react";
import { FIELD_NAME, type BulkChange } from "@/lib/bulkEdit";
import { BULK_REVIEW_EVENT, type BulkReviewRequest } from "@/lib/companion/bulkReview";
import { buttonClass } from "./ui";

const POST_NAME = { carousel: "Social post", blog: "Blog post", reel: "TikTok" } as const;

/**
 * The before/after list for a bulk edit (lib/bulkEdit.ts): every change he
 * worked out, each with a tick you can take off, then Keep or Don't change.
 * Nothing is saved until you keep them. Built on <dialog> like
 * ConfirmDialog, so focus stays inside and Escape says no.
 */
export function BulkReview() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [request, setRequest] = useState<BulkReviewRequest | null>(null);
  const [off, setOff] = useState<Set<number>>(new Set());

  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<BulkReviewRequest>).detail;
      setOff(new Set());
      setRequest(detail);
    };
    window.addEventListener(BULK_REVIEW_EVENT, open);
    return () => window.removeEventListener(BULK_REVIEW_EVENT, open);
  }, []);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (request && !el.open) el.showModal();
    else if (!request && el.open) el.close();
  }, [request]);

  const finish = (kept: BulkChange[] | null) => {
    request?.answer(kept);
    setRequest(null);
  };
  const changes = request?.changes ?? [];
  const keeping = changes.filter((_, i) => !off.has(i));

  return (
    <dialog
      ref={dialog}
      aria-labelledby="bulk-title"
      className="cc-confirm m-auto max-h-[min(44rem,calc(100dvh-2rem))] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-[var(--line)] bg-surface p-5 text-[var(--ink)] shadow-[var(--shadow-float)] backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault();
        finish(null);
      }}
    >
      <h2 id="bulk-title" className="m-0 font-display text-lg font-bold tracking-[-0.02em]">
        {request?.title}
      </h2>
      <p className="mt-1 mb-3 text-sm text-[var(--ink-muted)]">
        {changes.length === 1 ? "Here's the change." : `Here are ${changes.length} changes.`} Untick any you don&apos;t want. Posts already on the Calendar keep their words.
      </p>
      <ul className="m-0 grid list-none gap-3 p-0">
        {changes.map((change, i) => (
          <li key={`${change.projectId}-${change.kind}-${change.field}-${change.index ?? ""}`} className="cc-rise rounded-xl border border-[var(--line)] p-3">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-1"
                checked={!off.has(i)}
                onChange={() =>
                  setOff((now) => {
                    const next = new Set(now);
                    if (next.has(i)) next.delete(i);
                    else next.add(i);
                    return next;
                  })
                }
              />
              <span className="grid min-w-0 gap-1.5">
                <span className="fs-13 font-semibold">
                  {change.shootName} · {[POST_NAME[change.kind], FIELD_NAME[change.field], change.index !== undefined ? String(change.index + 1) : ""].filter(Boolean).join(" ")}
                </span>
                <span className="fs-13 whitespace-pre-wrap text-[var(--ink-muted)] line-through decoration-1">{clip(change.before, firstDifference(change.before, change.after))}</span>
                <span className="fs-14.5 whitespace-pre-wrap">{clip(change.after, firstDifference(change.before, change.after))}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {/* The main button goes last, on the right. */}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className={buttonClass("secondary")} onClick={() => finish(null)}>
          Don&apos;t change
        </button>
        <button type="button" className={buttonClass("primary")} disabled={keeping.length === 0} onClick={() => finish(keeping)}>
          {keeping.length === changes.length ? (changes.length === 1 ? "Keep it" : "Keep all") : `Keep ${keeping.length}`}
        </button>
      </div>
    </dialog>
  );
}

/** Where two texts start to differ. */
function firstDifference(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** A long post (a blog) shown around where it changes, so the change is in view. */
function clip(text: string, at: number): string {
  if (text.length <= 600) return text;
  const start = Math.max(0, at - 150);
  return `${start > 0 ? "…" : ""}${text.slice(start, start + 600).trim()}${start + 600 < text.length ? "…" : ""}`;
}
