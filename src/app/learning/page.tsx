import { Suspense } from "react";
import { LearningView } from "@/components/LearningView";
import { PageMotion } from "@/components/PageMotion";

/** What I've learned: the preferences and voice the companion has learned, to check, edit or forget. */
export default function LearningPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <Suspense fallback={<p className="cc-sub">Loading…</p>}>
          <LearningView />
        </Suspense>
      </main>
    </PageMotion>
  );
}
