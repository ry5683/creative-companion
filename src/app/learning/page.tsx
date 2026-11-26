import { Suspense } from "react";
import { LearningView } from "@/components/LearningView";
import { PageMotion } from "@/components/PageMotion";

export default function LearningPage() {
  return (
    <PageMotion>
    <main className="mx-auto max-w-xl px-4 py-4 sm:py-8">
      <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
        <LearningView />
      </Suspense>
    </main>
    </PageMotion>
  );
}
