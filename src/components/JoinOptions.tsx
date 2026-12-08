"use client";

import { useId, useState, type FormEvent } from "react";
import { api, ApiError, jsonRequest } from "@/lib/client";
import { usePresence } from "./usePresence";

type Open = "ask" | "code" | null;

/**
 * Under the sign-in form, for people without an account yet (it's
 * invite-only): "Ask for access" sends a request to the founder's admin
 * board; "I have an invite code" lets someone in straight away and sends
 * their sign-in link. One opens at a time, rising in and sinking out.
 */
export function JoinOptions({
  email,
  ask: canAsk,
  code: canUseCode,
  startOpen = null,
  onSignInSent,
}: {
  /** What's typed in the sign-in email box, so nobody types it twice. */
  email: string;
  /** Whether asking for access, and joining with a code, work end to end (lib/readiness.ts). Each is left out until it does. */
  ask: boolean;
  code: boolean;
  /** Open "Ask for access" from the start (Sign in with Apple or Google found no account). */
  startOpen?: Open;
  /** A code worked: the page carries on as after "Email me a sign-in link". */
  onSignInSent: (message: string, email: string) => void;
}) {
  const [open, setOpen] = useState<Open>(startOpen === "ask" && !canAsk ? null : startOpen);
  const ask = usePresence(open === "ask", 280);
  const code = usePresence(open === "code", 280);
  const toggle = (which: Exclude<Open, null>) => setOpen((now) => (now === which ? null : which));

  if (!canAsk && !canUseCode) return null;

  return (
    <div className="cc-sgjoin">
      <p className="cc-sgjoin-title">No account yet?</p>
      <div className="cc-sgjoin-links">
        {canAsk && (
          <button type="button" className="cc-sglink" aria-expanded={open === "ask"} aria-controls="join-ask" onClick={() => toggle("ask")}>
            Ask for access
          </button>
        )}
        {canUseCode && (
          <button type="button" className="cc-sglink" aria-expanded={open === "code"} aria-controls="join-code" onClick={() => toggle("code")}>
            I have an invite code
          </button>
        )}
      </div>
      {ask.mounted && (
        <div id="join-ask" className={ask.leaving ? "cc-sink" : "cc-rise"}>
          <AskForm email={email} />
        </div>
      )}
      {code.mounted && (
        <div id="join-code" className={code.leaving ? "cc-sink" : "cc-rise"}>
          <CodeForm email={email} onSignInSent={onSignInSent} />
        </div>
      )}
    </div>
  );
}

function AskForm({ email: typed }: { email: string }) {
  const id = useId();
  const [email, setEmail] = useState(typed);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) {
      setError("Type your email first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const website = new FormData(event.currentTarget).get("website");
      await api("/api/access/request", jsonRequest("POST", { email: email.trim(), note: note.trim(), website }));
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="cc-sgsent cc-rise" role="status">
        <p>Thanks, your request is in.</p>
        <p>You&apos;ll get an email at {email.trim()} as soon as you&apos;re let in. There&apos;s nothing else to do.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="cc-sgjoin-form">
      <label htmlFor={`${id}-email`}>Email</label>
      <input
        id={`${id}-email`}
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@yourstudio.com"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <label htmlFor={`${id}-note`} className="mt-3">
        A little about you <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
      </label>
      <textarea
        id={`${id}-note`}
        rows={3}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="What you shoot, and how you heard about Creative Companion"
      />
      {/* People never see this box; bots fill it in, and get nowhere. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="cc-sghide" />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 fs-13.5 text-[var(--danger)]">
          {error}
        </p>
      )}
      <button type="submit" className="cc-b cc-b-go" disabled={busy}>
        {busy ? "Sending…" : "Ask for access"}
      </button>
    </form>
  );
}

function CodeForm({ email: typed, onSignInSent }: { email: string; onSignInSent: (message: string, email: string) => void }) {
  const id = useId();
  const [email, setEmail] = useState(typed);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!code.trim() || !email.trim()) {
      setError(!code.trim() ? "Type the invite code first." : "Type your email first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const reply = await api<{ message: string }>("/api/access/code", jsonRequest("POST", { code: code.trim(), email: email.trim() }));
      onSignInSent(reply.message, email.trim());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="cc-sgjoin-form">
      <label htmlFor={`${id}-code`}>Invite code</label>
      <input
        id={`${id}-code`}
        type="text"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={32}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="CC-7KQ4-M2XD"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <label htmlFor={`${id}-email`} className="mt-3">
        Email
      </label>
      <input
        id={`${id}-email`}
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@yourstudio.com"
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 fs-13.5 text-[var(--danger)]">
          {error}
        </p>
      )}
      <button type="submit" className="cc-b cc-b-go" disabled={busy}>
        {busy ? "Letting you in…" : "Join with this code"}
      </button>
    </form>
  );
}
