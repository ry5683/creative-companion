"use client";

import Link from "next/link";
import { useFeature } from "@/lib/useFeatures";
import { ApprovedView } from "./ApprovedView";
import { CalendarView } from "./CalendarView";
import { PlusIcon } from "./icons";
import { useWaitingState } from "./NavTabs";
import { FORWARD } from "./PageMotion";
import { ProjectList } from "./ProjectList";
import { SideSections, type SideSection } from "./SideSections";
import { buttonClass } from "./ui";

/**
 * Shoots: everything you've made, in one place, in parts you move between
 * sideways (like Settings):
 *
 * - To review: the shoots with posts waiting for you (the same ones Home counts);
 * - Approved: every post you've said yes to (it used to be its own page, /approved);
 * - All: every shoot, sorted into your groups;
 * - Planned: the calendar (/calendar before), only once planning posts works
 *   end to end (lib/readiness.ts), the same switch as before.
 *
 * The old addresses lead here (next.config.ts), so links in emails and
 * notifications still land on the right part.
 */
export function ShootsView() {
  const planning = useFeature("planReminders");
  const { n } = useWaitingState();
  const sections: SideSection[] = [
    { id: "review", title: n > 0 ? `To review ${n}` : "To review", content: <ProjectList show="review" /> },
    { id: "approved", title: "Approved", guide: "shoots-approved", content: <ApprovedView embedded /> },
    { id: "all", title: "All", guide: "shoots-all", content: <ProjectList show="all" /> },
    ...(planning ? [{ id: "planned", title: "Planned", content: (
          <div data-guide="planned">
            <CalendarView embedded />
          </div>
        ) }] : []),
  ];
  return (
    <div>
      <header className="flex max-w-3xl flex-wrap items-center justify-between gap-3">
        <h1 className="cc-h !mb-0">Shoots</h1>
        <Link href="/new" transitionTypes={FORWARD} className={buttonClass("secondary")}>
          <PlusIcon />
          New shoot
        </Link>
      </header>
      <div className="mt-4 max-w-3xl">
        <SideSections label="Shoots" sections={sections} />
      </div>
    </div>
  );
}
