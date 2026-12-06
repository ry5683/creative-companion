import { ApprovedView } from "@/components/ApprovedView";
import { PageMotion } from "@/components/PageMotion";

/** Approved: every post you have approved, newest first, grouped by when. */
export default function ApprovedPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <ApprovedView />
      </main>
    </PageMotion>
  );
}
