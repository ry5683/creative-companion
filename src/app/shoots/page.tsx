import { PageMotion } from "@/components/PageMotion";
import { PrivacyNote } from "@/components/PrivacyNote";
import { ProjectList } from "@/components/ProjectList";

/** Your shoots: every shoot, finished ones too, sorted into your own groups, with Delete and the voice tools. */
export default function ShootsPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <h1 className="cc-h !mb-2">Your shoots</h1>
        <p className="cc-sub">
          Every shoot you&apos;ve made, finished ones too. Turn a shoot into posts in your voice. You check everything, and nothing is
          published for you.
        </p>
        <PrivacyNote />
        <div className="mt-6 max-w-3xl">
          <ProjectList />
        </div>
      </main>
    </PageMotion>
  );
}
