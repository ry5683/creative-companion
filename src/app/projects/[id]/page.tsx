import { Suspense } from "react";
import { Workspace } from "@/components/Workspace";

export default function ProjectPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-4 sm:py-8">
      <Suspense fallback={<p className="text-stone-600">Loading project…</p>}>
        <Workspace />
      </Suspense>
    </main>
  );
}
