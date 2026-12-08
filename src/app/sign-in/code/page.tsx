import type { Metadata } from "next";
import { CompanionMark } from "@/components/icons";
import { CopySignInCode } from "@/components/CopySignInCode";
import { PageMotion } from "@/components/PageMotion";

export const metadata: Metadata = { title: "Your sign-in code", robots: { index: false } };

/** Where the sign-in email's "Copy the code" link lands: the code with a real Copy button (components/CopySignInCode). */
export default function SignInCode() {
  return (
    <PageMotion>
      <main className="cc-main">
        <div className="cc-sgn">
          <div className="cc-sgcard">
            <CompanionMark className="h-14 w-14" draw />
            <h1>Your sign-in code</h1>
            <CopySignInCode />
          </div>
        </div>
      </main>
    </PageMotion>
  );
}
