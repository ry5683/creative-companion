import { PrivacyNote } from "@/components/PrivacyNote";
import { ProjectList } from "@/components/ProjectList";
import { PageMotion } from "@/components/PageMotion";

export default function Home() {
  return (
    <PageMotion>
    <main className="mx-auto max-w-xl px-4 py-6 sm:py-10">
      <header className="mb-6 sm:mb-8">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Your shoots</h1>
        <p className="mt-2 text-stone-600">
          Turn a shoot into a story, an Instagram carousel, a blog post and a TikTok Reel script. You confirm the
          facts, you edit everything, and nothing is published for you.
        </p>
        <PrivacyNote />
      </header>
      <ProjectList />
    </main>
    </PageMotion>
  );
}
