import { Suspense } from "react";
import { PageMotion } from "@/components/PageMotion";
import { ResultsView } from "@/components/ResultsView";

/** Results (Studio): how your posts are doing, every number a link to its own page. */
export default function ResultsPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <Suspense fallback={<p className="cc-sub">Loading…</p>}>
          <ResultsView />
        </Suspense>
      </main>
    </PageMotion>
  );
}
