import { Suspense } from "react";
import { Workspace } from "@/components/Workspace";
import { PageMotion, SameKindPageMotion } from "@/components/PageMotion";

/** One shoot: the review desk where drafts are written, checked, changed and approved (components/Workspace.tsx). */
export default function ProjectPage() {
  return (
    <PageMotion>
    <main className="cc-main">
      <Suspense fallback={<p className="text-stone-600">Loading project…</p>}>
        <SameKindPageMotion>
          <Workspace />
        </SameKindPageMotion>
      </Suspense>
    </main>
    </PageMotion>
  );
}
