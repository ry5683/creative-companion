import { PageMotion } from "@/components/PageMotion";
import { QuickStart } from "@/components/QuickStart";

/** The first five minutes: show the companion how you write and see a caption in your voice. */
export default function StartPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <QuickStart />
      </main>
    </PageMotion>
  );
}
