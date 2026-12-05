import { PageMotion } from "@/components/PageMotion";
import { ReviewRedirect } from "@/components/ReviewRedirect";

export default function ReviewPage() {
  return (
    <PageMotion>
      <main className="mx-auto max-w-xl px-4 py-6 sm:py-10">
        <ReviewRedirect />
      </main>
    </PageMotion>
  );
}
