import { HomeSummary } from "@/components/HomeSummary";
import { PageMotion } from "@/components/PageMotion";
import { PlanNudge } from "@/components/PlanNudge";
import { QuickStartCard } from "@/components/QuickStart";

/** Home: what's waiting for you (Home is the review list), the card that learns your voice until he knows it, and a line for the week. */
export default function Home() {
  return (
    <PageMotion>
      <main className="cc-main">
        <PlanNudge />
        <HomeSummary voiceCard={<QuickStartCard />} />
      </main>
    </PageMotion>
  );
}
