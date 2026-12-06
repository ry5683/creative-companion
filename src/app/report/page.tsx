import { Suspense } from "react";
import { MonthlyReportView } from "@/components/MonthlyReportView";
import { PageMotion } from "@/components/PageMotion";

/** The monthly report (Studio): a month of your work read back to you, for you or for one client (?creator=). */
export default function ReportPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <Suspense fallback={<p className="cc-sub">Loading…</p>}>
          <MonthlyReportView />
        </Suspense>
      </main>
    </PageMotion>
  );
}
