import { ApprovedView } from "@/components/ApprovedView";
import { PageMotion } from "@/components/PageMotion";

export default function ApprovedPage() {
  return (
    <PageMotion>
      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
        <header className="mb-6 sm:mb-8">
          <h1 className="text-4xl font-bold text-stone-900 sm:text-5xl">Approved</h1>
          <p className="mt-2 text-stone-600">Every post you&apos;ve said yes to, ready to copy again.</p>
        </header>
        <ApprovedView />
      </main>
    </PageMotion>
  );
}
