"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, jsonRequest } from "@/lib/client";
import { isInstalled } from "@/lib/pushClient";
import { readCodeLink } from "@/lib/signInCode";

type Step =
  | { kind: "reading" }
  | { kind: "missing" }
  | { kind: "signing-in" }
  | { kind: "copy"; code: string; copied: boolean; error?: string };

/**
 * The page behind "Copy the code" in the sign-in email (lib/email-design).
 *
 * Mail apps strip scripts, so the email can't copy anything itself. This
 * page can: one tap on Copy, then back to the installed app to paste.
 *
 * When the link opens inside the installed app itself (Chrome on Android
 * and on computers can send links there), there is nothing to copy: the
 * page signs the app in with the code straight away.
 */
export function CopySignInCode() {
  const [step, setStep] = useState<Step>({ kind: "reading" });
  const [apple, setApple] = useState(false);
  const codeRef = useRef<HTMLParagraphElement>(null);
  // Read once: the address is cleaned right after, and React may run the effect twice.
  const link = useRef<ReturnType<typeof readCodeLink> | null>(null);

  useEffect(() => {
    if (link.current) return;
    link.current = readCodeLink(window.location.hash);
    const { code, email } = link.current;
    // Take the code out of the address bar and the history once it's read.
    window.history.replaceState(null, "", window.location.pathname);
    // The link's # part only exists in the browser, so it is read once here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setApple(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    if (!code) {
      setStep({ kind: "missing" });
      return;
    }
    if (!(email && isInstalled())) {
      setStep({ kind: "copy", code, copied: false });
      return;
    }
    setStep({ kind: "signing-in" });
    api("/api/auth/verify-code", jsonRequest("POST", { email, code }))
      .then(() => window.location.replace("/"))
      .catch((e) =>
        setStep({
          kind: "copy",
          code,
          copied: false,
          error: e instanceof ApiError ? e.message : "Something went wrong. Please try again.",
        }),
      );
  }, []);

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setStep({ kind: "copy", code, copied: true });
    } catch {
      // No clipboard here (an old browser, or it was refused): select the
      // code so the person can copy it themselves.
      const range = document.createRange();
      if (codeRef.current) range.selectNodeContents(codeRef.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      setStep({ kind: "copy", code, copied: false, error: "Couldn't copy here. The code is selected: copy it from the menu." });
    }
  }

  if (step.kind === "reading") return <p className="cc-sg-note">Getting your code…</p>;
  if (step.kind === "signing-in") return <p className="cc-sg-note" role="status">Signing you in…</p>;
  if (step.kind === "missing") {
    return (
      <>
        <p className="cc-sg-note" role="alert">
          This link is missing its code. Open the newest sign-in email, or ask for a new one.
        </p>
        <Link href="/sign-in" className="cc-b cc-b-go">
          Go to sign-in
        </Link>
      </>
    );
  }

  return (
    <>
      <p className="cc-sg-note">Copy it, then go back to Creative Companion and paste it into the code box.</p>
      <p ref={codeRef} className="cc-sgcode" aria-label={`Your code: ${step.code.split("").join(" ")}`}>
        {step.code}
      </p>
      {step.error && (
        <p role="alert" className="mt-2 fs-13.5 text-[var(--danger)]">
          {step.error}
        </p>
      )}
      <button type="button" className="cc-b cc-b-go" onClick={() => copy(step.code)}>
        {step.copied ? "Copied" : "Copy code"}
      </button>
      {step.copied && (
        <div className="cc-sgsent cc-rise" role="status">
          <p>Copied. Now open Creative Companion and paste the code.</p>
          <p>
            {apple
              ? "Swipe up from the bottom edge (or press the Home button) and open Creative Companion from your Home Screen. The code box has a Paste button."
              : "Switch back to the Creative Companion window. The code box has a Paste button."}
          </p>
        </div>
      )}
    </>
  );
}
