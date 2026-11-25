import Link from "next/link";
import { Suspense } from "react";
import { SparkleIcon } from "@/components/icons";
import { SignInForm } from "@/components/SignInForm";

type Props = { searchParams: Promise<{ error?: string }> };

export default function SignIn({ searchParams }: Props) {
  return (
    <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
      <div className="glass rounded-3xl p-6 sm:p-8">
        <span className="accent-gradient flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-md shadow-violet-500/30">
          <SparkleIcon className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-stone-900">Sign in to Creative Companion</h1>
        <p className="mt-2 mb-6 text-sm text-stone-600">
          We email you a link; there is no password. Creative Companion is invite-only while it is in trial.
        </p>
        <Suspense fallback={<SignInForm />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </div>
      <p className="mt-6 px-2 text-xs text-stone-500">
        <Link href="/privacy" className="underline">
          How your data is handled
        </Link>
      </p>
    </main>
  );
}

async function Form({ searchParams }: Props) {
  const { error } = await searchParams;
  return <SignInForm linkError={error === "link"} />;
}
