"use client";

import { useEffect, useRef } from "react";
import type { Project } from "@/lib/types";
import { CloseIcon } from "./icons";
import { QuestionPanel } from "./QuestionPanel";
import { ContextSection, PhotosSection } from "./sections";
import { Button } from "./ui";
import type { WorkspaceActions } from "./Workspace";

/**
 * What the drafts are written from: photos, confirmed details, notes and the
 * companion's questions. Kept out of the way in a sheet, so the panel itself
 * stays about the drafts. Full screen on a phone, sliding in from the right
 * on wider windows.
 */
export function WeddingSheet({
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

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-30 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative flex h-full w-full flex-col bg-stone-50/95 shadow-2xl backdrop-blur-xl sm:max-w-xl sm:rounded-l-3xl">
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
            className="flex h-11 w-11 items-center justify-center rounded-full text-stone-600 hover:bg-surface/70 sm:h-9 sm:w-9"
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
