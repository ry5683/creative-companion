import { PageMotion } from "@/components/PageMotion";
import { PlanView } from "@/components/PlanSection";

/** Your plan: what you're on, what you've used, the plans side by side, and billing (Stripe). */
export default function PlanPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <PlanView />
      </main>
    </PageMotion>
  );
}
