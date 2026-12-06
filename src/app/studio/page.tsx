import { Suspense } from "react";
import { StudioVoice } from "@/components/StudioVoice";
import { PageMotion } from "@/components/PageMotion";

/** Brand voice: samples of your published writing and the profile made from them. */
export default function StudioPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <div className="mx-auto max-w-3xl">
          <Suspense fallback={<p className="cc-sub">Loading…</p>}>
            <StudioVoice />
          </Suspense>
        </div>
      </main>
    </PageMotion>
  );
}
