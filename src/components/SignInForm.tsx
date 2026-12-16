"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type FormEvent, type ReactNode } from "react";
import { api, ApiError, jsonRequest } from "@/lib/client";
import { BACKGROUND_HEADER } from "@/lib/idle";
import { codeFromText, RESEND_WAIT_S } from "@/lib/signInCode";
import type { Provider } from "@/lib/signInOptions";
import { JoinOptions } from "./JoinOptions";
import { SignInChoices } from "./SignInChoices";

/** How often the page asks whether the link signed this browser in, while the email is on its way. */
const CHECK_MS = 4000;
/** The link works for an hour, so the page stops asking after that. */
const CHECK_FOR_MS = 60 * 60 * 1000;

/** A full load, so every part of the app starts again signed in. */
function goHome() {
  window.location.replace("/");
}

/** Whether the clipboard can be read never changes while the page is open. */
const noSubscribe = () => () => {};

/** Email in, a sign-in link out: no password. Laid out as the prototype's sign-in card. */
export function SignInForm({
  linkError = false,
  idle = false,
  problem = null,
  providers = [],
  passkeys = false,
  join = { ask: false, code: false },
  initialEmail = "",
  noAccount = false,
  look = "old",
  intro = null,
}: {
  /** Shown above the ways in, until the email is sent. */
  intro?: ReactNode;
  /** "new": the new look's words (components/signin/NewSignIn.tsx). The steps are the same. */
  look?: "old" | "new";
  linkError?: boolean;
  idle?: boolean;
  /** Why Sign in with Apple or Google didn't work, in plain words (app/sign-in/page.tsx). */
  problem?: string | null;
  /** The one-tap ways switched on (lib/signInOptions), shown above the email form. */
  providers?: Provider[];
  passkeys?: boolean;
  /** Which of "Ask for access" and "I have an invite code" work (lib/readiness.ts). Neither until known. */
  join?: { ask: boolean; code: boolean };
  /** From the invitation email's link (?email=), so it's already typed. */
  initialEmail?: string;
  /** Sign in with Apple or Google found no account: "Ask for access" starts open. */
  noAccount?: boolean;
}) {
  const [email, setEmail] = useState(initialEmail);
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

  const isNew = look === "new";
  if (sent && isNew) {
    return (
      <>
        <button type="button" className="ns-back" onClick={() => setSent(null)}>
          ‹ Back
        </button>
        <h1 id="ns-title" className="ns-title">
          Check your email.
        </h1>
        <p className="ns-sub" role="status">
          We sent a link and a code to <b>{email.trim()}</b>. Open the link on this device, or type the code.
        </p>
        <CodeForm email={email.trim()} look={look} />
        <ResendEmail email={email.trim()} onSent={setSent} />
        <button type="button" className="cc-sglink" onClick={() => setSent(null)}>
          Use a different email
        </button>
      </>
    );
  }
  if (sent) {
    return (
      <>
        <div className="cc-sgsent cc-rise" role="status">
          <p>{sent}</p>
          <p>Open the link on this device and this page signs in by itself. Using the installed app? Paste the code from the email below.</p>
        </div>
        <CodeForm email={email.trim()} />
        <ResendEmail email={email.trim()} onSent={setSent} />
        <button type="button" className="cc-sglink" onClick={() => setSent(null)}>
          Use a different email
        </button>
      </>
    );
  }

  return (
    <>
      {intro}
      <SignInChoices providers={providers} passkeys={passkeys} problem={problem} />
      {!isNew && (
        <p className="cc-sg-note">
          You&apos;ll get a sign-in link by email; there&apos;s no password. Creative Companion is invite-only while it&apos;s in trial.
        </p>
      )}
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
          <p id="email-error" role="alert" className="mt-2 fs-13.5 text-[var(--danger)]">
            {error}
          </p>
        )}
        <button type="submit" className="cc-b cc-b-go" disabled={busy}>
          {busy ? "Sending…" : isNew ? "Continue with email" : "Email me a sign-in link"}
        </button>
      </form>
      {isNew && (
        <p className="cc-sg-note">
          No password. We&apos;ll email you a link and a code. We never change your photos, and nothing gets posted until you approve it.
          Creative Companion is invite-only while it&apos;s in trial.
        </p>
      )}
      <JoinOptions
        email={email}
        ask={join.ask}
        code={join.code}
        startOpen={noAccount ? "ask" : null}
        onSignInSent={(message, joined) => {
          setEmail(joined);
          setSent(message);
        }}
      />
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
function CodeForm({ email, look = "old" }: { email: string; look?: "old" | "new" }) {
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

  // Paste reads the clipboard, which only some browsers allow from a button.
  // False while the server draws the page, which has no clipboard.
  const canPaste = useSyncExternalStore(
    noSubscribe,
    () => typeof navigator.clipboard?.readText === "function",
    () => false,
  );
  const sending = useRef(false);

  async function send(digits: string) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/verify-code", jsonRequest("POST", { email, code: digits }));
      goHome();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
      sending.current = false;
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const digits = codeFromText(code);
    if (!digits) {
      setError("Type the code from the email: just the numbers.");
      return;
    }
    void send(digits);
  }

  /**
   * A whole code arriving at once (pasted, or filled in by the keyboard's
   * suggestion, as iPhones do with codes from Mail) signs in right away.
   * Typing digit by digit still needs the button, since codes can be
   * 6 to 10 digits long.
   */
  function take(text: string) {
    const digits = codeFromText(text);
    if (!digits) return false;
    setCode(digits);
    void send(digits);
    return true;
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    if (take(event.clipboardData.getData("text"))) event.preventDefault();
  }

  async function pasteFromClipboard() {
    try {
      if (!take(await navigator.clipboard.readText())) setError("There's no code on the clipboard. Copy it from the email first.");
    } catch {
      // Refused, or this browser doesn't allow it: the field still takes a paste.
      setError("Couldn't read the clipboard here. Press and hold the code box, then choose Paste.");
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4">
      <label htmlFor="sign-in-code">{look === "new" ? "Code" : "Code from the email"}</label>
      <input
        id="sign-in-code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={12}
        value={code}
        onPaste={onPaste}
        onChange={(e) => {
          const next = e.target.value.replace(/[^\d\s]/g, "");
          // Several digits at once is the keyboard's code suggestion, not typing.
          if (next.replace(/\s/g, "").length - code.replace(/\s/g, "").length >= 6 && take(next)) return;
          setCode(next);
        }}
        placeholder="123456"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "code-error" : undefined}
      />
      {error && (
        <p id="code-error" role="alert" className="mt-2 fs-13.5 text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="cc-sgrow">
        {canPaste && (
          <button type="button" className="cc-b" onClick={pasteFromClipboard} disabled={busy}>
            Paste code
          </button>
        )}
        <button type="submit" className="cc-b cc-b-go" disabled={busy}>
          {busy ? "Signing in…" : look === "new" ? "Continue" : "Sign in with the code"}
        </button>
      </div>
    </form>
  );
}

/**
 * Sends the sign-in email again to the address already typed, so nobody has
 * to type it twice. Supabase allows one sign-in email per address a minute,
 * so the button counts down that minute instead of failing.
 */
function ResendEmail({ email, onSent }: { email: string; onSent: (message: string) => void }) {
  const [wait, setWait] = useState(RESEND_WAIT_S);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function resend() {
    setBusy(true);
    setNote(null);
    try {
      const reply = await api<{ message: string }>("/api/auth/sign-in", jsonRequest("POST", { email }));
      onSent(reply.message);
      setNote("A new email is on its way. Use the code in the newest one; the earlier code no longer works.");
      setWait(RESEND_WAIT_S);
    } catch (e) {
      setNote(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      // Too soon for Supabase: wait another minute before offering again.
      if (e instanceof ApiError && e.status === 429) setWait(RESEND_WAIT_S);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <button type="button" className="cc-sglink" onClick={resend} disabled={busy || wait > 0}>
        {busy ? "Sending…" : wait > 0 ? `Send the email again in ${wait} s` : `Send the email again to ${email}`}
      </button>
      {note && (
        <p role="status" className="fs-13.5 text-[var(--ink-muted)]">
          {note}
        </p>
      )}
    </div>
  );
}
