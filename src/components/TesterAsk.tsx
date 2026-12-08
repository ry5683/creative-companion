"use client";

import { useEffect, useId, useState } from "react";
import type { MyTesterRequest } from "@/lib/admin/invites";
import { api, ApiError, jsonRequest } from "@/lib/client";
import { Button, inputClass } from "./ui";
import { usePresence } from "./usePresence";

/**
 * On the Plan page: "Ask to be a tester". Testers get everything in Studio
 * with a much bigger allowance, for free, in return for trying new things
 * first and saying what they think. Only the founder can say yes (the
 * admin board); this only asks. Hidden for people who are testers already.
 */
export function TesterAsk() {
  const id = useId();
  const [status, setStatus] = useState<MyTesterRequest | null>(null);
  const [writing, setWriting] = useState(false);
  const form = usePresence(writing && status === "none", 280);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ status: MyTesterRequest }>("/api/tester-request")
      .then((reply) => alive && setStatus(reply.status))
      .catch(() => alive && setStatus(null));
    return () => {
      alive = false;
    };
  }, []);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const reply = await api<{ status: MyTesterRequest }>("/api/tester-request", jsonRequest("POST", { note: note.trim() }));
      setStatus(reply.status);
      setWriting(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // Still reading, or a tester already (the plan above says so).
  if (status === null || status === "approved") return null;

  return (
    <section className="cc-card cc-rise" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Be a tester</h2>
      <p className="fs-14 leading-snug text-stone-700">
        Testers get everything in Studio with a much bigger allowance, free, in return for trying new things first and saying what
        they think.
      </p>
      <div role="status">
        {status === "waiting" && (
          <p className="cc-rise mt-2 rounded-[12px] bg-[var(--peri-tint)] px-3 py-2 fs-14 text-[var(--ink)]">
            Your request is in. When you&apos;re made a tester, this page shows it, with nothing for you to do.
          </p>
        )}
        {status === "declined" && (
          <p className="cc-rise mt-2 fs-14 text-stone-600">Thanks for asking. There&apos;s no tester spot for you right now.</p>
        )}
      </div>
      {status === "none" && !writing && (
        <div className="cc-actions mt-3">
          <Button onClick={() => setWriting(true)}>Ask to be a tester</Button>
        </div>
      )}
      {form.mounted && (
        <div className={`mt-3 grid gap-2 ${form.leaving ? "cc-sink" : "cc-rise"}`}>
          <label htmlFor={`${id}-note`} className="fs-14 font-semibold text-[var(--ink)]">
            Why you&apos;d like to test <span className="font-normal text-stone-600">(optional)</span>
          </label>
          <textarea
            id={`${id}-note`}
            className={`${inputClass} min-h-20`}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What you shoot, and how often you post"
          />
          {error && (
            <p role="alert" className="fs-13.5 text-red-700">
              {error}
            </p>
          )}
          <div className="cc-actions">
            <Button variant="quiet" onClick={() => setWriting(false)} disabled={busy}>
              Not now
            </Button>
            <Button variant="primary" onClick={() => void send()} disabled={busy}>
              {busy ? "Sending…" : "Send my request"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
