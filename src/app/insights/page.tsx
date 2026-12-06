import { InsightsView } from "@/components/InsightsView";
import { PageMotion } from "@/components/PageMotion";

/** Insights (founder only): the website-to-returning funnel, counted without cookies or trackers. */
export default function InsightsPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <InsightsView />
      </main>
    </PageMotion>
  );
}
