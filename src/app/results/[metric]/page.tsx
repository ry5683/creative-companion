import { Suspense } from "react";
import { MetricView } from "@/components/MetricView";
import { PageMotion } from "@/components/PageMotion";

/** One number's own page: what it means, how it's going, where it's strongest and what helps. */
export default function MetricPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <Suspense fallback={<p className="cc-sub">Loading…</p>}>
          <MetricView />
        </Suspense>
      </main>
    </PageMotion>
  );
}
