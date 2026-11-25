import { PrivacyNote } from "@/components/PrivacyNote";
import { ProjectList } from "@/components/ProjectList";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
      <header className="mb-6 sm:mb-8">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Creative Companion</h1>
        <p className="mt-2 text-stone-600">
          Turn a wedding you photographed into a narrative, an Instagram carousel and a blog draft. You confirm the
          facts, you edit everything, and nothing is published for you.
        </p>
        <PrivacyNote />
      </header>
      <ProjectList />
    </main>
  );
}
