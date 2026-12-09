import { PageMotion } from "@/components/PageMotion";
import { ShootsView } from "@/components/ShootsView";

/** Shoots: To review, Approved, All, and Planned (the calendar) once planning is on. */
export default function ShootsPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <ShootsView />
      </main>
    </PageMotion>
  );
}
