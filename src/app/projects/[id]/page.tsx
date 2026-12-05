import { Suspense } from "react";
import { Workspace } from "@/components/Workspace";
import { PageMotion } from "@/components/PageMotion";

export default function ProjectPage() {
  return (
    <PageMotion>
    <main className="cc-main">
      <Suspense fallback={<p className="text-stone-600">Loading project…</p>}>
        <Workspace />
      </Suspense>
    </main>
    </PageMotion>
  );
}
