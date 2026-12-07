import { Suspense } from "react";
import { PageMotion } from "@/components/PageMotion";
import { ResultPostView } from "@/components/ResultPostView";

/** One published post's results, each number a link to its own page. */
export default function ResultPostPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <Suspense fallback={<p className="cc-sub">Loading…</p>}>
          <ResultPostView />
        </Suspense>
      </main>
    </PageMotion>
  );
}
