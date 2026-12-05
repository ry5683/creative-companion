import { ApprovedView } from "@/components/ApprovedView";
import { PageMotion } from "@/components/PageMotion";

export default function ApprovedPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <ApprovedView />
      </main>
    </PageMotion>
  );
}
