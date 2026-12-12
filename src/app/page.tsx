import { HomeSummary } from "@/components/HomeSummary";
import { PageMotion } from "@/components/PageMotion";
import { PlanNudge } from "@/components/PlanNudge";
import { HomeAsk } from "@/components/BusinessCard";

/** Home: what's waiting for you (Home is the review list), one ask (your business, then your voice), and a line for the week. */
export default function Home() {
  return (
    <PageMotion>
      <main className="cc-main">
        <PlanNudge />
        <HomeSummary voiceCard={<HomeAsk />} />
      </main>
    </PageMotion>
  );
}
