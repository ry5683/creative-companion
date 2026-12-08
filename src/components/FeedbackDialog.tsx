"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, jsonRequest } from "@/lib/client";
import { MAX_FEEDBACK_CHARS } from "@/lib/feedback";
import { Button, GrowingTextarea, inputClass } from "./ui";
import { useDialogFocus } from "./useDialogFocus";
import { usePresence } from "./usePresence";
import { useVisibleArea } from "./useVisibleArea";
import { VoiceNote } from "./VoiceNote";

/**
 * A short note to the founder from wherever the tester is: what broke, what
 * was confusing, what they liked. Sent by email with the page it came from;
 * nothing else from the shoot goes with it.
 */
export function FeedbackDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"writing" | "sending" | "sent">("writing");
  const [error, setError] = useState<string | null>(null);
  /** Who writes down what's said (for "Say it"), or null while unknown. */
  const [provider, setProvider] = useState<string | null>(null);
  const presence = usePresence(open, 280);
  const box = useRef<HTMLFormElement>(null);
  useDialogFocus(open && presence.mounted, box);
  // Above the phone keyboard, not under it.
  const visible = useVisibleArea(presence.mounted);

  // Fresh each time it opens; a note that didn't send is kept.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && state === "sent") {
      setMessage("");
      setState("writing");
    }
    if (open) setError(null);
  }

  useEffect(() => {
    if (!open) return;
    api<{ transcription: string }>("/api/status")
      .then((s) => setProvider(s.transcription))
      .catch(() => setProvider(null));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (state !== "sent" || !open) return;
    const timer = setTimeout(onClose, 1800);
    return () => clearTimeout(timer);
  }, [state, open, onClose]);

  async function send(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    setError(null);
    try {
      await api("/api/feedback", jsonRequest("POST", { message, page: window.location.pathname }));
      setState("sent");
    } catch (cause) {
      setError((cause as Error).message);
      setState("writing");
    }
  }

  if (!presence.mounted) return null;
  // Above the tour card (z-50), so the form is never covered while it's open.
  const leaving = presence.leaving;
  return (
    <div
      className={`fixed inset-0 bottom-[var(--cc-below-screen)] z-[55] flex items-end justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:items-center ${leaving ? "pointer-events-none" : ""}`}
      style={visible}
      role={leaving ? undefined : "dialog"}
      aria-modal={leaving ? undefined : true}
      aria-labelledby="feedback-title"
    >
      <button
        type="button"
        aria-label="Close"
        className={`absolute inset-0 bg-black/30 ${leaving ? "cc-shade-out" : "cc-shade-in"}`}
        onClick={onClose}
      />
      <form
        ref={box}
        tabIndex={-1}
        onSubmit={send}
        className={`${leaving ? "cc-sink" : "cc-rise"} relative max-h-full w-full max-w-md overflow-y-auto rounded-2xl outline-none bg-surface p-4 shadow-[var(--shadow-float)] sm:p-5`}
      >
        <h2 id="feedback-title" className="text-base font-semibold text-stone-900">
          Send feedback
        </h2>
        {state === "sent" ? (
          <p className="cc-rise mt-2 text-sm text-stone-700" role="status">
            Sent. Thank you, it really helps.
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-stone-600">
              Something broken, confusing or good? It goes straight to the person building Creative Companion, with
              the page you&apos;re on. Nothing from your shoot is attached.
            </p>
            <label htmlFor="feedback-message" className="sr-only">
              Your feedback
            </label>
            <GrowingTextarea
              id="feedback-message"
              data-autofocus
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={MAX_FEEDBACK_CHARS}
              rows={4}
              placeholder="What happened, and what did you expect?"
              className={`${inputClass} mt-3 min-h-28`}
            />
            <VoiceNote
              provider={provider}
              disabled={state === "sending"}
              cues={[]}
              intro="Tell it like you would a friend."
              onSave={async (words) => setMessage((m) => (m.trim() ? `${m.trim()} ${words}` : words).slice(0, MAX_FEEDBACK_CHARS))}
            />
            {error && (
              <p className="cc-rise mt-2 text-sm text-red-700" role="alert">
                {error}
              </p>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="quiet" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={state === "sending" || !message.trim()}>
                {state === "sending" ? "Sending…" : "Send"}
              </Button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
