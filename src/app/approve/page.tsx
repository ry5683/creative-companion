import type { Metadata } from "next";
import { Suspense } from "react";
import { PageMotion } from "@/components/PageMotion";
import { ClientReview } from "@/components/ClientReview";
import { isReviewToken } from "@/lib/review";
import { openReview } from "@/lib/reviewServer";

type Props = { searchParams: Promise<{ t?: string }> };

/** A client's link is private: no search engine should list it. */
export const metadata: Metadata = { title: "Review your posts", robots: { index: false, follow: false } };

/**
 * A client's review link: the shoot's posts as they were shared, with
 * Approve and Ask for changes on each. No account is needed; the token in
 * the address is the only permission, and it expires (lib/reviewServer.ts).
 */
export default function ApprovePage({ searchParams }: Props) {
  return (
    <PageMotion>
      <main className="cc-main">
        <div className="mx-auto w-full max-w-2xl">
          <Suspense fallback={<p className="cc-sub">Opening the posts…</p>}>
            <Review searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
    </PageMotion>
  );
}

async function Review({ searchParams }: Props) {
  const { t } = await searchParams;
  const token = isReviewToken(t) ? t : null;
  // A broken or ended link shows the same message as one that never existed.
  const opened = token ? await openReview(token).catch(() => null) : null;
  return <ClientReview token={token} initial={opened} />;
}
