import { ProjectList } from "@/components/ProjectList";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-stone-900">Creative Companion</h1>
        <p className="mt-2 text-stone-600">
          Turn a wedding you photographed into a narrative, an Instagram carousel and a blog draft. You confirm the
          facts, you edit everything, and nothing is published for you.
        </p>
        <p className="mt-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-600">
          Your projects are stored on this computer. To write drafts, the photos, details and notes you add to a
          project are sent to Anthropic&apos;s Claude. Where voice notes are transcribed is shown below.
        </p>
      </header>
      <ProjectList />
    </main>
  );
}
