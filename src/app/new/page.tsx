import { NewShoot } from "@/components/NewShoot";
import { PageMotion } from "@/components/PageMotion";

/** New shoot, in the browser (the way in for anything not from Lightroom or Resolve). */
export default function NewShootPage() {
  return (
    <PageMotion>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
        <NewShoot />
      </main>
    </PageMotion>
  );
}
