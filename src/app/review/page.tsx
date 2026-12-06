import { PageMotion } from "@/components/PageMotion";
import { ReviewList } from "@/components/ReviewList";

/** Review: the shoots with drafts waiting for you. */
export default function ReviewPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <ReviewList />
      </main>
    </PageMotion>
  );
}
