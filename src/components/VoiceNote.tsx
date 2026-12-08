"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import {
  MAX_RECORDING_SECONDS,
  SPEAKING_CUES,
  describeMicrophoneError,
  formatClock,
  pickRecordingType,
} from "@/lib/recording";
import { applySuggestion, findNearMisses } from "@/lib/nearMiss";
import type { NoteTranscription } from "@/lib/types";
import { OnlyWhen, StoredWhere } from "./PrivacyNote";
import { Button, Hint, inputClass } from "./ui";

/**
 * Recording a voice note: a one-time notice on where audio goes, then record,
 * stop, transcribe or discard, and check the transcript (with possible
 * misheard names pointed out) before saving it as a note.
 */

const CONSENT_KEY = "cc-voice-notice-accepted";

interface Transcript {
  text: string;
  transcription: NoteTranscription;
  remoteTranscriptDeleted: boolean | null;
  /** This project's names, used to point out possible mishearings. */
  names?: string[];
}

type Stage =
  | { name: "idle" }
  | { name: "notice" }
  | { name: "starting" }
  | { name: "recording" }
  | { name: "recorded"; audio: Blob; seconds: number; note?: string }
  | { name: "transcribing" }
  | { name: "review"; transcript: Transcript; text: string; kept?: string[] };

function noticeAccepted(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === "yes";
  } catch {
    return false;
  }
}

/**
 * Records a spoken note, sends it for transcription and lets the
 * photographer correct the transcript before it is saved.
 *
 * Recording starts only from a click and always shows an indicator. The
 * audio is held in this page's memory until it is sent or discarded.
 */
export function VoiceNote({
  projectId,
  provider,
  disabled,
  onSave,
  cues = SPEAKING_CUES,
  intro = "Talk for a minute or two, like you’re telling a friend about the shoot.",
  title = "Or say it out loud",
  button = "Record a voice note",
  saveLabel = "Save as a note",
}: {
  /** The shoot (its names help transcription). Left out outside a shoot, such as Teach me. */
  projectId?: string;
  /** "whisper", "elevenlabs", "mock", or null while unknown. */
  provider: string | null;
  disabled: boolean;
  onSave: (text: string, transcription: NoteTranscription) => Promise<void>;
  /** Prompts shown while recording. Pass [] where they do not fit. */
  cues?: readonly string[];
  /** The first sentence shown before recording. */
  intro?: string;
  /** The box's heading, and the label of the button that starts recording. */
  title?: string;
  button?: string;
  /** The label of the button that keeps the checked words. */
  saveLabel?: string;
}) {
  const [stage, setStage] = useState<Stage>({ name: "idle" });
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const keep = useRef(true);
  const stopNote = useRef<string | undefined>(undefined);
  const request = useRef<AbortController | null>(null);

  const releaseMicrophone = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  const stop = useCallback((options: { keepAudio: boolean; note?: string }) => {
    keep.current = options.keepAudio;
    stopNote.current = options.note;
    const active = recorder.current;
    if (active && active.state !== "inactive") active.stop();
    else releaseMicrophone();
  }, [releaseMicrophone]);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio. You can type your note instead.");
      setStage({ name: "idle" });
      return;
    }
    setStage({ name: "starting" });
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
      const active = new MediaRecorder(media, type ? { mimeType: type } : undefined);
      recorder.current = active;
      chunks.current = [];
      keep.current = true;
      stopNote.current = undefined;
      active.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      active.onerror = () => {
        setError("Recording stopped unexpectedly. Try again, or type your note instead.");
        stop({ keepAudio: false });
      };
      active.onstop = () => {
        const length = Math.round((Date.now() - startedAt.current) / 1000);
        const audio = new Blob(chunks.current, { type: active.mimeType || type || "audio/webm" });
        chunks.current = [];
        releaseMicrophone();
        if (keep.current && audio.size > 0) {
          setStage({ name: "recorded", audio, seconds: length, note: stopNote.current });
        } else {
          setStage({ name: "idle" });
        }
      };
      startedAt.current = Date.now();
      setSeconds(0);
      active.start(1000);
      setStage({ name: "recording" });
    } catch (cause) {
      releaseMicrophone();
      setError(describeMicrophoneError(cause));
      setStage({ name: "idle" });
    }
  }, [releaseMicrophone, stop]);

  // The timer, and the five-minute limit.
  useEffect(() => {
    if (stage.name !== "recording") return;
    const tick = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_RECORDING_SECONDS) {
        stop({ keepAudio: true, note: "Recording stopped at the five-minute limit." });
      }
    }, 250);
    return () => clearInterval(tick);
  }, [stage.name, stop]);

  // Never keep recording in a tab nobody is looking at.
  useEffect(() => {
    if (stage.name !== "recording") return;
    const onHidden = () => {
      if (document.hidden) {
        stop({ keepAudio: true, note: "Recording stopped because you left this tab." });
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [stage.name, stop]);

  // Leaving the page releases the microphone and drops any unsent audio.
  useEffect(
    () => () => {
      keep.current = false;
      request.current?.abort();
      const active = recorder.current;
      if (active && active.state !== "inactive") active.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  const transcribe = async (audio: Blob, length: number) => {
    setError(null);
    setStage({ name: "transcribing" });
    const controller = new AbortController();
    request.current = controller;
    try {
      const form = new FormData();
      form.append("audio", audio, "voice-note");
      const result = await api<{ transcript: Transcript }>(projectId ? `/api/projects/${projectId}/transcribe` : "/api/transcribe", {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
      setStage({ name: "review", transcript: result.transcript, text: result.transcript.text });
    } catch (cause) {
      if (controller.signal.aborted) {
        setStage({ name: "idle" });
        return;
      }
      setError((cause as Error).message);
      // Keep the recording so a failed request does not cost a retake.
      setStage({ name: "recorded", audio, seconds: length });
    } finally {
      request.current = null;
    }
  };

  const begin = () => {
    if (provider === "elevenlabs" && !noticeAccepted()) setStage({ name: "notice" });
    else void start();
  };

  const acceptNotice = () => {
    try {
      window.localStorage.setItem(CONSENT_KEY, "yes");
    } catch {
      // Without storage the notice simply shows again next time.
    }
    void start();
  };

  return (
    <div className="glass-inner mt-4 rounded-2xl p-4" data-voice-stage={stage.name}>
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

      {stage.name === "idle" && (
        <>
          <Hint>
            {intro} You’ll check the words before they’re saved.
          </Hint>
          <Button className="mt-3" disabled={disabled} onClick={begin}>
            {button}
          </Button>
        </>
      )}

      {stage.name === "notice" && (
        <div className="cc-rise mt-2 space-y-2 text-sm text-stone-800" role="group" aria-label="Before you record">
          <p className="font-medium">Before you record</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Your recording is sent to ElevenLabs, a third-party transcription service, to be turned into text.
            </li>
            <li>This app does not save the audio. Only the transcript you approve is kept, <StoredWhere />.</li>
            <li>
              This app asks ElevenLabs to delete each transcript, and with it the recording, straight away.
              ElevenLabs may still keep copies in its backups for up to 30 days, and its debugging and moderation
              logs may keep data about the request. It is not zero retention.
            </li>
            <li>The ElevenLabs account for this app is set so recordings are not used to train its models.</li>
            <li>Avoid saying anything you would not want a third party to hold. You can always type instead.</li>
            <OnlyWhen hosted>
              <li>Keep each recording to about three minutes. Longer ones are too large to send.</li>
            </OnlyWhen>
          </ul>
          <div className="cc-actions pt-1">
            <Button variant="quiet" onClick={() => setStage({ name: "idle" })}>
              Not now
            </Button>
            <Button variant="primary" onClick={acceptNotice}>
              I understand, start recording
            </Button>
          </div>
        </div>
      )}

      {stage.name === "starting" && <p className="mt-2 text-sm text-stone-600">Waiting for the microphone…</p>}

      {stage.name === "recording" && (
        <div className="cc-rise mt-2">
          <p className="flex items-center gap-2 text-sm font-medium text-red-700" role="status">
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" aria-hidden />
            Recording {formatClock(seconds)} of {formatClock(MAX_RECORDING_SECONDS)}
          </p>
          {cues.length > 0 && (
            <p className="cc-rise mt-2 text-xs text-stone-500">If you are stuck, try: {cues.join(" · ")}</p>
          )}
          <div className="mt-3 cc-actions">
            <Button variant="quiet" onClick={() => stop({ keepAudio: false })}>
              Cancel and discard
            </Button>
            <Button variant="primary" onClick={() => stop({ keepAudio: true })}>
              Stop
            </Button>
          </div>
        </div>
      )}

      {stage.name === "recorded" && (
        <div className="cc-rise mt-2">
          <p className="text-sm text-stone-800">
            {stage.note ? `${stage.note} ` : ""}
            {formatClock(stage.seconds)} recorded. It has not been sent anywhere yet.
          </p>
          <div className="mt-3 cc-actions">
            <Button variant="quiet" onClick={() => setStage({ name: "idle" })}>
              Discard
            </Button>
            <Button variant="primary" onClick={() => void transcribe(stage.audio, stage.seconds)}>
              Transcribe
            </Button>
          </div>
        </div>
      )}

      {stage.name === "transcribing" && (
        <div className="cc-rise mt-2 flex flex-wrap items-center gap-3">
          <p className="text-sm text-stone-600" role="status">
            Transcribing…
          </p>
          <Button variant="quiet" onClick={() => request.current?.abort()}>
            Cancel
          </Button>
        </div>
      )}

      {stage.name === "review" && (
        <div className="cc-rise mt-2">
          <p className="text-sm text-stone-800">Read this through and fix anything that was misheard, especially names.</p>
          {stage.transcript.transcription.provider === "whisper" && (
            <p className="cc-rise mt-1 text-xs text-stone-500">Transcribed on this Mac. The recording was not sent anywhere.</p>
          )}
          {stage.transcript.remoteTranscriptDeleted === false && (
            <p className="cc-rise mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              ElevenLabs did not confirm deleting its copy of this transcript.{" "}
              <OnlyWhen hosted={false}>You can remove it from the history in your ElevenLabs account.</OnlyWhen>
              <OnlyWhen hosted>Tell the person who invited you, so it can be removed.</OnlyWhen>
            </p>
          )}
          <textarea
            className={`${inputClass} mt-2 min-h-32`}
            aria-label="Transcript to review"
            value={stage.text}
            maxLength={4000}
            onChange={(event) => setStage({ ...stage, text: event.target.value })}
          />
          {(() => {
            const kept = new Set(stage.kept ?? []);
            const misses = findNearMisses(stage.text, stage.transcript.names ?? []).filter(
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
                      <Button onClick={() => setStage({ ...stage, text: applySuggestion(stage.text, miss) })}>
                        Use {miss.suggestion}
                      </Button>
                      <Button
                        variant="quiet"
                        onClick={() => setStage({ ...stage, kept: [...(stage.kept ?? []), `${miss.heard}|${miss.suggestion}`] })}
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
              disabled={!stage.text.trim() || disabled}
              onClick={async () => {
                await onSave(stage.text.trim(), stage.transcript.transcription);
                setStage({ name: "idle" });
              }}
            >
              {saveLabel}
            </Button>
            <Button variant="quiet" onClick={() => setStage({ name: "idle" })}>
              Discard
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
