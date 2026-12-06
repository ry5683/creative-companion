import { NewShoot } from "@/components/NewShoot";
import { PageMotion } from "@/components/PageMotion";

/** New shoot, in the browser (the way in for anything not from Lightroom or Resolve). */
export default function NewShootPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <NewShoot />
      </main>
    </PageMotion>
  );
}
