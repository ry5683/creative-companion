import { HomeSummary } from "@/components/HomeSummary";
import { PrivacyNote } from "@/components/PrivacyNote";
import { ProjectList } from "@/components/ProjectList";
import { PageMotion } from "@/components/PageMotion";

/** Home: what's waiting for you, then all your shoots. */
export default function Home() {
  return (
    <PageMotion>
      <main className="cc-main">
        <HomeSummary />
        <section className="mt-10 border-t border-stone-200 pt-8" aria-labelledby="your-shoots">
          <h2 id="your-shoots" className="font-display text-[22px] font-bold text-stone-900">
            All your shoots
          </h2>
          <p className="cc-sub mt-1">
            Turn a shoot into posts in your voice. You check everything, and nothing is published for you.
          </p>
          <PrivacyNote />
          <div className="mt-5 max-w-2xl">
            <ProjectList />
          </div>
        </section>
      </main>
    </PageMotion>
  );
}
