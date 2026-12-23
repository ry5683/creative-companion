"use client";

/*
 * The bar at the bottom of the app's pages: the tabs, the microphone, the typing box
 * and Companion's place in it.
 *
 * It listens (lib/recording.ts), has the recording turned into words by
 * /api/transcribe, and hands the words to VoiceContext.tsx, which decides what
 * to do with them. Companion himself is drawn in companion/BarCompanion.tsx.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode, type RefObject } from "react";
import { api } from "@/lib/client";
import { companionReact, companionSay } from "@/lib/companion/store";
import { setCompanionExpression } from "@/lib/companion/mood";
import { describeMicrophoneError, pickRecordingType } from "@/lib/recording";
import { ALWAYS_ON_ENABLED, parseWakeWord } from "@/lib/wakeWord";
import { CloseIcon, KeyboardIcon, SendIcon, UndoIcon } from "./icons";
import { YouTab } from "./NavTabs";
import { ConnectionDot } from "./ConnectionDot";
import { BarCompanion } from "./companion/BarCompanion";
import { spokenLine, stopTalking, talk } from "@/lib/talk";
import { useTalkBack } from "@/lib/talkBack";
import { isStopListening, setHandsFree, useHandsFree } from "@/lib/handsFree";
import { PauseDetector } from "@/lib/voiceActivity";
import { Button } from "./ui";
import { usePresence } from "./usePresence";
import { YourSquareLight, YourSquareWords } from "./YourSquareStatus";
import { useMicHint } from "@/lib/companion/micHint";
import { useShownMode } from "@/lib/companion/store";
import { LESS_FADE_MS, reduceMotion, stretchesFor } from "@/lib/access";

/** Fired after an OS file picker closes so hands-free voice resumes right away. */
export const RESUME_VOICE_EVENT = "cc-voice-resume";

/** Fired just before an OS file picker opens: hands-free voice lets go of the microphone. */
export const PAUSE_VOICE_EVENT = "cc-voice-pause";

/**
 * True while a file picker is open or its files are being read. On iPhones,
 * holding the microphone while photos are picked makes the picked files
 * unreadable (NotReadableError), so hands-free listening waits meanwhile.
 */
const pickerOpen = { current: false };
let pickerFallback: ReturnType<typeof setTimeout> | null = null;

/** Asks hands-free listening to check whether it can start again (a reply finished, say). Never ends a picker pause. */
const RETRY_VOICE_EVENT = "cc-voice-retry";

/** Lets go of the microphone because a file picker is about to open. */
function pauseForPicker(): void {
  pickerOpen.current = true;
  window.dispatchEvent(new CustomEvent(PAUSE_VOICE_EVENT));
}

if (typeof window !== "undefined") {
  window.addEventListener(RESUME_VOICE_EVENT, () => {
    pickerOpen.current = false;
    if (pickerFallback) clearTimeout(pickerFallback);
    pickerFallback = null;
  });
  // Pressing a button that opens a file picker lets go of the mic at once, a
  // moment before the click itself, so the phone has time to close the
  // microphone before its photo picker opens.
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target instanceof Element && event.target.closest("[data-file-picker]")) pauseForPicker();
    },
    { capture: true },
  );
}

/**
 * Opens a file input's picker with the microphone released first. Whoever
 * handles the chosen files fires RESUME_VOICE_EVENT once they've been read;
 * if nothing is chosen and the browser sends no cancel event, listening
 * comes back on its own a little after the page regains focus.
 */
export function openFilePicker(input: HTMLInputElement | null): void {
  if (!input) return;
  pauseForPicker();
  const onFocus = () => {
    window.removeEventListener("focus", onFocus);
    if (pickerFallback) clearTimeout(pickerFallback);
    pickerFallback = setTimeout(() => {
      if (pickerOpen.current) window.dispatchEvent(new CustomEvent(RESUME_VOICE_EVENT));
    }, 20_000);
  };
  window.addEventListener("focus", onFocus);
  input.click();
}

/** Active follow-up window (ms) after saying bare "Hey Companion". */
const WAKE_WINDOW_MS = 12_000;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function speechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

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
 * The bar at the bottom of the companion, voice first. Your tab (the
 * orange half of the mark, or the whole mark while he's docked) is the
 * microphone: tap it and say "yes to the writing, no to the photos", and
 * tap it again to stop. Nothing is recorded until it's tapped. The words go
 * to `onCommand`.
 *
 * Phones: the bar holds the main tabs (`left`: Home and Shoots) with
 * your tab raised in the middle and Type and You on its right.
 * While you talk the tabs make way for "Listening…", so your tab stays
 * where your finger is and nothing covers the words. Typing, or reading why
 * something didn't work, opens the bar into a text field with your tab
 * at its left.
 *
 * Computers: one bar, always open: your tab on the left, the field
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

/** Wider than a phone: the bar is always open, with the field beside your tab. */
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
  /**
   * Hands-free (Settings): after a tap, the mic reopens after each command.
   * With Always on built in (ALWAYS_ON_ENABLED, still in the works) it also
   * listens for "Hey Companion" between commands.
   */
  const handsFree = useHandsFree();
  /** A hands-free run is going: started by a tap, ended by a tap, a stop word or a silence. */
  const session = useRef(false);
  /** The mic should open again once the reply is done. */
  const again = useRef(false);
  const [speaking, setSpeaking] = useState(false);
  const shown = useShownMode();
  const micHint = useMicHint(disabled);
  const [wakeAwake, setWakeAwake] = useState(false);
  const handsFreeRef = useRef(handsFree);
  const awakeUntil = useRef(0);
  const speakingRef = useRef(speaking);
  const stageRef = useRef<Stage>(stage);
  useEffect(() => {
    stageRef.current = stage;
    speakingRef.current = speaking;
    handsFreeRef.current = handsFree;
  }, [stage, speaking, handsFree]);

  /** Set when a recording was only silence, so it is dropped rather than sent. */
  const silentOnly = useRef(false);
  /** Whether any speech was heard in the current recording. */
  const spoke = useRef(true);
  const recorder = useRef<MediaRecorder | null>(null);
  /** Your tab: its edge moves with your voice while it listens (--cc-level, 0 to 1). */
  const mark = useRef<HTMLButtonElement>(null);
  const wide = useWide();
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  /** The level meter's sound context (see wakeMeter). */
  const audio = useRef<AudioContext | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const standbyStream = useRef<MediaStream | null>(null);
  const standbyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const release = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  const stopStandby = useCallback(() => {
    if (standbyTimer.current) {
      clearTimeout(standbyTimer.current);
      standbyTimer.current = null;
    }
    if (recognition.current) {
      const rec = recognition.current;
      recognition.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        if (rec.abort) rec.abort();
        else rec.stop();
      } catch {
        // Already stopped.
      }
    }
    if (standbyStream.current) {
      standbyStream.current.getTracks().forEach((t) => t.stop());
      standbyStream.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      release();
      stopStandby();
      void audio.current?.close().catch(() => undefined);
    };
  }, [release, stopStandby]);

  const setHandsFreeEnabled = useCallback((next: boolean) => {
    handsFreeRef.current = next;
    setHandsFree(next);
    if (!next) {
      session.current = false;
      again.current = false;
      awakeUntil.current = 0;
      setWakeAwake(false);
      stopStandby();
    }
  }, [stopStandby]);

  const handleWakeTranscript = useCallback(
    (raw: string, requireWake: boolean) => {
      const text = raw.trim();
      if (!text) return;
      if (!requireWake) {
        if (session.current && isStopListening(text)) {
          // Ends this run. The Hands-free setting stays on for next time
          // (Always on, still in the works, switches itself off instead).
          session.current = false;
          again.current = false;
          if (ALWAYS_ON_ENABLED) setHandsFreeEnabled(false);
          void talk("Okay. Tap your tab when you need me.");
        } else {
          onCommand(text, "voice");
          again.current = session.current;
        }
        return;
      }
      const res = parseWakeWord(text, awakeUntil.current);
      if (!res.matched) return;
      if (res.sleep || isStopListening(res.command)) {
        setHandsFreeEnabled(false);
        companionSay("Okay, pausing hands-free listening.", 2000);
        return;
      }
      if (res.bare) {
        awakeUntil.current = Date.now() + WAKE_WINDOW_MS;
        setWakeAwake(true);
        setCompanionExpression("curious", 10);
        companionReact("curious");
        companionSay("I'm listening.", 1800);
        return;
      }
      awakeUntil.current = Date.now() + WAKE_WINDOW_MS;
      setWakeAwake(true);
      onCommand(res.command, "voice");
    },
    [onCommand, setHandsFreeEnabled],
  );

  useEffect(() => {
    if (!wakeAwake) return;
    const id = setInterval(() => {
      if (Date.now() >= awakeUntil.current) setWakeAwake(false);
    }, 500);
    return () => clearInterval(id);
  }, [wakeAwake]);

  const transcribe = useCallback(
    async (audio: Blob, requireWake = false) => {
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
        if (text) handleWakeTranscript(text, requireWake);
        else if (!requireWake) {
          session.current = false;
          setCompanionExpression("confused", 10);
          companionReact("confused");
          setError("I didn't hear anything. Try again, or type it.");
        }
      } catch (cause) {
        if (!requireWake) {
          session.current = false;
          setCompanionExpression("confused", 10);
          companionReact("confused");
          setError((cause as Error).message);
        }
      } finally {
        setStage("idle");
      }
    },
    [projectId, handleWakeTranscript],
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
  // companion never hears (and acts on) its own voice, then resumes.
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
      window.dispatchEvent(new CustomEvent(RETRY_VOICE_EVENT));
    })();
  }, [signal, talkBack]);

  // Always-on hands-free wake-word loop ("Hey Companion").
  // Uses Web SpeechRecognition when available (zero-latency continuous wake listening),
  // or falls back to a continuous MediaRecorder VAD loop (for browsers without SpeechRecognition).
  useEffect(() => {
    if (!ALWAYS_ON_ENABLED || !handsFree || disabled) {
      stopStandby();
      return;
    }
    if (speaking || stage !== "idle") {
      stopStandby();
      return;
    }
    if (provider === "elevenlabs" && !noticeAccepted()) return;

    let cancelled = false;
    const Ctor = speechRecognitionCtor();

    const startSpeechLoop = () => {
      if (cancelled || !Ctor || !handsFreeRef.current || pickerOpen.current || speakingRef.current || stageRef.current !== "idle") return;
      stopStandby();
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = "en-US";
      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal && item[0]?.transcript) {
            handleWakeTranscript(item[0].transcript, true);
          }
        }
      };
      rec.onerror = (event) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setHandsFreeEnabled(false);
          setError("Microphone access was blocked. Allow the mic to use hands-free mode.");
        }
      };
      rec.onend = () => {
        recognition.current = null;
        if (!cancelled && handsFreeRef.current && !pickerOpen.current && !speakingRef.current && stageRef.current === "idle" && !document.hidden) {
          standbyTimer.current = setTimeout(startSpeechLoop, 250);
        }
      };
      recognition.current = rec;
      try {
        rec.start();
      } catch {
        standbyTimer.current = setTimeout(startSpeechLoop, 600);
      }
    };

    const startVadLoop = async () => {
      if (cancelled || !handsFreeRef.current || pickerOpen.current || speakingRef.current || stageRef.current !== "idle") return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return;
      try {
        const media = standbyStream.current ?? (await navigator.mediaDevices.getUserMedia({ audio: true }));
        if (cancelled || pickerOpen.current) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        standbyStream.current = media;
        const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
        const active = new MediaRecorder(media, type ? { mimeType: type } : undefined);
        const localChunks: Blob[] = [];
        let context: AudioContext | null = null;
        let timer: ReturnType<typeof setInterval> | null = null;
        let heard = false;

        active.ondataavailable = (ev) => {
          if (ev.data.size > 0) localChunks.push(ev.data);
        };
        active.onstop = () => {
          if (timer) clearInterval(timer);
          void context?.close();
          const audio = new Blob(localChunks, { type: active.mimeType || type || "audio/webm" });
          if (!cancelled && heard && audio.size > 0 && !speakingRef.current) {
            void transcribe(audio, true).finally(() => {
              if (!cancelled && handsFreeRef.current && !pickerOpen.current && !speakingRef.current && stageRef.current === "idle") {
                standbyTimer.current = setTimeout(() => void startVadLoop(), 180);
              }
            });
          } else if (!cancelled && handsFreeRef.current && !pickerOpen.current && !speakingRef.current && stageRef.current === "idle") {
            standbyTimer.current = setTimeout(() => void startVadLoop(), 250);
          }
        };

        try {
          context = new AudioContext();
          const analyser = context.createAnalyser();
          analyser.fftSize = 1024;
          context.createMediaStreamSource(media).connect(analyser);
          const samples = new Float32Array(analyser.fftSize);
          const pause = new PauseDetector({ pauseMs: PAUSE_MS });
          timer = setInterval(() => {
            if (cancelled || active.state === "inactive") {
              if (timer) clearInterval(timer);
              return;
            }
            analyser.getFloatTimeDomainData(samples);
            let sum = 0;
            for (const v of samples) sum += v * v;
            const level = Math.sqrt(sum / samples.length);
            const res = pause.feed(level, performance.now());
            if (res === "speaking") heard = true;
            else if (res === "stop" || res === "nothing") active.stop();
          }, 50);
        } catch {
          return;
        }
        active.start(500);
      } catch (cause) {
        setHandsFreeEnabled(false);
        setError(describeMicrophoneError(cause));
      }
    };

    const ensureRunning = () => {
      if (cancelled || document.hidden || !handsFreeRef.current || pickerOpen.current || speakingRef.current || stageRef.current !== "idle") return;
      if (Ctor) {
        if (!recognition.current) startSpeechLoop();
      } else {
        void startVadLoop();
      }
    };

    ensureRunning();
    const onFocusOrResume = () => {
      if (!cancelled) standbyTimer.current = setTimeout(ensureRunning, 150);
    };
    const onPause = () => stopStandby();
    window.addEventListener("focus", onFocusOrResume);
    document.addEventListener("visibilitychange", onFocusOrResume);
    window.addEventListener(RESUME_VOICE_EVENT, onFocusOrResume);
    window.addEventListener(RETRY_VOICE_EVENT, onFocusOrResume);
    window.addEventListener(PAUSE_VOICE_EVENT, onPause);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocusOrResume);
      document.removeEventListener("visibilitychange", onFocusOrResume);
      window.removeEventListener(RESUME_VOICE_EVENT, onFocusOrResume);
      window.removeEventListener(RETRY_VOICE_EVENT, onFocusOrResume);
      window.removeEventListener(PAUSE_VOICE_EVENT, onPause);
      stopStandby();
    };
  }, [handsFree, disabled, speaking, stage, provider, stopStandby, handleWakeTranscript, setHandsFreeEnabled, transcribe]);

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
  // Never while a file picker is open or its files are being read: on iPhones
  // the mic being on then makes the picked photos unreadable.
  const working = signal?.tone === "working";
  const [pickerTick, setPickerTick] = useState(0);
  useEffect(() => {
    const bump = () => setPickerTick((n) => n + 1);
    // A picker opening mid-recording (said "add photos"): that recording ends now.
    const onPause = () => {
      bump();
      const active = recorder.current;
      if (active && active.state !== "inactive") {
        silentOnly.current = true;
        active.stop();
      }
    };
    window.addEventListener(PAUSE_VOICE_EVENT, onPause);
    window.addEventListener(RESUME_VOICE_EVENT, bump);
    return () => {
      window.removeEventListener(PAUSE_VOICE_EVENT, onPause);
      window.removeEventListener(RESUME_VOICE_EVENT, bump);
    };
  }, []);
  useEffect(() => {
    if (!again.current || stage !== "idle" || speaking || working || pickerOpen.current) return;
    const timer = setTimeout(() => {
      if (!again.current || !session.current || pickerOpen.current) return;
      again.current = false;
      void start();
    }, 650);
    return () => clearTimeout(timer);
  }, [stage, speaking, working, start, pickerTick]);

  const tapMic = () => {
    micHint.used();
    stopTalking();
    stopStandby();
    wakeMeter();
    if (stage === "recording") {
      // Your tap ends a hands-free run too.
      session.current = false;
      again.current = false;
      return stop();
    }
    session.current = handsFree;
    noticeForToggle.current = false;
    if (provider === "elevenlabs" && !noticeAccepted()) return setStage("notice");
    setCompanionExpression("curious", 8);
    void start();
  };

  /** The notice was opened by the Always on toggle (not by a tap on your tab). */
  const noticeForToggle = useRef(false);

  const toggleHandsFree = () => {
    if (!handsFree && provider === "elevenlabs" && !noticeAccepted()) {
      noticeForToggle.current = true;
      setStage("notice");
      return;
    }
    const next = !handsFree;
    setHandsFreeEnabled(next);
    if (next) {
      setCompanionExpression("curious", 8);
      companionSay('Hands-free on. Say "Hey Companion" anytime.', 2600);
    }
  };

  const accept = () => {
    wakeMeter();
    session.current = handsFree;
    try {
      window.localStorage.setItem(CONSENT_KEY, "yes");
    } catch {
      // Asked again next time.
    }
    // Only the Always on toggle switches hands-free on; a tap on your tab just listens once.
    if (ALWAYS_ON_ENABLED && noticeForToggle.current) {
      session.current = true;
      setHandsFreeEnabled(true);
    }
    noticeForToggle.current = false;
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
  // On <html> while your tab listens, so Lively can draw the waves on it wherever it is.
  useEffect(() => {
    if (!listening) return;
    document.documentElement.setAttribute("data-cc-listening", "");
    return () => document.documentElement.removeAttribute("data-cc-listening");
  }, [listening]);
  /** Something to read or type in the field: why it didn't work, an undo, or what you're typing. */
  const reading = typing || !!typed.trim() || signal?.tone === "miss" || !!signal?.onUndo;
  /**
   * Open: the field, with your tab at its left (always on computers).
   * On phones, talking alone keeps the bar folded: the tabs make way for
   * "Listening…" and your tab stays in the middle, under your finger.
   */
  const open = wide || reading;
  const talking = !open && (listening || busy);
  // What the folded bar says while you talk. It keeps its last words while
  // it fades back out, so it never goes blank mid-fade.
  const [talkStage, setTalkStage] = useState(stage);
  if (talking && stage !== talkStage) setTalkStage(stage);
  const talkWords =
    talkStage === "recording" ? (
      <>
        Listening… <span className="cc-talk-clock">{clock(seconds)}</span>
      </>
    ) : talkStage === "starting" ? (
      "Waiting for the mic…"
    ) : (
      "Turning it into text…"
    );
  // Your tab's stretch is measured before the glide moves it (see useYouStretch).
  const barForm = useRef<HTMLFormElement>(null);
  const youBox = useRef<HTMLSpanElement>(null);
  useYouStretch(youBox, barForm, mark, !wide && (open || talking), talking ? "talk" : "type");
  useMarkGlide(mark, open);
  // Opening the bar to type: the tabs fade away over the field instead of vanishing.
  const tabsBox = usePresence(!open, 180);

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
        The soft field: frosted glass, your tab on the left (it's the
        microphone), and one plain action on the right when there is one
        (send what was typed, undo). While listening only your tab
        changes: it glows softly and shows sound waves inside.
      */}
      <form
        ref={barForm}
        onSubmit={submit}
        data-open={open ? "" : undefined}
        data-guide="phone-bar"
        className="cc-bar relative flex min-h-14 items-center gap-1.5 px-2 py-1.5"
      >
        {signal && (
          <span key={signal.key} className="cc-signal" data-tone={signal.tone} aria-hidden>
            {signal.tone === "pending" && (
              <span className="cc-signal-line" style={{ ["--signal-ms" as string]: `${signal.pendingMs ?? 4000}ms` }} />
            )}
          </span>
        )}
        {/* Your tab, stretched into the bar while you type or talk (phones). */}
        <span ref={youBox} className="cc-you-box" aria-hidden>
          <i />
        </span>
        <span className="sr-only" role="status" aria-live="polite">
          {signal?.label ?? ""}
        </span>
        {/*
          Phones, folded: each side of your tab holds two tabs, and while
          you talk, the words that replace them ("Listening…" on the left,
          "Tap to stop" on the right). Both sit in the same spot and cross-fade,
          so the bar keeps its height and your tab never moves.
        */}
        {tabsBox.mounted && left && (
          <div className={`cc-bar-half cc-bar-half-l${open ? " cc-bar-half-leaving" : ""}`} data-talking={talking ? "" : undefined} inert={open}>
            <div className="cc-half-tabs" inert={talking}>
              {left}
            </div>
            <p className="cc-talk-side" role="status" aria-hidden={!talking}>
              <span key={talkStage} className="cc-talk-words">
                {talkWords}
              </span>
            </p>
          </div>
        )}
        {/*
          Your tab is the microphone. The companion lives here in Calm and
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
          data-hint={micHint.hint && !listening && !busy ? "" : undefined}
          className="cc-voice-mark"
        >
          {/*
            Your tab glows and shows sound waves while it listens. In Calm
            and Quiet they sit on your tab's free corner of the mark; in
            Lively the companion engine draws them on your tab wherever it is.
          */}
          {listening && shown !== "lively" && (
            <span className="cc-you-listen" aria-hidden>
              <span className="cc-you-listen-glow" />
              <span className="cc-you-waves">
                <i />
                <i />
                <i />
                <i />
              </span>
            </span>
          )}
          <BarCompanion className="cc-voice-mark-size" hold={listening ? "listen" : busy ? "think" : null} talking={speaking} />
          {/* Your tab as a status light: waiting for you, photos coming in, saved, offline. */}
          <YourSquareLight />
        </button>
        <YourSquareWords />
        {tabsBox.mounted && left && (
          <div className={`cc-bar-half cc-bar-half-r${open ? " cc-bar-half-leaving" : ""}`} data-talking={talking ? "" : undefined} inert={open}>
            {/*
              The phone's right side mirrors its left: Type and You, each one
              slot as wide as Home and Shoots, so your tab sits dead center.
              (Always on used to sit here; it's hidden until it's ready.)
            */}
            <div className="cc-half-tabs" inert={talking}>
              <button type="button" onClick={startTyping} aria-label="Type instead" className="cc-tab cc-tab-btn" data-guide="type-tab">
                <KeyboardIcon className="h-[22px] w-[22px]" />
                <span className="cc-tab-name">Type</span>
              </button>
              <YouTab extra={<ConnectionDot className="absolute -right-1 -top-0.5" />} />
            </div>
            <p className="cc-talk-side cc-talk-hint" aria-hidden>
              {listening || !talking ? "Tap to stop" : ""}
            </p>
          </div>
        )}
        {!open ? null : signal?.tone === "miss" ? (
          // Why it didn't work, in the field itself, for a moment; tap to type instead.
          <button
            key={`why-${signal.key}`}
            type="button"
            className="cc-rise min-w-0 flex-1 truncate text-left fs-15 text-[var(--signal-miss)]"
            title={signal.label}
            onClick={() => {
              signal.onDismiss?.();
              startTyping();
            }}
          >
            {signal.label}
          </button>
        ) : listening ? (
          <p key="listening" className="cc-rise flex-1 fs-15 text-stone-900" role="status">
            Listening… <span className="cc-talk-clock">{clock(seconds)}</span>
          </p>
        ) : busy ? (
          <p key={stage} className="cc-rise flex-1 fs-15 text-stone-600" role="status">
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
              className="cc-appear-now min-h-[42px] min-w-0 flex-1 bg-transparent text-base text-stone-900 placeholder:text-stone-500 focus:outline-none sm:fs-15"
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
        {open && !wide && typing && !listening && !busy && (
          <button type="button" onClick={stopTyping} aria-label="Close typing" title="Close" className="cc-bar-btn">
            <CloseIcon className="h-5 w-5" />
          </button>
        )}
        {ALWAYS_ON_ENABLED && open && !listening && !busy && (
          <button
            type="button"
            onClick={toggleHandsFree}
            aria-pressed={handsFree}
            title={handsFree ? 'Hands-free on — say "Hey Companion"' : "Enable always-on Hey Companion voice mode"}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors ${
              handsFree
                ? "border-[var(--comp)] bg-[color-mix(in_srgb,var(--comp)_12%,transparent)] text-[var(--ink)]"
                : "border-stone-200 text-stone-600 hover:bg-stone-100"
            }`}
          >
            <span
              aria-hidden
              className={`h-2 w-2 rounded-full ${handsFree ? (wakeAwake ? "bg-[var(--comp)] animate-pulse" : "bg-emerald-500") : "bg-stone-400"}`}
            />
            <span className="hidden sm:inline">{handsFree ? (wakeAwake ? "Listening…" : "Hey Companion") : "Hands-free"}</span>
          </button>
        )}
      </form>
    </div>
  );
}

/**
 * Your tab as drawn right now: in Lively it's the glass tab inside the nest
 * (smaller than the nest box); otherwise the mark's own box.
 */
function drawnTab(mark: HTMLElement): DOMRect {
  const size = mark.querySelector(".cc-voice-mark-size") ?? mark;
  const shapes = Array.from(size.querySelectorAll(".cc-lively-nest rect"));
  if (!shapes.length) return size.getBoundingClientRect();
  const boxes = shapes.map((s) => s.getBoundingClientRect()).filter((r) => r.width > 0);
  if (!boxes.length) return size.getBoundingClientRect();
  const left = Math.min(...boxes.map((r) => r.left));
  const top = Math.min(...boxes.map((r) => r.top));
  return new DOMRect(left, top, Math.max(...boxes.map((r) => r.right)) - left, Math.max(...boxes.map((r) => r.bottom)) - top);
}

/** Every stretch shares one speed and easing (globals.css --stretch-ms, --stretch-ease). */
const STRETCH_MS = 500;
const STRETCH_EASE = "cubic-bezier(0.3, 1.15, 0.5, 1)";
/** How far the stretch layer reaches above the bar, so it can start on your raised tab. */
const STRETCH_UP = 40;
/** The stretched bar's words fade out this fast before it shrinks. */
const WORDS_OUT_MS = 180;

/**
 * The Tour look on phones: when you tap Type or tap your tab to talk, your
 * tab stretches into the whole bar (orange glass, dark words) and shrinks
 * back into itself when you're done. The layer's clip runs from your tab's
 * spot to the bar's outline and back, at the one shared stretch speed; the
 * words wait until it has settled (globals.css .cc-you-box). With Less
 * motion the bar's color fades instead.
 */
function useYouStretch(
  box: RefObject<HTMLSpanElement | null>,
  form: RefObject<HTMLFormElement | null>,
  mark: RefObject<HTMLButtonElement | null>,
  on: boolean,
  part: "type" | "talk",
) {
  const home = useRef<string | null>(null);
  const was = useRef(false);
  // What the stretched bar showed last, kept so its words can fade out in place when it closes.
  const shown = useRef<{ node: HTMLElement; box: DOMRect }[]>([]);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  useLayoutEffect(() => {
    const el = box.current;
    const bar = form.current;
    const you = mark.current;
    const inner = el?.firstElementChild as HTMLElement | null;
    if (!el || !bar || !you || !inner) return;
    // Your tab's outline, in the layer's own coordinates.
    const tab = () => {
      const t = drawnTab(you);
      const b = el.getBoundingClientRect();
      const r = Math.round(t.width * 0.3);
      return `inset(${t.top - b.top}px ${b.right - t.right}px ${b.bottom - t.bottom}px ${t.left - b.left}px round ${r}px)`;
    };
    const whole = () => `inset(${STRETCH_UP}px 0px 0px 0px round ${getComputedStyle(bar).borderTopLeftRadius || "18px"})`;
    if (on === was.current) {
      if (on) {
        // Stretched: remember the field's words (not the tabs or your tab) for the fade out.
        shown.current = Array.from(bar.children)
          .filter((c): c is HTMLElement => c instanceof HTMLElement && !c.matches(".cc-you-box, .cc-bar-half, .cc-voice-mark, .sr-only, .cc-signal"))
          .map((c) => ({ node: c, box: c.getBoundingClientRect() }));
      } else if (!el.hasAttribute("data-show")) {
        // Resting: keep your tab's spot fresh for the next stretch.
        home.current = tab();
      }
      return;
    }
    was.current = on;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    el.querySelectorAll(".cc-you-ghost").forEach((g) => g.remove());
    // Less motion, or "How much they stretch" below Full for this part: the orange fades instead.
    const still = !stretchesFor(part);
    if (still) bar.toggleAttribute("data-you-still", true);
    else bar.toggleAttribute("data-you-still", false);
    if (on) {
      // A stretch caught mid-shrink grows again from where it is.
      const from = el.hasAttribute("data-show") ? getComputedStyle(inner).clipPath : (home.current ?? tab());
      el.toggleAttribute("data-show", true);
      bar.toggleAttribute("data-you-box", true);
      bar.toggleAttribute("data-you-shrink", false);
      if (!still) {
        inner.style.setProperty("transition", "none");
        inner.style.setProperty("clip-path", from);
        void inner.getBoundingClientRect();
        inner.style.setProperty("transition", "");
      }
      inner.style.setProperty("clip-path", whole());
      return;
    }
    // Done: the words fade out where they were, then the bar shrinks back into your tab.
    bar.toggleAttribute("data-you-shrink", true);
    const to = tab();
    const b = el.getBoundingClientRect();
    const ghosts = still
      ? []
      : shown.current.map(({ node, box: r }) => {
          const ghost = node.cloneNode(true) as HTMLElement;
          if (node instanceof HTMLInputElement) ghost.setAttribute("value", node.value);
          ghost.removeAttribute("id");
          ghost.classList.add("cc-you-ghost");
          Object.assign(ghost.style, { left: `${r.left - b.left}px`, top: `${r.top - b.top}px`, width: `${r.width}px`, height: `${r.height}px` });
          el.appendChild(ghost);
          ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: WORDS_OUT_MS, easing: "ease", fill: "forwards" });
          return ghost;
        });
    shown.current = [];
    const shrink = () => {
      ghosts.forEach((g) => g.remove());
      bar.toggleAttribute("data-you-box", false);
      if (still) el.toggleAttribute("data-show", false);
      else inner.style.setProperty("clip-path", to);
      // Home: the layer fades off your tab (it matches it by now) as the tabs fade back in.
      timers.current.push(
        window.setTimeout(
          () => {
            el.toggleAttribute("data-show", false);
            bar.toggleAttribute("data-you-shrink", false);
            timers.current.push(window.setTimeout(() => (home.current = tab()), LESS_FADE_MS));
          },
          still ? 0 : STRETCH_MS,
        ),
      );
    };
    if (still) shrink();
    else timers.current.push(window.setTimeout(shrink, WORDS_OUT_MS));
  });
}

/**
 * Your tab glides between its two spots in the phone bar (raised in the
 * middle of the tabs, and at the left of the open field) instead of jumping:
 * it's measured before and after the change and slides from the old spot
 * and size to the new one. With Less motion it fades in at the new spot.
 */
function useMarkGlide(mark: RefObject<HTMLButtonElement | null>, open: boolean) {
  const last = useRef<{ open: boolean; box: DOMRect; size: number } | null>(null);
  // The mark inside, not the button: the button's padding changes with the spot.
  const sizeOf = (el: HTMLElement) => el.querySelector(".cc-voice-mark-size")?.getBoundingClientRect().width || el.getBoundingClientRect().width;
  useLayoutEffect(() => {
    const el = mark.current;
    if (!el) return;
    const before = last.current;
    const gliding = el.getAnimations().filter((a) => a.id === "cc-mark-glide");
    if (before && before.open === open) {
      // Nothing changed: keep its spot up to date (not mid-glide, where it's still on its way).
      if (!gliding.length) last.current = { open, box: el.getBoundingClientRect(), size: sizeOf(el) };
      return;
    }
    gliding.forEach((a) => a.cancel());
    const box = el.getBoundingClientRect();
    const size = sizeOf(el);
    last.current = { open, box, size };
    if (!before || !box.width) return;
    if (reduceMotion()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LESS_FADE_MS, easing: "ease", id: "cc-mark-glide" });
      return;
    }
    const dx = before.box.left + before.box.width / 2 - (box.left + box.width / 2);
    const dy = before.box.top + before.box.height / 2 - (box.top + box.height / 2);
    const k = size ? before.size / size : 1;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(k - 1) < 0.01) return;
    el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: "none" }], {
      // The same speed and easing as your tab's stretch (--stretch-ms, --stretch-ease).
      duration: STRETCH_MS,
      easing: STRETCH_EASE,
      id: "cc-mark-glide",
    });
  });
}
