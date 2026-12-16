import { HomeSummary } from "@/components/HomeSummary";
import { NewHomePage } from "@/components/home/NewHomePage";
import { PageMotion } from "@/components/PageMotion";
import { PlanNudge } from "@/components/PlanNudge";
import { QuickStartCard } from "@/components/QuickStart";
import { newHomeOn } from "@/lib/newHome";

/**
 * Home. In a build with NEXT_PUBLIC_CC_NEW_HOME=on it is the new Home (one
 * shoot's line with its post, blog and Reel, signed in place:
 * components/home/NewHome.tsx). A browser that opened /new-look gets it too:
 * proxy.ts sends its "/" to /new-home. Otherwise it is what it has been: what's
 * waiting for you, the card that learns your voice, and a line for the week.
 */
export default function Home() {
  if (newHomeOn()) {
    return <NewHomePage />;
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
