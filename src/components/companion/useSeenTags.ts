"use client";

import { useEffect } from "react";
import type { Project } from "@/lib/types";

/**
 * Marks every photo of this shoot on screen with what is in it
 * (`data-companion-seen="cat,coffee cup"`), so the companion can react to
 * what he sees (pet.ts). Done here, by the photo's address, so every place
 * that shows a photo (previews, slides, the reel, Photos and notes) is
 * covered without each one knowing about it.
 */
export function useSeenTags(project: Project | null): void {
  const id = project?.id;
  // Only the parts that matter, so typing elsewhere doesn't rescan.
  const key = project ? project.photos.map((p) => `${p.id}=${(p.seen ?? []).join(",")}`).join(";") : "";
  useEffect(() => {
    if (!id || !key) return;
    const seen = new Map<string, string>();
    for (const pair of key.split(";")) {
      const [photoId = "", nouns = ""] = pair.split("=");
      if (nouns) seen.set(photoId, nouns);
    }
    if (seen.size === 0) return;
    const marker = `/api/projects/${id}/photos/`;
    const tag = () => {
      for (const img of document.querySelectorAll<HTMLImageElement>(`img[src*="${marker}"]`)) {
        const photoId = img.getAttribute("src")?.split(marker)[1]?.split(/[/?#]/)[0] ?? "";
        const nouns = seen.get(photoId);
        if (nouns) {
          if (img.dataset.companionSeen !== nouns) img.dataset.companionSeen = nouns;
        } else if (img.dataset.companionSeen !== undefined) delete img.dataset.companionSeen;
      }
    };
    tag();
    let queued = 0;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        tag();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(queued);
    };
  }, [id, key]);
}
