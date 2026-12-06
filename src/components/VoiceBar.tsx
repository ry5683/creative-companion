"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/lib/client";
import { describeMicrophoneError, pickRecordingType } from "@/lib/recording";
import { CloseIcon, KeyboardIcon, MicIcon, SendIcon, StopIcon, UndoIcon } from "./icons";
import { BarCompanion } from "./companion/BarCompanion";
import { spokenLine, stopTalking, talk } from "@/lib/talk";
import { useTalkBack } from "@/lib/talkBack";
import { Button } from "./ui";
import { usePresence } from "./usePresence";

/** Commands are short; recording stops by itself after this long. */
const MAX_COMMAND_SECONDS = 15;
/** Remembers whether the companion talks back. */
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
 * The bar at the bottom of the companion, voice first: tap the microphone
 * and say "yes to the writing, no to the photos". Typing is one tap away
 * (the keyboard button), and the bar widens into a text field only while
 * you type, listen, or read why something didn't work. The words go to
 * `onCommand`; nothing is recorded until the microphone is tapped.
 *
 * On phones the bar also holds the main tabs (`left` and `right`: Home,
 * Approved, New shoot), so there is one bar at the bottom, not two.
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

export function VoiceBar({
  projectId,
  provider,
  disabled,
  onCommand,
  placeholder = "Say or type: yes to the writing, no to the photos",
  signal = null,
  left,
  right,
}: {
  signal?: VoiceSignal | null;
  /** Shown either side of the companion while the bar is folded (the phone's tabs). */
  left?: ReactNode;
  right?: ReactNode;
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
  /** Typing was asked for (the keyboard button), so the bar opens into a text field. */
  const [typing, setTyping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  // The notice and any error rise in and sink away; a leaving error keeps its words.
  const noticeBox = usePresence(stage === "notice", 280);
  const errorBox = usePresence(error !== null, 280);
  const [shownError, setShownError] = useState(error);
  if (error !== null && error !== shownError) setShownError(error);
  const [seconds, setSeconds] = useState(0);
  /** Talk back: the companion says its replies out loud. Switched in the account menu. */
  const talkBack = useTalkBack();
  const [speaking, setSpeaking] = useState(false);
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
        else setError("I didn't hear anything. Try again, or type it.");
      } catch (cause) {
        setError((cause as Error).message);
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
    stopTalking();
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
  /** The bar opens into a field while there's something to read or type; otherwise it's folded to the mic. */
  const open = typing || !!typed.trim() || listening || busy || signal?.tone === "miss" || !!signal?.onUndo;

  const startTyping = () => {
    setTyping(true);
    // Already open (after a "didn't catch that"): just put the cursor in it. Otherwise autoFocus does.
    input.current?.focus();
  };
  const stopTyping = () => {
    setTyping(false);
    setTyped("");
  };

  return (
    <div className="space-y-2" data-voice-bar>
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
      {/*
        The soft field: a recessed strip a shade darker than the page, the
        companion's mark on the left and one plain action on the right (talk,
        stop, or send what was typed). While listening, a white and a
        periwinkle line, half the edge each, circle it clockwise.
      */}
      <form
        onSubmit={submit}
        data-open={open ? "" : undefined}
        className="cc-bar relative flex min-h-14 items-center gap-1.5 py-1.5 pl-2 pr-1.5"
      >
        {listening && (
          <svg className="cc-listen-edge" aria-hidden>
            <rect className="cc-listen-you" x="0" y="0" width="100%" height="100%" rx="18" pathLength={100} />
            <rect className="cc-listen-companion" x="0" y="0" width="100%" height="100%" rx="18" pathLength={100} />
          </svg>
        )}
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
        {!open && left && <div className="cc-bar-side">{left}</div>}
        {/* The companion lives here in Calm and Quiet: he listens while you talk and thinks while it turns into text. */}
        <span aria-hidden className="cc-voice-mark shrink-0" data-state={speaking ? "speaking" : "idle"}>
          <BarCompanion className="h-11 w-11" hold={listening ? "listen" : busy ? "think" : null} />
        </span>
        {!open ? null : signal?.tone === "miss" ? (
          // Why it didn't work, in the field itself, for a moment; tap to type instead.
          <button
            key={`why-${signal.key}`}
            type="button"
            className="cc-rise min-w-0 flex-1 truncate text-left text-[15px] text-[var(--signal-miss)]"
            title={signal.label}
            onClick={() => {
              signal.onDismiss?.();
              startTyping();
            }}
          >
            {signal.label}
          </button>
        ) : listening ? (
          <p key="listening" className="cc-rise flex-1 text-[15px] text-stone-900" role="status">
            Listening…
          </p>
        ) : busy ? (
          <p key={stage} className="cc-rise flex-1 text-[15px] text-stone-600" role="status">
            {stage === "starting" ? "Waiting for the microphone…" : "Turning that into text…"}
          </p>
        ) : (
          <>
            <label htmlFor="command" className="sr-only">
              Type a command
            </label>
            <input
              ref={input}
              // Opened with the keyboard button: the cursor goes straight in.
              autoFocus={typing}
              id="command"
              key="command"
              className="cc-appear-now min-h-[42px] min-w-0 flex-1 bg-transparent text-base text-stone-900 placeholder:text-stone-500 focus:outline-none sm:text-[15px]"
              placeholder={placeholder}
              value={typed}
              maxLength={300}
              disabled={disabled}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") stopTyping();
              }}
              onBlur={(event) => {
                // Leaving an empty field folds the bar again (but not when tapping its own buttons).
                if (!typed.trim() && !event.currentTarget.form?.contains(event.relatedTarget as Node | null)) setTyping(false);
              }}
            />
          </>
        )}
        {signal?.onUndo && (
          <button
            type="button"
            onClick={signal.onUndo}
            aria-label="Undo"
            title="Undo"
            className="cc-pop-in flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--signal-ok)] hover:bg-stone-100"
          >
            <UndoIcon className="h-5 w-5" />
          </button>
        )}
        {typed.trim() && !listening && !busy ? (
          <button
            key="send"
            type="submit"
            disabled={disabled}
            aria-label="Send"
            className="cc-pop-in cc-mic"
          >
            <SendIcon className="h-5 w-5" />
          </button>
        ) : (
          <button
            key={listening ? "stop" : "mic"}
            type="button"
            onClick={tapMic}
            disabled={disabled || busy}
            aria-pressed={listening}
            aria-label={listening ? "Stop listening" : "Speak a command"}
            data-guide="voice"
            className="cc-pop-in cc-mic"
          >
            {listening ? <StopIcon className="h-5 w-5" /> : <MicIcon className="h-5 w-5" />}
          </button>
        )}
        {!open && right && <div className="cc-bar-side">{right}</div>}
        {!open ? (
          <button type="button" onClick={startTyping} aria-label="Type instead" title="Type instead" className="cc-bar-btn">
            <KeyboardIcon className="h-5 w-5" />
          </button>
        ) : (
          typing &&
          !listening &&
          !busy && (
            <button type="button" onClick={stopTyping} aria-label="Close typing" title="Close" className="cc-bar-btn">
              <CloseIcon className="h-5 w-5" />
            </button>
          )
        )}
      </form>
    </div>
  );
}
