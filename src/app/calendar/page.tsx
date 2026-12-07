import { CalendarView } from "@/components/CalendarView";
import { PageMotion } from "@/components/PageMotion";

/** The calendar (Studio): posts going out on their own, and what already went out. */
export default function CalendarPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <CalendarView />
      </main>
    </PageMotion>
  );
}
