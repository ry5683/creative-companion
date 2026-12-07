"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, jsonRequest } from "@/lib/client";
import { BACKGROUND_HEADER } from "@/lib/idle";

/** How often the page asks whether the link signed this browser in, while the email is on its way. */
const CHECK_MS = 4000;
/** The link works for an hour, so the page stops asking after that. */
const CHECK_FOR_MS = 60 * 60 * 1000;

/** A full load, so every part of the app starts again signed in. */
function goHome() {
  window.location.replace("/");
}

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
          <p>Open the link on this device and this page signs in by itself. Using the installed app? Type the code from the email below.</p>
        </div>
        <CodeForm email={email.trim()} />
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

/**
 * What the page does once the email is sent.
 *
 * The link in the email opens in the browser. When this page is the
 * installed app (added to the Home Screen or the Dock), it may never hear
 * about it:
 * - On a computer and on Android, the installed app shares the browser's
 *   cookies, so the page checks now and then, and whenever it comes back
 *   into view, whether it is signed in yet, and if so opens the app.
 * - On an iPhone or iPad, the installed app keeps its own cookies apart from
 *   Safari's, so the link signs Safari in, not the app. The code in the
 *   same email signs in right here instead (api/auth/verify-code).
 */
function CodeForm({ email }: { email: string }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const until = Date.now() + CHECK_FOR_MS;
    let stopped = false;
    let asking = false;
    async function check() {
      if (stopped || asking || document.visibilityState !== "visible" || Date.now() > until) return;
      asking = true;
      try {
        // Sent as a background check, so it doesn't count as activity (lib/idle).
        const me = await api<{ email?: string | null }>("/api/auth/me", { headers: { [BACKGROUND_HEADER]: "1" } });
        if (me.email && !stopped) {
          stopped = true;
          goHome();
        }
      } catch {
        // Offline for a moment: the next check tries again.
      } finally {
        asking = false;
      }
    }
    const timer = window.setInterval(check, CHECK_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const digits = code.replace(/\s+/g, "");
    if (!/^\d{6,10}$/.test(digits)) {
      setError("Type the code from the email: just the numbers.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/verify-code", jsonRequest("POST", { email, code: digits }));
      goHome();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4">
      <label htmlFor="sign-in-code">Code from the email</label>
      <input
        id="sign-in-code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={12}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, ""))}
        placeholder="123456"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "code-error" : undefined}
      />
      {error && (
        <p id="code-error" role="alert" className="mt-2 text-[13.5px] text-[var(--danger)]">
          {error}
        </p>
      )}
      <button type="submit" className="cc-b cc-b-go" disabled={busy}>
        {busy ? "Signing in…" : "Sign in with the code"}
      </button>
    </form>
  );
}
