import { PageMotion } from "@/components/PageMotion";
import { SetupFlow } from "@/components/SetupFlow";

/** The setup: someone new picks their settings, one step at a time, before the tour. */
export default function SetupPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <SetupFlow />
      </main>
    </PageMotion>
  );
}
