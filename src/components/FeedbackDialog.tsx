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
 *
 * `look`: the tour opened the box just to show what it looks like. Nothing
 * can be typed or sent, the keyboard stays down, and it sits under the
 * tour's bubble (above the tour's dim) with no shade, so his words stay
 * readable beside the box.
 */
export function FeedbackDialog({ open, onClose, look = false }: { open: boolean; onClose: () => void; look?: boolean }) {
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"writing" | "sending" | "sent">("writing");
  const [error, setError] = useState<string | null>(null);
  /** Who writes down what's said (for "Say it"), or null while unknown. */
  const [provider, setProvider] = useState<string | null>(null);
  const presence = usePresence(open, 280);
  const box = useRef<HTMLFormElement>(null);
  useDialogFocus(open && presence.mounted && !look, box);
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
  // Shown by the tour: above the tour's dim (z-28) but under his bubble and guide (z-32, z-50).
  const leaving = presence.leaving;
  return (
    <div
      className={`fixed inset-0 bottom-[var(--cc-below-screen)] ${look ? "pointer-events-none z-[30]" : "z-[55]"} flex items-end justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:items-center ${leaving ? "pointer-events-none" : ""}`}
      style={visible}
      role={leaving ? undefined : "dialog"}
      aria-modal={leaving || look ? undefined : true}
      aria-labelledby="feedback-title"
    >
      {!look && (
        <button
          type="button"
          aria-label="Close"
          className={`absolute inset-0 bg-black/30 ${leaving ? "cc-shade-out" : "cc-shade-in"}`}
          onClick={onClose}
        />
      )}
      <form
        ref={box}
        tabIndex={-1}
        onSubmit={(event) => (look ? event.preventDefault() : void send(event))}
        data-guide="feedback-box"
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
            <p className="mt-1 text-sm text-stone-600">Something broken, confusing or good? Tell me.</p>
            {look && <p className="mt-2 text-sm font-medium text-stone-800">Just showing you the box. Nothing gets sent from the tour.</p>}
            <label htmlFor="feedback-message" className="sr-only">
              Your feedback
            </label>
            {/*
              One box, with your square in its corner (like New shoot's note):
              tap it and talk, or type. It starts roomy and grows with what's
              written or said, up to about half the screen, then scrolls, so a
              long note stays readable. data-cc-plain: no second mic on it.
            */}
            <div className="relative mt-3 min-w-0">
              <GrowingTextarea
                id="feedback-message"
                data-autofocus={look ? undefined : true}
                data-cc-plain=""
                readOnly={look}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                maxLength={MAX_FEEDBACK_CHARS}
                rows={5}
                placeholder="Tap your square and tell me, or type it."
                className={`${inputClass} min-h-36 max-h-[min(50dvh,28rem)] !overflow-y-auto !pl-14`}
              />
              <VoiceNote
                compact
                button="Say your feedback"
                provider={provider}
                disabled={look || state === "sending"}
                cues={[]}
                intro="Tell it like you would a friend."
                onSave={async (words) => setMessage((m) => (m.trim() ? `${m.trim()} ${words}` : words).slice(0, MAX_FEEDBACK_CHARS))}
              />
            </div>
            <p className="mt-2 text-xs text-stone-600">Goes to the person building the app, with the page you&apos;re on. Nothing from your shoots.</p>
            {error && (
              <p className="cc-rise mt-2 text-sm text-red-700" role="alert">
                {error}
              </p>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="quiet" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={look || state === "sending" || !message.trim()}>
                {state === "sending" ? "Sending…" : "Send"}
              </Button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
