"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError, jsonRequest } from "@/lib/client";

/** Email in, a sign-in link out: no password. Laid out as the prototype's sign-in card. */
export function SignInForm({ linkError = false, idle = false }: { linkError?: boolean; idle?: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    linkError ? "That sign-in link has expired or was already used. Ask for a new one below." : null,
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) {
      setError("Type your email first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const reply = await api<{ message: string }>("/api/auth/sign-in", jsonRequest("POST", { email: email.trim() }));
      setSent(reply.message);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <>
        <div className="cc-sgsent cc-rise" role="status">
          <p>{sent}</p>
          <p>You can open it on this device or another one, such as your phone.</p>
        </div>
        <button type="button" className="cc-sglink" onClick={() => setSent(null)}>
          Use a different email
        </button>
      </>
    );
  }

  return (
    <>
      <p className="cc-sg-note">
        You&apos;ll get a sign-in link by email; there&apos;s no password. Creative Companion is invite-only while it&apos;s in trial.
      </p>
      {idle && !error && (
        <p className="cc-sgsent cc-rise mb-4" role="status">
          You were signed out after 2 hours without activity, so no one else can open your work on this computer. Sign in again
          to carry on where you left off.
        </p>
      )}
      <form onSubmit={submit} noValidate>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@yourstudio.com"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "email-error" : undefined}
        />
        {error && (
          <p id="email-error" role="alert" className="mt-2 text-[13.5px] text-[var(--danger)]">
            {error}
          </p>
        )}
        <button type="submit" className="cc-b cc-b-go" disabled={busy}>
          {busy ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>
    </>
  );
}
