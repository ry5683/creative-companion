"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_RECORDING_SECONDS, SPEAKING_CUES, formatClock } from "@/lib/recording";
import { applySuggestion, findNearMisses } from "@/lib/nearMiss";
import type { NoteTranscription } from "@/lib/types";
import { MicIcon } from "./icons";
import { OnlyWhen } from "./PrivacyNote";
import { RecordingNotice } from "./RecordingNotice";
import { Button, inputClass } from "./ui";
import { useSpeakInto, type Transcript } from "./useSpeakInto";

/**
 * Speaking instead of typing. One tap on "Say it": your square jumps up out
 * of the voice bar onto the mic pad here and listens (see useSpeakInto and
 * lib/companion/visit.ts), stops by itself when you pause, and the words go
 * straight into your text. With `review`, you check them first instead
 * (with possible misheard names pointed out) before they're saved.
 *
 * Recording starts only from a tap and always shows. The audio is held in
 * this page's memory until it is sent, and dropped if you cancel.
 */
export function VoiceNote({
  projectId,
  provider,
  disabled,
  onSave,
  cues = SPEAKING_CUES,
  intro = "Talk for a minute or two, like you’re telling a friend about the shoot.",
  title = "Or say it out loud",
  button = "Say it",
  saveLabel = "Save as a note",
  review = false,
  compact = false,
}: {
  /**
   * Just your square, for the corner of a text box (New shoot): tap it to
   * say it. What it's doing shows in a line below while it listens. The
   * parent places the square (.cc-say-mini sits at its top left).
   */
  compact?: boolean;
  /** The shoot (its names help transcription). Left out outside a shoot, such as Teach me. */
  projectId?: string;
  /** "whisper", "elevenlabs", "mock", or null while unknown. */
  provider: string | null;
  disabled: boolean;
  /** The words. Without `review` they arrive as soon as they're written down. */
  onSave: (text: string, transcription: NoteTranscription) => Promise<void>;
  /** Prompts shown while recording. Pass [] where they do not fit. */
  cues?: readonly string[];
  /** The first sentence shown before recording. */
  intro?: string;
  /** The small heading. */
  title?: string;
  /** The button that starts listening. */
  button?: string;
  /** With `review`: the button that saves the checked words. */
  saveLabel?: string;
  /** Show the words to check and fix before they're saved, instead of putting them straight in. */
  review?: boolean;
}) {
  const pad = useRef<HTMLSpanElement>(null);
  const [checking, setChecking] = useState<{ transcript: Transcript; text: string; kept?: string[] } | null>(null);
  /** "Added": a moment's confirmation after the words went straight in. */
  const [added, setAdded] = useState(false);
  const speak = useSpeakInto({
    spot: pad,
    projectId,
    provider,
    onWords: async (transcript) => {
      if (review) {
        setChecking({ transcript, text: transcript.text });
        return;
      }
      await onSave(transcript.text.trim(), transcript.transcription);
      setAdded(true);
    },
  });
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(false), 3500);
    return () => clearTimeout(timer);
  }, [added]);

  const { stage, error } = speak;
  const on = stage === "starting" || stage === "listening" || stage === "writing";
  const shown = checking ? "review" : stage;

  if (compact) {
    return (
      <>
        <button
          type="button"
          className="cc-say-mini"
          aria-label={on ? "Listening" : button}
          disabled={disabled || on}
          onClick={speak.begin}
          data-voice-stage={shown}
        >
          <span ref={pad} className="cc-say-pad" data-state={stage} aria-hidden>
            <span className="cc-say-pad-waves">
              <i />
              <i />
              <i />
              <i />
            </span>
          </span>
        </button>
        {error && (
          <p role="alert" className="cc-rise mt-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
            {error}
          </p>
        )}
        {speak.note && !on && (
          <p role="status" className="cc-rise mt-2 text-sm text-stone-700">
            {speak.note}
          </p>
        )}
        {on && (
          <div className="cc-rise mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-sm font-medium text-stone-900" role="status">
              {stage === "starting" ? "Getting the microphone ready…" : stage === "writing" ? "Writing down what you said…" : `Listening… ${formatClock(speak.seconds)}`}
            </p>
            <span className="cc-actions">
              <Button variant="quiet" onClick={speak.cancel}>
                Cancel
              </Button>
              {stage === "listening" && (
                <Button variant="primary" onClick={speak.finish}>
                  Done
                </Button>
              )}
            </span>
          </div>
        )}
        {added && !on && (
          <p role="status" className="cc-rise mt-2 text-sm text-stone-700">
            Added what you said. Change anything you like.
          </p>
        )}
        {shown === "notice" && (
          <div className="cc-rise mt-2">
            <RecordingNotice onNotNow={speak.dismissNotice} onAccept={speak.acceptNotice} />
          </div>
        )}
      </>
    );
  }

  return (
    <div className="glass-inner mt-4 rounded-2xl p-4" data-voice-stage={shown}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-stone-900">{title}</h3>
        {provider === "mock" && <span className="text-xs text-stone-500">Demo transcriber: returns placeholder text</span>}
        {provider === "whisper" && <span className="text-xs text-stone-500">Transcribed on this Mac</span>}
        {provider === "elevenlabs" && <span className="text-xs text-stone-500">Transcribed by ElevenLabs (cloud)</span>}
      </div>

      {error && (
        <p role="alert" className="cc-rise mt-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          {error}
        </p>
      )}
      {speak.note && !on && (
        <p role="status" className="cc-rise mt-2 text-sm text-stone-700">
          {speak.note}
        </p>
      )}

      {/* The pad: your square lands here to listen, with sound waves inside. The words beside it say what's happening. */}
      {(shown === "idle" || on) && (
        <div className="cc-say-row mt-3" data-on={on ? "" : undefined}>
          {/* Tapping the pad works too (the Say it button is the one for keyboards and screen readers). */}
          <span
            ref={pad}
            className="cc-say-pad"
            data-state={stage}
            data-tappable={stage === "idle" && !disabled ? "" : undefined}
            aria-hidden
            onClick={stage === "idle" && !disabled ? speak.begin : undefined}
          >
            {/* Your square is the mic: the pad shows the waves when it becomes your square (Less motion). */}
            <span className="cc-say-pad-waves">
              <i />
              <i />
              <i />
              <i />
            </span>
          </span>
          <div key={stage} className="cc-rise min-w-[9rem] flex-1">
            {stage === "idle" && (
              <>
                <Button disabled={disabled} onClick={speak.begin}>
                  <MicIcon className="h-4 w-4" />
                  {button}
                </Button>
                <p className="mt-2 text-sm text-stone-600">
                  {intro} I&apos;ll stop when you pause and write it down{review ? " for you to check" : " for you"}.
                </p>
              </>
            )}
            {stage === "starting" && (
              <p className="text-sm text-stone-700" role="status">
                Getting the microphone ready…
              </p>
            )}
            {stage === "listening" && (
              <>
                <p className="flex items-center gap-2 text-sm font-medium text-stone-900" role="status">
                  Listening… {formatClock(speak.seconds)}
                  <span className="sr-only"> of {formatClock(MAX_RECORDING_SECONDS)}</span>
                </p>
                <p className="mt-0.5 text-xs text-stone-600">I&apos;ll stop by myself when you pause.</p>
                {cues.length > 0 && <p className="mt-1 text-xs text-stone-500">If you are stuck, try: {cues.join(" · ")}</p>}
              </>
            )}
            {stage === "writing" && (
              <p className="text-sm text-stone-700" role="status">
                Writing down what you said…
              </p>
            )}
          </div>
          {on && (
            <div className="cc-actions">
              <Button variant="quiet" onClick={speak.cancel}>
                Cancel
              </Button>
              {stage === "listening" && (
                <Button variant="primary" onClick={speak.finish}>
                  Done
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {added && !on && (
        <p role="status" className="cc-rise mt-2 text-sm text-stone-700">
          Added what you said. Change anything you like.
        </p>
      )}

      {shown === "notice" && (
        <div className="cc-rise mt-2">
          <RecordingNotice onNotNow={speak.dismissNotice} onAccept={speak.acceptNotice} />
        </div>
      )}

      {checking && (
        <div className="cc-rise mt-2">
          <p className="text-sm text-stone-800">Read this through and fix anything that was misheard, especially names.</p>
          {checking.transcript.transcription.provider === "whisper" && (
            <p className="cc-rise mt-1 text-xs text-stone-500">Transcribed on this Mac. The recording was not sent anywhere.</p>
          )}
          {checking.transcript.remoteTranscriptDeleted === false && (
            <p className="cc-rise mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              ElevenLabs did not confirm deleting its copy of this transcript.{" "}
              <OnlyWhen hosted={false}>You can remove it from the history in your ElevenLabs account.</OnlyWhen>
              <OnlyWhen hosted>Tell the person who invited you, so it can be removed.</OnlyWhen>
            </p>
          )}
          <textarea
            className={`${inputClass} mt-2 min-h-32`}
            aria-label="Transcript to review"
            value={checking.text}
            maxLength={4000}
            onChange={(event) => setChecking({ ...checking, text: event.target.value })}
          />
          {(() => {
            const kept = new Set(checking.kept ?? []);
            const misses = findNearMisses(checking.text, checking.transcript.names ?? []).filter(
              (miss) => !kept.has(`${miss.heard}|${miss.suggestion}`),
            );
            if (misses.length === 0) return null;
            return (
              <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="group" aria-label="Names to check">
                <p className="font-medium">Check these against the names in this project</p>
                <ul className="mt-1 space-y-1.5">
                  {misses.map((miss) => (
                    <li key={`${miss.start}:${miss.heard}`} className="flex flex-wrap items-center gap-2">
                      <span>
                        “{miss.heard}”, did you mean <strong>{miss.suggestion}</strong>?
                      </span>
                      <Button onClick={() => setChecking({ ...checking, text: applySuggestion(checking.text, miss) })}>
                        Use {miss.suggestion}
                      </Button>
                      <Button
                        variant="quiet"
                        onClick={() => setChecking({ ...checking, kept: [...(checking.kept ?? []), `${miss.heard}|${miss.suggestion}`] })}
                      >
                        Keep “{miss.heard}”
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={!checking.text.trim() || disabled}
              onClick={async () => {
                await onSave(checking.text.trim(), checking.transcript.transcription);
                setChecking(null);
              }}
            >
              {saveLabel}
            </Button>
            <Button variant="quiet" onClick={() => setChecking(null)}>
              Discard
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
