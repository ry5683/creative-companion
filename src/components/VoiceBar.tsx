"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import { describeMicrophoneError, pickRecordingType } from "@/lib/recording";
import { CompanionMark, MicIcon, SpeakerIcon, UndoIcon } from "./icons";
import { spokenLine, stopTalking, talk } from "@/lib/talk";
import { Button } from "./ui";
import { usePresence } from "./usePresence";

/** Commands are short; recording stops by itself after this long. */
const MAX_COMMAND_SECONDS = 15;
/** Remembers whether the companion talks back. */
const TALK_KEY = "cc-talk-back";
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
/** How a command was taken, shown as colour in the bar (the words go to screen readers only). */
export type VoiceSignal = {
  key: number;
  tone: "ok" | "miss" | "working" | "pending";
  label: string;
  /** For "pending": how long until it acts. */
  pendingMs?: number;
  /** For "pending": stop it before it acts. */
  onUndo?: () => void;
  /** For "miss": put the bar back to normal straight away. */
  onDismiss?: () => void;
};

/** Quieter than this (0 to 1) counts as silence. */
const SILENCE_LEVEL = 0.02;
/** After speaking, this long a pause ends the command. */
const PAUSE_MS = 1300;
/** In keep-listening mode, nothing said for this long starts a fresh recording, so no long silent audio is sent. */
const IDLE_RESTART_MS = 12000;

export function VoiceBar({
  projectId,
  provider,
  disabled,
  onCommand,
  placeholder = "Say or type: yes to the writing, no to the photos",
  signal = null,
}: {
  signal?: VoiceSignal | null;
  /** The shoot the command is about; none on the home page. */
  projectId?: string;
  placeholder?: string;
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
  /** Keep listening: start again after each command, until switched off. Never on by itself. */
  const [keep, setKeep] = useState(false);
  /** Talk back: the companion says its replies out loud. On unless turned off; remembered. */
  const [talkBack, setTalkBack] = useState(true);
  useEffect(() => {
    try {
      // Read once on arrival: localStorage isn't there while rendering on the server.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (window.localStorage.getItem(TALK_KEY) === "off") setTalkBack(false);
    } catch {
      // Stays on.
    }
  }, []);
  const [speaking, setSpeaking] = useState(false);
  const keepRef = useRef(false);
  useEffect(() => {
    keepRef.current = keep;
  }, [keep]);
  /** Set when a recording was only silence, so it is dropped rather than sent. */
  const silentOnly = useRef(false);
  /** Whether any speech was heard in the current recording. */
  const spoke = useRef(true);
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
        const where = projectId ? `/api/projects/${projectId}/transcribe` : "/api/transcribe";
        const { transcript } = await api<{ transcript: { text: string } }>(where, {
          method: "POST",
          body: form,
        });
        const text = transcript.text.trim();
        if (text) onCommand(text, "voice");
        else if (!keepRef.current) setError("I didn't hear anything. Try again, or type it.");
      } catch (cause) {
        if (!keepRef.current) setError((cause as Error).message);
      } finally {
        setStage("idle");
      }
    },
    [projectId, onCommand],
  );

  /**
   * Ends the recording when the photographer stops talking, so there is no
   * second tap. A recording that was only silence is dropped, not sent.
   */
  const watchForPause = (media: MediaStream, active: MediaRecorder) => {
    let context: AudioContext;
    try {
      context = new AudioContext();
    } catch {
      return; // No level meter here: tap to stop, as before.
    }
    spoke.current = false;
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(media).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const startedAt = performance.now();
    let heard = false;
    let quietSince = performance.now();
    const timer = setInterval(() => {
      if (active.state === "inactive") {
        clearInterval(timer);
        void context.close();
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      const level = Math.sqrt(sum / samples.length);
      const now = performance.now();
      if (level > SILENCE_LEVEL) {
        heard = true;
        spoke.current = true;
        quietSince = now;
      } else if (heard && now - quietSince > PAUSE_MS) {
        active.stop();
      } else if (!heard && keepRef.current && now - startedAt > IDLE_RESTART_MS) {
        silentOnly.current = true;
        active.stop();
      }
    }, 100);
  };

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
        // Nothing said (or listening was switched off): drop it quietly, no error.
        const dropped = silentOnly.current || !spoke.current;
        silentOnly.current = false;
        if (audio.size > 0 && !dropped) void transcribe(audio);
        else setStage("idle");
      };
      watchForPause(media, active);
      setSeconds(0);
      active.start(500);
      setStage("recording");
    } catch (cause) {
      release();
      setError(describeMicrophoneError(cause));
      setStage("idle");
    }
  }, [release, transcribe]);

  // Say each reply out loud, once. Listening pauses meanwhile, so the
  // companion never hears (and acts on) its own voice.
  const spokenKey = useRef<number | null>(null);
  useEffect(() => {
    if (!talkBack || !signal || spokenKey.current === signal.key) return;
    spokenKey.current = signal.key;
    const line = spokenLine(signal.label, signal.tone);
    if (!line) return;
    if (recorder.current && recorder.current.state !== "inactive") {
      silentOnly.current = true;
      recorder.current.stop();
    }
    void (async () => {
      setSpeaking(true);
      await talk(line);
      setSpeaking(false);
    })();
  }, [signal, talkBack]);

  // Keep listening: once a command is handled, listen again.
  useEffect(() => {
    if (!keep || stage !== "idle" || disabled || speaking) return;
    const timer = setTimeout(() => void start(), 600);
    return () => clearTimeout(timer);
  }, [keep, stage, disabled, speaking, start]);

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

  const toggleTalkBack = () => {
    const next = !talkBack;
    setTalkBack(next);
    if (!next) stopTalking();
    try {
      window.localStorage.setItem(TALK_KEY, next ? "on" : "off");
    } catch {
      // Not remembered this time.
    }
  };

  const tapMic = () => {
    stopTalking();
    if (stage === "recording") {
      setKeep(false);
      return stop();
    }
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
    <div className="sticky bottom-3 z-10 space-y-2" data-voice-bar>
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
      <form onSubmit={submit} className="glass relative flex items-center gap-2 rounded-2xl p-1.5 pl-1.5">
        {signal && (
          <span key={signal.key} className="cc-signal" data-tone={signal.tone} aria-hidden>
            {signal.tone === "pending" && (
              <span className="cc-signal-line" style={{ ["--signal-ms" as string]: `${signal.pendingMs ?? 4000}ms` }} />
            )}
          </span>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {signal?.label ?? ""}
        </span>
        {signal?.onUndo && (
          <button
            type="button"
            onClick={signal.onUndo}
            aria-label="Undo"
            title="Undo"
            className="cc-pop-in order-last flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--signal-ok)] hover:bg-stone-100"
          >
            <UndoIcon className="h-5 w-5" />
          </button>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={talkBack}
          onClick={toggleTalkBack}
          title={talkBack ? "Talk back is on: the companion answers out loud" : "Talk back is off"}
          aria-label="Talk back"
          className={`order-last flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${talkBack ? "text-violet-700" : "text-stone-400"} hover:bg-stone-100`}
        >
          <SpeakerIcon className="h-5 w-5" muted={!talkBack} />
        </button>
        <span
          aria-hidden
          className="cc-voice-mark order-last shrink-0"
          data-state={speaking ? "speaking" : listening ? "listening" : "idle"}
        >
          <CompanionMark className="h-6 w-6" />
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={keep}
          onClick={() => {
            const next = !keep;
            setKeep(next);
            if (!next) {
              // Switching off is not a command: whatever was being heard is dropped, without an error.
              silentOnly.current = true;
              stop();
            }
            else if (provider === "elevenlabs" && !noticeAccepted()) setStage("notice");
          }}
          disabled={disabled}
          title={keep ? "Stop listening" : "Keep listening: no need to tap before each command"}
          className={`order-last shrink-0 rounded-md px-2 text-xs font-medium ${keep ? "text-red-700" : "text-stone-500 hover:text-stone-800"}`}
        >
          {keep ? "● Listening on" : "Keep listening"}
        </button>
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
        {signal?.tone === "miss" ? (
          // Why it didn't work, in the bar itself, for a moment; tap to type instead.
          <button
            key={`why-${signal.key}`}
            type="button"
            className="cc-rise min-w-0 flex-1 truncate text-left text-sm text-[var(--signal-miss)]"
            title={signal.label}
            onClick={() => signal.onDismiss?.()}
          >
            {signal.label}
          </button>
        ) : listening ? (
          <p key="listening" className="cc-rise flex flex-1 items-center gap-2 text-sm text-stone-800" role="status">
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" aria-hidden />
            {keep ? "Listening… just talk" : "Listening… stops when you do"}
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
              placeholder={placeholder}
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
