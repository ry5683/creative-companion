import { HomeSummary } from "@/components/HomeSummary";
import { PrivacyNote } from "@/components/PrivacyNote";
import { ProjectList } from "@/components/ProjectList";
import { PageMotion } from "@/components/PageMotion";
import { QuickStartCard } from "@/components/QuickStart";

/** Home: what's waiting for you (Home is the review list), then all your shoots, folded away. */
export default function Home() {
  return (
    <PageMotion>
      <main className="cc-main">
        <QuickStartCard />
        <HomeSummary />
        {/* Every shoot, finished ones too, with Delete and the voice tools: folded away, since what needs you is above. */}
        <details className="cc-past mt-10 border-t border-stone-200 pt-8">
          <summary className="font-display text-[20px]">All your shoots</summary>
          <p className="cc-sub mt-2">
            Turn a shoot into posts in your voice. You check everything, and nothing is published for you.
          </p>
          <PrivacyNote />
          <div className="mt-5 max-w-2xl">
            <ProjectList />
          </div>
        </details>
      </main>
    </PageMotion>
  );
}
