import { HomeSummary } from "@/components/HomeSummary";
import { PrivacyNote } from "@/components/PrivacyNote";
import { ProjectList } from "@/components/ProjectList";
import { PageMotion } from "@/components/PageMotion";

export default function Home() {
  return (
    <PageMotion>
    <main className="mx-auto max-w-xl px-4 py-6 sm:py-10">
      <HomeSummary />
      <header className="mb-6 sm:mb-8">
        <h2 className="text-2xl font-bold text-stone-900">Your shoots</h2>
        <p className="mt-2 text-stone-600">
          Turn a shoot into posts in your voice. You check everything, and nothing is published for you.
        </p>
        <PrivacyNote />
      </header>
      <ProjectList />
    </main>
    </PageMotion>
  );
}
