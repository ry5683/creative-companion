"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { api } from "@/lib/client";
import { describeMicrophoneError, pickRecordingType } from "@/lib/recording";
import { CloseIcon, KeyboardIcon, SendIcon, UndoIcon } from "./icons";
import { BarCompanion } from "./companion/BarCompanion";
import { spokenLine, stopTalking, talk } from "@/lib/talk";
import { useTalkBack } from "@/lib/talkBack";
import { isStopListening, useHandsFree } from "@/lib/handsFree";
import { PauseDetector } from "@/lib/voiceActivity";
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
 * The bar at the bottom of the companion, voice first. Your square (the
 * orange half of the mark, or the whole mark while he's docked) is the
 * microphone: tap it and say "yes to the writing, no to the photos", and
 * tap it again to stop. Nothing is recorded until it's tapped. The words go
 * to `onCommand`.
 *
 * Phones: the bar holds the main tabs (`left`: Home and Approved) with
 * your square raised in the middle and Type on its right.
 * While you talk the tabs make way for "Listening…", so your square stays
 * where your finger is and nothing covers the words. Typing, or reading why
 * something didn't work, opens the bar into a text field with your square
 * at its left.
 *
 * Computers: one bar, always open: your square on the left, the field
 * beside it.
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

/** Wider than a phone: the bar is always open, with the field beside your square. */
const WIDE = "(min-width: 761px)";
function subscribeWide(update: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}
function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
}

/** "0:07" */
function clock(seconds: number): string {
  return `0:${String(seconds).padStart(2, "0")}`;
}

/** After speaking, this long a pause ends the command. */
const PAUSE_MS = 1200;

export function VoiceBar({
  projectId,
  provider,
  disabled,
  onCommand,
  placeholder = "Say or type: yes to the writing, no to the photos",
  signal = null,
  left,
}: {
  signal?: VoiceSignal | null;
  /** Shown left of the companion while the bar is folded (the phone's tabs). */
  left?: ReactNode;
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
  /** Typing was asked for (the Type button), so the bar opens into a text field. */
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
  /** Hands-free (Settings): the mic opens again after each command, until you say "stop listening". */
  const handsFree = useHandsFree();
  /** A hands-free run is going: started by a tap, ended by a tap, a stop word or a silence. */
  const session = useRef(false);
  /** The mic should open again once the reply is done. */
  const again = useRef(false);
  const [speaking, setSpeaking] = useState(false);
  /** Set when a recording was only silence, so it is dropped rather than sent. */
  const silentOnly = useRef(false);
  /** Whether any speech was heard in the current recording. */
  const spoke = useRef(true);
  const recorder = useRef<MediaRecorder | null>(null);
  /** Your square: its edge moves with your voice while it listens (--cc-level, 0 to 1). */
  const mark = useRef<HTMLButtonElement>(null);
  const wide = useWide();
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  /** The level meter's sound context (see wakeMeter). */
  const audio = useRef<AudioContext | null>(null);

  const release = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  useEffect(() => release, [release]);
  useEffect(
    () => () => {
      void audio.current?.close().catch(() => undefined);
    },
    [],
  );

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
        if (session.current && isStopListening(text)) {
          session.current = false;
          void talk("Okay. Tap me when you need me.");
        } else if (text) {
          onCommand(text, "voice");
          again.current = session.current;
        } else {
          session.current = false;
          setError("I didn't hear anything. Try again, or type it.");
        }
      } catch (cause) {
        session.current = false;
        setError((cause as Error).message);
      } finally {
        setStage("idle");
      }
    },
    [projectId, onCommand],
  );

  /**
   * The level meter, made during the tap itself: a browser only lets sound
   * run once you've tapped, and one made later (after the permission
   * prompt) can start paused, hearing nothing, so the mic never knew you'd
   * stopped talking.
   */
  const wakeMeter = () => {
    try {
      audio.current ??= new AudioContext();
      if (audio.current.state === "suspended") void audio.current.resume();
    } catch {
      audio.current = null;
    }
  };

  /**
   * Ends the recording when the photographer stops talking, so there is no
   * second tap (see lib/voiceActivity: it learns the room's noise first). A
   * recording that was only silence is dropped, not sent.
   */
  const watchForPause = (media: MediaStream, active: MediaRecorder) => {
    const context = audio.current;
    if (!context) return; // No level meter here: tap to stop, as before.
    if (context.state === "suspended") void context.resume();
    spoke.current = false;
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    const source = context.createMediaStreamSource(media);
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const pause = new PauseDetector({ pauseMs: PAUSE_MS });
    const timer = setInterval(() => {
      if (active.state === "inactive") {
        clearInterval(timer);
        source.disconnect();
        mark.current?.style.removeProperty("--cc-level");
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      const level = Math.sqrt(sum / samples.length);
      mark.current?.style.setProperty("--cc-level", Math.min(1, level * 9).toFixed(2));
      const heard = pause.feed(level, performance.now());
      if (heard === "speaking") spoke.current = true;
      else if (heard === "stop" || heard === "nothing") active.stop();
    }, 50);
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
        // Nothing said at all: hands-free rests until the next tap.
        if (!spoke.current && !silentOnly.current) session.current = false;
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

  // Hands-free: once he's done (the reply said, the work finished), the mic opens again.
  const working = signal?.tone === "working";
  useEffect(() => {
    if (!again.current || stage !== "idle" || speaking || working) return;
    const timer = setTimeout(() => {
      if (!again.current || !session.current) return;
      again.current = false;
      void start();
    }, 650);
    return () => clearTimeout(timer);
  }, [stage, speaking, working, start]);

  const tapMic = () => {
    stopTalking();
    wakeMeter();
    if (stage === "recording") {
      // Your tap ends a hands-free run too.
      session.current = false;
      again.current = false;
      return stop();
    }
    session.current = handsFree;
    if (provider === "elevenlabs" && !noticeAccepted()) return setStage("notice");
    void start();
  };

  const accept = () => {
    wakeMeter();
    session.current = handsFree;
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
  /** Something to read or type in the field: why it didn't work, an undo, or what you're typing. */
  const reading = typing || !!typed.trim() || signal?.tone === "miss" || !!signal?.onUndo;
  /**
   * Open: the field, with your square at its left (always on computers).
   * On phones, talking alone keeps the bar folded: the tabs make way for
   * "Listening…" and your square stays in the middle, under your finger.
   */
  const open = wide || reading;
  const talking = !open && (listening || busy);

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
          <div className="cc-actions">
            <Button variant="quiet" onClick={() => setStage("idle")}>
              Not now
            </Button>
            <Button variant="primary" onClick={accept}>
              I understand, start listening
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
        The soft field: frosted glass, your square on the left (it's the
        microphone), and one plain action on the right when there is one
        (send what was typed, undo). While listening, a line in your color
        and one in his circle the edge clockwise, and your square's own edge
        moves with your voice.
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
        {!open && !talking && left && <div className="cc-bar-side">{left}</div>}
        {talking && (
          // The tabs make way: what's happening, on the left, clear of your square.
          <p key={stage} className="cc-talk-side cc-rise" role="status">
            {listening ? (
              <>
                Listening… <span className="cc-talk-clock">{clock(seconds)}</span>
              </>
            ) : stage === "starting" ? (
              "Waiting for the mic…"
            ) : (
              "Turning it into text…"
            )}
          </p>
        )}
        {/*
          Your square is the microphone. The companion lives here in Calm and
          Quiet (the whole mark), and docks here in Lively: he listens while
          you talk and thinks while it turns into text.
        */}
        <button
          ref={mark}
          type="button"
          onClick={tapMic}
          disabled={disabled || busy}
          aria-pressed={listening}
          aria-label={listening ? "Stop listening" : "Speak a command"}
          title={listening ? "Tap to stop" : "Tap to talk"}
          data-guide="voice"
          data-state={listening ? "listening" : speaking ? "speaking" : "idle"}
          className="cc-voice-mark"
        >
          {listening && (
            <>
              <span className="cc-voice-ring" aria-hidden />
              <span className="cc-voice-ring cc-voice-ring-comp" aria-hidden />
            </>
          )}
          <BarCompanion className="cc-voice-mark-size" hold={listening ? "listen" : busy ? "think" : null} />
        </button>
        {talking && (
          <p className="cc-talk-side cc-talk-hint" aria-hidden>
            {listening ? "Tap to stop" : ""}
          </p>
        )}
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
            Listening… <span className="cc-talk-clock">{clock(seconds)}</span>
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
              // Opened with Type: the cursor goes straight in.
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
        {open && typed.trim() && !listening && !busy && (
          <button key="send" type="submit" disabled={disabled} aria-label="Send" className="cc-pop-in cc-mic">
            <SendIcon className="h-5 w-5" />
          </button>
        )}
        {!open && !talking && (
          <button type="button" onClick={startTyping} aria-label="Type instead" className="cc-tab cc-type-tab">
            <KeyboardIcon className="h-[22px] w-[22px]" />
            <span className="cc-tab-name">Type</span>
          </button>
        )}
        {open && !wide && typing && !listening && !busy && (
          <button type="button" onClick={stopTyping} aria-label="Close typing" title="Close" className="cc-bar-btn">
            <CloseIcon className="h-5 w-5" />
          </button>
        )}
      </form>
    </div>
  );
}
