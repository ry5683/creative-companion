import Link from "next/link";
import { Suspense } from "react";
import { CompanionMark } from "@/components/icons";
import { SignInForm } from "@/components/SignInForm";
import { PageMotion } from "@/components/PageMotion";

type Props = { searchParams: Promise<{ error?: string; reason?: string }> };

/**
 * Sign-in (hosted only): enter your email and get a sign-in link.
 * `?error=link` means a sign-in link did not work (expired or already used); `?reason=idle` means you were signed out after a while away.
 */
export default function SignIn({ searchParams }: Props) {
  return (
    <PageMotion>
      <main className="cc-main">
        <div className="cc-sgn">
          <div className="cc-sgcard">
            <CompanionMark className="h-14 w-14" draw />
            <h1>Sign in to Creative Companion</h1>
            <p className="cc-sg-tag">Right beside you, every shoot.</p>
            <Suspense fallback={<SignInForm />}>
              <Form searchParams={searchParams} />
            </Suspense>
          </div>
          <p className="cc-sgfoot">
            <Link href="/privacy" transitionTypes={["nav-forward"]} className="underline underline-offset-2 hover:text-[var(--ink)]">
              How your data is handled
            </Link>
            : only what you export is sent, and nothing posts until you approve it.
          </p>
          <p className="cc-sgfoot">
            New here?{" "}
            <Link href="/welcome" transitionTypes={["nav-back"]} className="underline underline-offset-2 hover:text-[var(--ink)]">
              See how Creative Companion works
            </Link>
          </p>
        </div>
      </main>
    </PageMotion>
  );
}

async function Form({ searchParams }: Props) {
  const { error, reason } = await searchParams;
  return <SignInForm linkError={error === "link"} idle={reason === "idle"} />;
}
