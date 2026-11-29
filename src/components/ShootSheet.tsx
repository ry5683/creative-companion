"use client";

import { useEffect, useRef } from "react";
import type { Project } from "@/lib/types";
import { CloseIcon } from "./icons";
import { QuestionPanel } from "./QuestionPanel";
import { ContextSection, PhotosSection } from "./sections";
import { Button } from "./ui";
import { usePresence } from "./usePresence";
import type { WorkspaceActions } from "./Workspace";

/**
 * What the drafts are written from: photos, confirmed details, notes and the
 * companion's questions. Kept out of the way in a sheet, so the panel itself
 * stays about the drafts. Full screen on a phone, sliding in from the right
 * on wider windows.
 */
export function ShootSheet({
  open,
  onClose,
  project,
  actions,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  actions: WorkspaceActions;
  onError: (message: string) => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // Photos already here show at once; ones arriving while the sheet is open slide in.
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => sheetRef.current?.setAttribute("data-sheet-settled", ""), 700);
    return () => clearTimeout(timer);
  }, [open]);

  // It slides in from the side and back out, with the shade fading behind it.
  const presence = usePresence(open, 300);
  if (!presence.mounted) return null;
  const leaving = presence.leaving;

  return (
    <div
      ref={sheetRef}
      data-guide={leaving ? undefined : "sheet"}
      className={`fixed inset-0 z-30 flex justify-end ${leaving ? "pointer-events-none" : ""}`}
      role={leaving ? undefined : "dialog"}
      aria-modal={leaving ? undefined : true}
      aria-labelledby="sheet-title"
    >
      <button
        type="button"
        aria-label="Close"
        className={`absolute inset-0 bg-black/30 ${leaving ? "cc-shade-out" : "cc-shade-in"}`}
        onClick={onClose}
      />
      <div
        className={`relative flex h-full w-full flex-col bg-surface shadow-[var(--shadow-float)] sm:max-w-xl sm:rounded-l-2xl ${
          leaving ? "cc-sheet-out" : "cc-sheet-in"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-surface/70 px-4 py-3">
          <div>
            <h2 id="sheet-title" className="text-base font-semibold text-stone-900">
              Photos and notes
            </h2>
            <p className="text-xs text-stone-500">Everything the drafts are written from.</p>
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            aria-label="Close photos and notes"
            className="flex h-11 w-11 items-center justify-center rounded-md text-stone-600 hover:bg-stone-100 sm:h-9 sm:w-9"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
          <PhotosSection project={project} actions={actions} onError={onError} />
          <ContextSection project={project} actions={actions} />
          <QuestionPanel project={project} actions={actions} />
        </div>
        <div className="border-t border-surface/70 p-3">
          <Button variant="primary" className="w-full" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
