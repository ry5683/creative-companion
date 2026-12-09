import { PageMotion } from "@/components/PageMotion";
import { YouView } from "@/components/YouView";

/** You: Teach me, Settings, your plan, help and the tour, Feedback and Sign out. The phone's last tab; a computer has the same lines in the menu under your photo. */
export default function YouPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <YouView />
      </main>
    </PageMotion>
  );
}
