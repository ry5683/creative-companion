"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { companionReact, companionSay } from "@/lib/companion/store";
import type { Preference, SaidSample } from "@/lib/types";
import { Button, GrowingTextarea, buttonClass, inputClass } from "./ui";
import { useDialogFocus } from "./useDialogFocus";
import { usePresence } from "./usePresence";
import { useVisibleArea } from "./useVisibleArea";
import { OnPage } from "./OnPage";
import { VoiceNote } from "./VoiceNote";

/**
 * Teach me your voice: say or type how you'd tell someone about a shoot, or
 * a rule ("never use the word stunning"). What you say is kept as a sample
 * of how you sound (style only, never facts); any rule settles at once.
 * Speaking uses VoiceNote: one tap and your square jumps up from the bar to
 * listen, stops by itself when you pause, and the words land in the box.
 */
export function TeachVoice({
  creatorId = "studio",
  onTaught,
  label = "Teach me",
  variant = "secondary",
  size = "sm",
}: {
  creatorId?: string;
  onTaught?: () => void;
  label?: string;
  variant?: "primary" | "secondary";
  size?: "sm" | "lg";
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={buttonClass(variant, size)}
      >
        {label}
      </button>
      <TeachDialog open={open} onClose={close} creatorId={creatorId} onTaught={onTaught} />
    </>
  );
}

function TeachDialog({ open, onClose, creatorId, onTaught }: { open: boolean; onClose: () => void; creatorId: string; onTaught?: () => void }) {
  const [text, setText] = useState("");
  const [how, setHow] = useState<"said" | "typed">("typed");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [learned, setLearned] = useState<Preference[] | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const presence = usePresence(open, 280);
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(open && presence.mounted, box);
  // Above the phone keyboard, not under it.
  const visible = useVisibleArea(presence.mounted);

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setText("");
      setHow("typed");
      setLearned(null);
      setError(null);
    }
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

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const r = await api<{ said: SaidSample; rules: Preference[] }>(`/api/creators/${encodeURIComponent(creatorId)}/voice`, jsonRequest("POST", { text, how }));
      setLearned(r.rules);
      companionReact("nod");
      companionSay(r.rules.length ? "Got it. I'll stick to that." : "Thanks. That helps me sound like you.", 2200);
      onTaught?.();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!presence.mounted) return null;
  const leaving = presence.leaving;
  // On the page itself (end of <body>), so the dialog always fills the screen
  // whatever box the Talk to me button sits in.
  return (
    <OnPage>
    <div
      className={`fixed inset-0 bottom-[var(--cc-below-screen)] z-40 flex items-end justify-center p-4 sm:items-center ${leaving ? "pointer-events-none" : ""}`}
      style={visible}
      role={leaving ? undefined : "dialog"}
      aria-modal={leaving ? undefined : true}
      aria-labelledby="teach-title"
    >
      <button type="button" aria-label="Close" className={`absolute inset-0 bg-black/30 ${leaving ? "cc-shade-out" : "cc-shade-in"}`} onClick={onClose} />
      <div ref={box} tabIndex={-1} className={`${leaving ? "cc-sink" : "cc-rise"} relative max-h-full w-full overflow-y-auto overscroll-contain outline-none max-w-md rounded-2xl bg-surface p-4 shadow-[var(--shadow-float)] sm:p-5`}>
        <h2 id="teach-title" className="font-display text-lg font-bold text-stone-900">
          Teach me your voice
        </h2>
        {learned ? (
          <div className="mt-2 space-y-3 text-sm text-stone-700">
            <p>Thanks. I&apos;ll write more like that.</p>
            {learned.length > 0 && (
              <div>
                <p className="font-medium text-stone-900">Settled straight away:</p>
                <ul className="mt-1 list-disc pl-5">
                  {learned.map((p) => (
                    <li key={p.id}>{p.text}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setLearned(null);
                  setText("");
                  setHow("typed");
                }}
              >
                Teach me more
              </Button>
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1 text-sm text-stone-600">
              Tell me about a recent shoot the way you&apos;d tell a friend, or say what you never want (“never use the word stunning”, “no exclamation
              marks”). I learn how you sound, never facts.
            </p>
            <GrowingTextarea
              className={`${inputClass} mt-3 min-h-28`}
              aria-label="What you'd say"
              data-autofocus
              placeholder="Type here, or use the mic."
              value={text}
              maxLength={2000}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="mt-2">
              <VoiceNote
                provider={provider}
                disabled={saving}
                cues={[]}
                intro="Talk like you would about a shoot."
                onSave={async (words) => {
                  setText((t) => (t.trim() ? `${t.trim()} ${words}` : words));
                  setHow("said");
                }}
              />
            </div>
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-700">
                {error}
              </p>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" disabled={!text.trim() || saving} onClick={() => void save()}>
                {saving ? "Saving…" : "Keep this"}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
    </OnPage>
  );
}
