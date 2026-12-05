import { PageMotion } from "@/components/PageMotion";
import { ReviewList } from "@/components/ReviewList";

export default function ReviewPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <ReviewList />
      </main>
    </PageMotion>
  );
}
