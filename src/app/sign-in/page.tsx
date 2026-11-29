import Link from "next/link";
import { Suspense } from "react";
import { CompanionMark } from "@/components/icons";
import { SignInForm } from "@/components/SignInForm";
import { PageMotion } from "@/components/PageMotion";

type Props = { searchParams: Promise<{ error?: string; reason?: string }> };

export default function SignIn({ searchParams }: Props) {
  return (
    <PageMotion>
    <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
      <div className="glass rounded-2xl p-6 sm:p-8">
        <CompanionMark className="h-14 w-14" size="large" draw />
        <h1 className="mt-4 text-2xl font-medium tracking-tight text-stone-900">Sign in to Creative Companion</h1>
        <p className="mt-1 text-sm text-stone-600">Right beside you, every shoot.</p>
        <p className="mt-2 mb-6 text-sm text-stone-600">
          You&apos;ll get a sign-in link by email; there is no password. Creative Companion is invite-only while it is in trial.
        </p>
        <Suspense fallback={<SignInForm />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </div>
      <p className="mt-6 px-2 text-xs text-stone-500">
        <Link href="/privacy" transitionTypes={["nav-forward"]} className="underline">
          How your data is handled
        </Link>
      </p>
    </main>
    </PageMotion>
  );
}

async function Form({ searchParams }: Props) {
  const { error, reason } = await searchParams;
  return <SignInForm linkError={error === "link"} idle={reason === "idle"} />;
}
