import Link from "next/link";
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
        <p className="mt-3 text-sm">
          <Link href="/studio" className="font-medium text-stone-800 underline">
            Brand voice
          </Link>
          <span className="text-stone-500"> — optional: teach the app how your studio writes.</span>
        </p>
      </header>
      <ProjectList />
    </main>
  );
}
