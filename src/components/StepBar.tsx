"use client";

import { useEffect, useRef } from "react";
import type { Project } from "@/lib/types";
import { useHosted } from "@/lib/useHosted";

/** Where each step's card is on the page; Card ids in sections.tsx match. */
export const STEP_IDS = {
  photos: "step-photos",
  details: "step-details",
  narrative: "step-narrative",
  carousel: "step-carousel",
  blog: "step-blog",
  export: "step-export",
} as const;

type Step = { id: string; label: string; done: boolean };

function steps(project: Project): Step[] {
  const hasContext = project.details.some((d) => d.value.trim()) || project.notes.some((n) => n.text.trim());
  return [
    { id: STEP_IDS.photos, label: "Photos", done: project.photos.length > 0 },
    { id: STEP_IDS.details, label: "Details", done: hasContext },
    { id: STEP_IDS.narrative, label: "Story", done: !!project.narrative?.approved },
    { id: STEP_IDS.carousel, label: "Carousel", done: !!project.carousel?.approved },
    { id: STEP_IDS.blog, label: "Blog", done: !!project.blog?.approved },
    { id: STEP_IDS.export, label: "Export", done: !!project.firstExportedAt },
  ];
}

/**
 * The six steps, always in reach at the top of the page: a tick for each one
 * that is done, and the next one to do picked out. Tapping a step jumps to it,
 * which matters most on a phone, where the page is long.
 */
export function StepBar({ project }: { project: Project }) {
  const hosted = useHosted();
  const all = steps(project);
  const next = all.find((step) => !step.done)?.id;
  const list = useRef<HTMLOListElement>(null);

  // Bring the next step into view, so on a phone it is never hidden off the edge.
  useEffect(() => {
    const target = list.current?.querySelector<HTMLElement>('[aria-current="step"]');
    const box = list.current;
    if (!target || !box) return;
    box.scrollTo({ left: Math.max(0, target.offsetLeft - box.clientWidth / 3), behavior: "smooth" });
  }, [next]);
  return (
    <nav
      aria-label="Steps"
      className={`sticky ${hosted ? "top-14" : "top-0"} z-[5] -mx-4 border-b border-stone-200 bg-stone-50/95 px-4 py-2 backdrop-blur`}
    >
      {/* On a phone the steps scroll sideways; the fade on the right shows there is more. */}
      <ol
        ref={list}
        className="flex gap-1 overflow-x-auto [mask-image:linear-gradient(to_right,black_85%,transparent)] [scrollbar-width:none] sm:[mask-image:none]"
      >
        {all.map((step, index) => (
          <li key={step.id} className="shrink-0">
            <a
              href={`#${step.id}`}
              aria-current={step.id === next ? "step" : undefined}
              className={`flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm sm:min-h-9 ${
                step.id === next
                  ? "bg-stone-900 font-medium text-white"
                  : step.done
                    ? "text-emerald-800 hover:bg-stone-100"
                    : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              <span aria-hidden>{step.done ? "✓" : index + 1}</span>
              {step.label}
              {step.done && <span className="sr-only">(done)</span>}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
