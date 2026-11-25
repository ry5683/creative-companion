"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError, jsonRequest } from "@/lib/client";
import { Button, inputClass } from "./ui";

export function SignInForm({ linkError = false }: { linkError?: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    linkError ? "That sign-in link has expired or was already used. Ask for a new one below." : null,
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const reply = await api<{ message: string }>("/api/auth/sign-in", jsonRequest("POST", { email }));
      setSent(reply.message);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <p>{sent}</p>
        <p className="mt-2">You can open it on this device or another one, such as your phone.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-sm font-medium text-stone-800" htmlFor="email">
        Email
      </label>
      <input
        id="email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={inputClass}
        placeholder="you@yourstudio.com"
      />
      {error && <p className="text-sm text-red-700">{error}</p>}
      <Button type="submit" variant="primary" disabled={busy || !email}>
        {busy ? "Sending…" : "Email me a sign-in link"}
      </Button>
    </form>
  );
}
