"use client";

import { useState } from "react";
import { inputClass } from "@/components/ui";
import { companionReact, companionSay } from "@/lib/companion/store";

/**
 * "Get early access": adds an email to the early-access list
 * (POST /api/waitlist). The answer is the same whether or not the email was
 * already there, so the form can't be used to find out who signed up.
 */
export function EarlyAccess() {
  const [email, setEmail] = useState("");
  // The hidden field bots fill in. People never see it.
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setState("busy");
    setError(null);
    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, website }),
      });
      if (!response.ok) {
        const json = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(json?.error?.message ?? "That didn't go through. Please try again.");
      }
      setState("done");
      companionReact("joy");
      companionSay("You're on the list. See you soon.", 3200);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through. Please try again.");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <p className="cc-lp-done" role="status">
        You&apos;re on the list. We&apos;ll email you an invitation as soon as there&apos;s a place.
      </p>
    );
  }

  return (
    <form
      className="cc-lp-early"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <label htmlFor="early-email" className="sr-only">
        Your email
      </label>
      <input
        id="early-email"
        type="email"
        required
        autoComplete="email"
        placeholder="you@yourstudio.com"
        aria-describedby="early-note"
        aria-invalid={error ? true : undefined}
        className={`${inputClass} cc-lp-email`}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <label className="cc-lp-trap" aria-hidden>
        Leave this empty
        <input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
      </label>
      <button type="submit" className="cc-b cc-b-go" disabled={state === "busy"} data-guide="early-button">
        {state === "busy" ? "Sending…" : "Get early access"}
      </button>
      {error && (
        <p role="alert" className="cc-lp-error">
          {error}
        </p>
      )}
      <p id="early-note" className="cc-lp-small cc-lp-full">
        Used only to invite you. No newsletter.
      </p>
    </form>
  );
}
