import { Suspense } from "react";
import { LearningView } from "@/components/LearningView";
import { PageMotion } from "@/components/PageMotion";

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
