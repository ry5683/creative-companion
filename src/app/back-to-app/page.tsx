import type { Metadata } from "next";
import { Suspense } from "react";
import { CompanionMark } from "@/components/icons";
import { PageMotion } from "@/components/PageMotion";

type Props = { searchParams: Promise<{ plan?: string }> };

export const metadata: Metadata = { title: "Back to the app", robots: { index: false, follow: false } };

/**
 * Where Stripe ends inside the iPhone app's Safari sheet (lib/billing/stripe.ts
 * returnUrl): the sheet has its own cookies, so it can't show the Plan page.
 * Tapping Done closes it, and the app reads the plan from Stripe (lib/planClient.ts).
 */
export default function BackToApp({ searchParams }: Props) {
  return (
    <PageMotion>
      <main className="cc-main">
        <div className="cc-sgn">
          <div className="cc-sgcard">
            <CompanionMark className="h-14 w-14" draw />
            <Suspense fallback={<Said plan={undefined} />}>
              <Words searchParams={searchParams} />
            </Suspense>
          </div>
        </div>
      </main>
    </PageMotion>
  );
}

async function Words({ searchParams }: Props) {
  return <Said plan={(await searchParams).plan} />;
}

function Said({ plan }: { plan: string | undefined }) {
  const said =
    plan === "welcome"
      ? { title: "You're all set", text: "Thank you. Tap Done to go back to Creative Companion." }
      : plan === "not-now"
        ? { title: "Nothing was charged", text: "Tap Done to go back to Creative Companion." }
        : { title: "All saved", text: "Tap Done to go back to Creative Companion." };
  return (
    <>
      <h1>{said.title}</h1>
      <p className="cc-sg-tag">{said.text}</p>
    </>
  );
}
