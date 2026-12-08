"use client";

import { useEffect, useState } from "react";
import { api, ApiError, jsonRequest } from "@/lib/client";
import { signChallenge, usePasskeysSupported } from "@/lib/passkeyBrowser";
import type { Provider } from "@/lib/signInOptions";

/**
 * The one-tap ways to sign in, above the email form: Sign in with Apple,
 * Sign in with Google, and Sign in with a passkey. Each shows only once it
 * is switched on (lib/signInOptions). The email link and code stay below as
 * the way that always works.
 *
 * The Apple and Google buttons follow their makers' rules: Apple's logo
 * and "Sign in with Apple" in black (white in dark mode), and Google's
 * colored G with "Sign in with Google" on white (near-black in dark mode),
 * the same size as each other.
 */
export function SignInChoices({ providers, passkeys, problem = null }: { providers: Provider[]; passkeys: boolean; problem?: string | null }) {
  const [leaving, setLeaving] = useState<Provider | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only known in the browser, so it shows after the first paint.
  const canPasskey = usePasskeysSupported() && passkeys;

  // Coming back with the browser's back button from Apple or Google: the page may be restored as it was left.
  useEffect(() => {
    const reset = () => setLeaving(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  if (providers.length === 0 && !canPasskey) return null;

  async function withPasskey() {
    setBusy(true);
    setError(null);
    try {
      const { challengeId, options } = await api<{ challengeId: string; options: Record<string, unknown> }>(
        "/api/auth/passkey/options",
        jsonRequest("POST", {}),
      );
      const credential = await signChallenge(options);
      if (!credential) {
        setBusy(false);
        return;
      }
      await api("/api/auth/passkey/verify", jsonRequest("POST", { challengeId, credential }));
      // A full load, so every part of the app starts again signed in.
      window.location.replace("/");
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div className="cc-sgways">
      {problem && (
        <p role="alert" className="cc-sgsent cc-rise fs-13.5 text-[var(--danger)]" style={{ marginTop: 0 }}>
          {problem}
        </p>
      )}
      {providers.map((provider) => (
        <a
          key={provider}
          href={`/auth/oauth?provider=${provider}`}
          className={`cc-sgway cc-sgway-${provider}`}
          aria-disabled={leaving !== null || undefined}
          onClick={(e) => {
            if (leaving) e.preventDefault();
            else setLeaving(provider);
          }}
        >
          {provider === "apple" ? <AppleLogo /> : <GoogleLogo />}
          <span>{leaving === provider ? `Opening ${NAMES[provider]}…` : `Sign in with ${NAMES[provider]}`}</span>
        </a>
      ))}
      {canPasskey && (
        <button type="button" className="cc-sgway cc-sgway-key cc-rise" onClick={withPasskey} disabled={busy} aria-describedby={error ? "passkey-error" : undefined}>
          <KeyIcon />
          <span>{busy ? "Waiting for your passkey…" : "Sign in with a passkey"}</span>
        </button>
      )}
      {error && (
        <p id="passkey-error" role="alert" className="cc-rise fs-13.5 text-[var(--danger)]">
          {error}
        </p>
      )}
      <p className="cc-sgor">
        <span>or use your email</span>
      </p>
    </div>
  );
}

const NAMES: Record<Provider, string> = { apple: "Apple", google: "Google" };

function AppleLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C4 18.38 2.97 15.57 2.97 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z"
      />
    </svg>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l9-9M17 6l3 3M14 9l2 2" />
    </svg>
  );
}
