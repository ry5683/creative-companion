import { HomeSummary } from "@/components/HomeSummary";
import { PageMotion } from "@/components/PageMotion";
import { PlanNudge } from "@/components/PlanNudge";
import { QuickStartCard } from "@/components/QuickStart";

/** Home: what's waiting for you (Home is the review list), this week, and the way to all your shoots (/shoots). */
export default function Home() {
  return (
    <PageMotion>
      <main className="cc-main">
        <QuickStartCard />
        <PlanNudge />
        <HomeSummary />
      </main>
    </PageMotion>
  );
}
