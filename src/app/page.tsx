import { Instrument_Serif } from "next/font/google";
import { Suspense } from "react";
import { HomeSummary } from "@/components/HomeSummary";
import { NewHome } from "@/components/home/NewHome";
import { PageMotion } from "@/components/PageMotion";
import { PlanNudge } from "@/components/PlanNudge";
import { QuickStartCard } from "@/components/QuickStart";
import { newHomeOn } from "@/lib/newHome";
import "@/components/home/new-home.css";

// The new Home's headline and the companion's voice. Not fetched ahead unless the new Home is on.
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument-serif", display: "swap", preload: false });

/**
 * Home. In a build with NEXT_PUBLIC_CC_NEW_HOME=on it is the new Home (one
 * shoot's line with its post, blog and Reel, signed in place:
 * components/home/NewHome.tsx). Otherwise it is what it has been: what's
 * waiting for you, the card that learns your voice, and a line for the week.
 */
export default function Home() {
  if (newHomeOn()) {
    return (
      <div className={`nh-page ${serif.variable}`}>
        {/* It reads ?shoot= from the address, which isn't known while prerendering. */}
        <Suspense fallback={null}>
          <NewHome />
        </Suspense>
      </div>
    );
  }
  return (
    <PageMotion>
      <main className="cc-main">
        <PlanNudge />
        <HomeSummary voiceCard={<QuickStartCard />} />
      </main>
    </PageMotion>
  );
}
