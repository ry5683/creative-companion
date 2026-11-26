"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import { describeMicrophoneError, pickRecordingType } from "@/lib/recording";
import { MicIcon } from "./icons";
import { Button } from "./ui";
import { usePresence } from "./usePresence";

/** Commands are short; recording stops by itself after this long. */
const MAX_COMMAND_SECONDS = 15;
/** Shared with voice notes: the notice is shown once per browser. */
const CONSENT_KEY = "cc-voice-notice-accepted";

function noticeAccepted(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === "yes";
  } catch {
    return false;
  }
}

type Stage = "idle" | "notice" | "starting" | "recording" | "transcribing";

/**
 * The bar at the bottom of the companion: tap the microphone and say "yes to
 * the writing, no to the photos", or type it. The words go to `onCommand`;
 * nothing is recorded until the microphone is tapped, and a red dot shows
 * while it listens.
 */
export function VoiceBar({
  projectId,
  provider,
  disabled,
  onCommand,
}: {
  projectId: string;
  /** "whisper", "elevenlabs", "mock", or null while unknown. */
  provider: string | null;
  disabled: boolean;
  onCommand: (text: string, source: "voice" | "typed") => void;
}) {
  const [stage, setStage] = useState<Stage>("idle");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The notice and any error rise in and sink away; a leaving error keeps its words.
  const noticeBox = usePresence(stage === "notice", 280);
  const errorBox = usePresence(error !== null, 280);
  const [shownError, setShownError] = useState(error);
  if (error !== null && error !== shownError) setShownError(error);
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);

  const release = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  useEffect(() => release, [release]);

  const transcribe = useCallback(
    async (audio: Blob) => {
      setStage("transcribing");
      try {
        const form = new FormData();
        form.append("audio", audio, "command.webm");
        const { transcript } = await api<{ transcript: { text: string } }>(`/api/projects/${projectId}/transcribe`, {
          method: "POST",
          body: form,
        });
        const text = transcript.text.trim();
        if (text) onCommand(text, "voice");
        else setError("I didn't hear anything. Try again, or type it.");
      } catch (cause) {
        setError((cause as Error).message);
      } finally {
        setStage("idle");
      }
    },
    [projectId, onCommand],
  );

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio. Type it instead.");
      return;
    }
    setStage("starting");
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
      const active = new MediaRecorder(media, type ? { mimeType: type } : undefined);
      recorder.current = active;
      chunks.current = [];
      active.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      active.onstop = () => {
        const audio = new Blob(chunks.current, { type: active.mimeType || type || "audio/webm" });
        chunks.current = [];
        release();
        if (audio.size > 0) void transcribe(audio);
        else setStage("idle");
      };
      setSeconds(0);
      active.start(500);
      setStage("recording");
    } catch (cause) {
      release();
      setError(describeMicrophoneError(cause));
      setStage("idle");
    }
  }, [release, transcribe]);

  const stop = useCallback(() => {
    const active = recorder.current;
    if (active && active.state !== "inactive") active.stop();
  }, []);

  // The clock while listening, and the automatic stop.
  useEffect(() => {
    if (stage !== "recording") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [stage]);
  useEffect(() => {
    if (stage === "recording" && seconds >= MAX_COMMAND_SECONDS) stop();
  }, [stage, seconds, stop]);

  const tapMic = () => {
    if (stage === "recording") return stop();
    if (provider === "elevenlabs" && !noticeAccepted()) return setStage("notice");
    void start();
  };

  const accept = () => {
    try {
      window.localStorage.setItem(CONSENT_KEY, "yes");
    } catch {
      // Asked again next time.
    }
    void start();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    setError(null);
    onCommand(text, "typed");
  };

  const listening = stage === "recording";
  const busy = stage === "starting" || stage === "transcribing";

  return (
    <div className="sticky bottom-3 z-10 space-y-2">
      {noticeBox.mounted && (
        <div
          className={`${noticeBox.leaving ? "cc-sink pointer-events-none" : "cc-rise"} glass space-y-2 rounded-2xl p-4 text-sm text-stone-800`}
          role="group"
          aria-label="Before you speak"
        >
          <p className="font-medium">Before you speak</p>
          <p>
            What you say is sent to ElevenLabs to be turned into text, then the app asks ElevenLabs to delete it. Its
            backups can keep copies for up to 30 days, so this is not zero retention. The audio is not saved here.
            You can always type instead.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={accept}>
              I understand, start listening
            </Button>
            <Button variant="quiet" onClick={() => setStage("idle")}>
              Not now
            </Button>
          </div>
        </div>
      )}
      {errorBox.mounted && shownError && (
        <p
          role="alert"
          className={`${errorBox.leaving ? "cc-sink" : "cc-rise"} flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900`}
        >
          <span>{shownError}</span>
          <button type="button" className="shrink-0 font-medium underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </p>
      )}
      <form onSubmit={submit} className="glass flex items-center gap-2 rounded-2xl p-1.5 pl-1.5">
        <button
          type="button"
          onClick={tapMic}
          disabled={disabled || busy}
          aria-pressed={listening}
          aria-label={listening ? "Stop listening" : "Speak a command"}
          className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors duration-300 disabled:opacity-50 ${
            listening ? "border-stone-300 bg-stone-100 text-stone-700" : "accent-gradient border-transparent"
          }`}
        >
          {/* While listening, a small red stop square sits inside a quiet button. */}
          {listening ? (
            <span key="stop" className="cc-pop-in h-3 w-3 rounded-xs bg-red-600" aria-hidden />
          ) : (
            <span key="mic" className="cc-pop-in">
              <MicIcon className="h-5 w-5" />
            </span>
          )}
        </button>
        {listening ? (
          <p key="listening" className="cc-rise flex flex-1 items-center gap-2 text-sm text-stone-800" role="status">
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" aria-hidden />
            Listening… tap to stop ({MAX_COMMAND_SECONDS - seconds}s)
          </p>
        ) : busy ? (
          <p key={stage} className="cc-rise flex-1 text-sm text-stone-600" role="status">
            {stage === "starting" ? "Waiting for the microphone…" : "Turning that into text…"}
          </p>
        ) : (
          <>
            <label htmlFor="command" className="sr-only">
              Type a command
            </label>
            <input
              id="command"
              key="command"
              className="cc-appear-now min-w-0 flex-1 bg-transparent px-1 text-base text-stone-900 placeholder:text-stone-500 focus:outline-none sm:text-sm"
              placeholder="Say or type: yes to the writing, no to the photos"
              value={typed}
              maxLength={300}
              disabled={disabled}
              onChange={(event) => setTyped(event.target.value)}
            />
            {typed.trim() && (
              <Button type="submit" variant="primary" disabled={disabled} className="cc-pop-in shrink-0">
                Go
              </Button>
            )}
          </>
        )}
      </form>
    </div>
  );
}
