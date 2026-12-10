"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonClass } from "./ui";

/**
 * Asks before something that can't be undone, in the app's own look
 * instead of the browser's confirm box. Built on <dialog>, so focus stays
 * inside it and Escape closes it. Focus starts on the safe choice, which
 * sits on the left; the action itself is on the right.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busyLabel,
  cancelLabel = "Cancel",
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  /** Shown on the action while it runs. */
  busyLabel: string;
  cancelLabel?: string;
  /** Runs the action. A thrown error is shown in the dialog, which stays open. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setError(null);
      el.showModal();
      cancel.current?.focus();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      className="cc-confirm m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-[var(--line)] bg-surface p-5 text-[var(--ink)] shadow-[var(--shadow-float)] backdrop:bg-black/40"
      onCancel={(event) => {
        // Escape: closes unless the action is already running.
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        // A click on the shade outside the box closes it, like Cancel.
        if (event.target === dialog.current && !busy) onClose();
      }}
    >
      <h2 id="confirm-title" className="m-0 font-display text-lg font-bold tracking-[-0.02em]">
        {title}
      </h2>
      <div id="confirm-body" className="mt-2 text-sm leading-relaxed text-stone-700">
        {children}
      </div>
      {error && (
        <p className="cc-rise mt-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button ref={cancel} type="button" className={buttonClass("secondary")} disabled={busy} onClick={onClose}>
          {cancelLabel}
        </button>
        <Button className="cc-b-danger" disabled={busy} onClick={() => void confirm()}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
