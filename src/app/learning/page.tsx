import { Suspense } from "react";
import { TeachMe } from "@/components/TeachMe";
import { PageMotion } from "@/components/PageMotion";

/** Teach me: your samples, how you sound, and the habits the companion follows, to check, edit or forget. */
export default function TeachMePage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <Suspense fallback={<p className="cc-sub">Loading…</p>}>
          <TeachMe />
        </Suspense>
      </main>
    </PageMotion>
  );
}
