import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { CompanionMark } from "@/components/icons";
import { SignInForm } from "@/components/SignInForm";
import { PageMotion } from "@/components/PageMotion";
import { featuresOn } from "@/lib/readinessServer";
import { forNativeApp } from "@/lib/nativeAppServer";
import type { Provider } from "@/lib/signInOptions";
import { NEW_LOOK_COOKIE, newLookFor } from "@/lib/newHome";
import { NewSignIn, NewSignInIntro } from "@/components/signin/NewSignIn";

type Props = { searchParams: Promise<{ error?: string; reason?: string; email?: string }> };

/**
 * Sign-in (hosted only): enter your email and get a sign-in link.
 * `?error=link` means a sign-in link did not work (expired or already used); `?reason=idle` means you were signed out after a while away.
 * `?error=no-account`, `cancelled` or `provider` come back from Sign in with Apple or Google (app/auth/callback).
 * `?email=` comes from the invitation email's button, so the address is already typed.
 * People without an account can ask for access or use an invite code under the form (components/JoinOptions).
 * Each extra way in shows only once it works end to end (lib/readiness.ts).
 */
export default function SignIn({ searchParams }: Props) {
  // Which look depends on this browser's cookie, known only per request.
  return (
    <Suspense fallback={null}>
      <Chooser searchParams={searchParams} />
    </Suspense>
  );
}

/** A browser that opened /new-look gets the new sign-in (components/signin/NewSignIn.tsx); everyone else, as it was. */
async function Chooser({ searchParams }: Props) {
  if (newLookFor((await cookies()).get(NEW_LOOK_COOKIE)?.value)) {
    return (
      <NewSignIn>
        <Form searchParams={searchParams} look="new" />
      </NewSignIn>
    );
  }
  return <OldSignIn searchParams={searchParams} />;
}

function OldSignIn({ searchParams }: Props) {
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

async function Form({ searchParams, look = "old" }: Props & { look?: "old" | "new" }) {
  const { error, reason, email } = await searchParams;
  await connection();
  const on = await featuresOn();
  // The iPhone app: Google refuses to sign in inside an app's web view, and passkeys need the app tied to the site first (docs/ios-app.md).
  const app = await forNativeApp();
  const providers: Provider[] = [...(on.includes("signInApple") ? (["apple"] as const) : []), ...(on.includes("signInGoogle") && !app ? (["google"] as const) : [])];
  return (
    <SignInForm
      linkError={error === "link"}
      idle={reason === "idle"}
      problem={problemText(error, on.includes("askForAccess"))}
      providers={providers}
      passkeys={on.includes("passkeys") && !app}
      join={{ ask: on.includes("askForAccess"), code: on.includes("inviteCodes") }}
      initialEmail={typeof email === "string" ? email.trim().slice(0, 254) : ""}
      noAccount={error === "no-account"}
      look={look}
      intro={look === "new" ? <NewSignInIntro /> : null}
    />
  );
}

/** The problem in words, without "ask for access below" while asking isn't on. */
function problemText(error: string | undefined, canAsk: boolean): string | null {
  const text = PROBLEMS[error ?? ""] ?? null;
  return text && !canAsk ? text.replace(", or ask for access below", "") : text;
}

/** What went wrong with Sign in with Apple or Google, by the ?error= that app/auth/callback sends. */
const PROBLEMS: Record<string, string> = {
  "no-account":
    "There's no Creative Companion account with that email yet. It's invite-only for now, so use the email your invitation went to, or ask for access below. With Apple, choose Share My Email rather than Hide My Email.",
  cancelled: "Sign-in was cancelled. Pick a way to sign in below whenever you're ready.",
  provider: "That didn't work this time. Try again, or get a sign-in link by email below.",
};
