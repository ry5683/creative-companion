import { Suspense } from "react";
import { Workspace } from "@/components/Workspace";
import { PageMotion } from "@/components/PageMotion";

export default function ProjectPage() {
  return (
    <PageMotion>
    <main className="mx-auto max-w-xl px-4 py-6 sm:py-10 lg:max-w-2xl">
      <Suspense fallback={<p className="text-stone-600">Loading project…</p>}>
        <Workspace />
      </Suspense>
    </main>
    </PageMotion>
  );
}
