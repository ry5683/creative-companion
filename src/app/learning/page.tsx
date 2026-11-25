import { Suspense } from "react";
import { LearningView } from "@/components/LearningView";

export default function LearningPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-4 sm:py-8">
      <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
        <LearningView />
      </Suspense>
    </main>
  );
}
