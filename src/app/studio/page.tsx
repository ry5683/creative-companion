import { Suspense } from "react";
import { StudioVoice } from "@/components/StudioVoice";
import { PageMotion } from "@/components/PageMotion";

export default function StudioPage() {
  return (
    <PageMotion>
    <main className="mx-auto max-w-xl px-4 py-4 sm:py-8">
      <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
        <StudioVoice />
      </Suspense>
    </main>
    </PageMotion>
  );
}
