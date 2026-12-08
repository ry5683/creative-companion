"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api } from "@/lib/client";
import { MAX_RECORDING_SECONDS, describeMicrophoneError, pickRecordingType } from "@/lib/recording";
import { PauseDetector } from "@/lib/voiceActivity";
import { visitSpot, type Visit } from "@/lib/companion/visit";
import type { NoteTranscription } from "@/lib/types";

/**
 * Speaking instead of typing, anywhere: the recorder behind every "Say it"
 * button (VoiceNote uses it; so can any field).
 *
 * One tap and it listens: your square jumps up out of the voice bar onto
 * `spot` (see lib/companion/visit.ts) and listens there, stops by itself
 * once you've finished talking (lib/voiceActivity), sends the audio to be
 * written down, hands the words to `onWords`, and flies home. There is no
 * second tap and no "Transcribe" button, though Stop and Cancel are always
 * there.
 *
 * Recording only ever starts from a tap and always shows. The audio stays in
 * this page's memory until it is sent, and is dropped if you cancel, leave
 * the tab or leave the page.
 */

/** Where audio is sent: the ElevenLabs notice must be accepted once, first. */
export const CONSENT_KEY = "cc-voice-notice-accepted";

/** A pause this long after speaking ends it (a note gets more thinking room than a command). */
const PAUSE_MS = 1800;
/** With nothing said for this long, it gives up quietly. */
const WAIT_MS = 9000;

export interface Transcript {
  text: string;
  transcription: NoteTranscription;
  remoteTranscriptDeleted: boolean | null;
  /** This project's names, used to point out possible mishearings. */
  names?: string[];
}

export type SpeakStage =
  /** Ready: the "Say it" button. */
  | "idle"
  /** The one-time notice on where audio goes (ElevenLabs only). */
  | "notice"
  /** Asking for the microphone. */
  | "starting"
  /** Recording; it stops by itself after a pause. */
  | "listening"
  /** Being written down. */
  | "writing";

export function noticeAccepted(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === "yes";
  } catch {
    return false;
  }
}

export function useSpeakInto({
  spot,
  projectId,
  provider,
  onWords,
  perch,
}: {
  /** Where your square lands to listen: the button's pad. */
  spot: RefObject<HTMLElement | null>;
  /** The shoot (its names help transcription). Left out elsewhere. */
  projectId?: string;
  /** "whisper", "elevenlabs", "mock", or null while unknown. */
  provider: string | null;
  /** The words, as soon as they're written down. */
  onWords: (transcript: Transcript) => void | Promise<void>;
  /**
   * Your square already sitting on this spot (a text box's perch, see
   * FieldMic): it listens there instead of flying up from the bar, and goes
   * back to sitting when done instead of flying home.
   */
  perch?: RefObject<Visit | null>;
}) {
  const [stage, setStage] = useState<SpeakStage>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** A short line after it stops on its own (heard nothing, hit the limit). */
  const [note, setNote] = useState<string | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  /** Send what was recorded when it stops (false: Cancel, leaving). */
  const keep = useRef(true);
  /** Speech was heard: a recording of only silence is dropped, not sent. */
  const spoke = useRef(false);
  const request = useRef<AbortController | null>(null);
  const visit = useRef<Visit | null>(null);
  const words = useRef(onWords);
  useEffect(() => {
    words.current = onWords;
  }, [onWords]);
  const perchAt = useRef(perch);
  useEffect(() => {
    perchAt.current = perch;
  }, [perch]);

  const flyHome = useCallback(() => {
    visit.current?.home();
    visit.current = null;
  }, []);

  const release = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  /** Stops recording: `send` keeps and sends it, otherwise it's dropped. */
  const stop = useCallback(
    (send = true) => {
      keep.current = send;
      const active = recorder.current;
      if (active && active.state !== "inactive") active.stop();
      else {
        release();
        flyHome();
        setStage("idle");
      }
    },
    [release, flyHome],
  );

  const write = useCallback(
    async (recording: Blob) => {
      setStage("writing");
      visit.current?.think(true);
      const controller = new AbortController();
      request.current = controller;
      try {
        const form = new FormData();
        form.append("audio", recording, "voice-note");
        const result = await api<{ transcript: Transcript }>(projectId ? `/api/projects/${projectId}/transcribe` : "/api/transcribe", {
          method: "POST",
          body: form,
          signal: controller.signal,
        });
        if (!result.transcript.text.trim()) setNote("I couldn't make out any words. Try again, a little closer.");
        else await words.current(result.transcript);
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      } finally {
        request.current = null;
        flyHome();
        setStage("idle");
      }
    },
    [projectId, flyHome],
  );

  /** Watches the level: moves your square's edge and ends the recording at a pause. */
  const watch = useCallback((media: MediaStream, active: MediaRecorder) => {
    const context = audio.current;
    if (!context) return; // No level meter here: tap Stop, as before.
    if (context.state === "suspended") void context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    const source = context.createMediaStreamSource(media);
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const pause = new PauseDetector({ pauseMs: PAUSE_MS, waitMs: WAIT_MS });
    const timer = setInterval(() => {
      if (active.state === "inactive") {
        clearInterval(timer);
        source.disconnect();
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      const level = Math.sqrt(sum / samples.length);
      visit.current?.setLevel(Math.min(1, level * 9));
      const heard = pause.feed(level, performance.now());
      if (heard === "speaking") spoke.current = true;
      else if (heard === "stop") active.stop();
      else if (heard === "nothing") {
        setNote("I didn't hear anything, so I stopped. Tap Say it to try again.");
        active.stop();
      }
    }, 50);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setNote(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio. You can type instead.");
      return;
    }
    setStage("starting");
    // Up it jumps straight away, so the tap feels answered while the browser asks for the mic.
    const sitting = perchAt.current?.current;
    if (sitting) {
      sitting.listen(true);
      visit.current = {
        setLevel: (level) => sitting.setLevel(level),
        think: (on) => sitting.think(on),
        listen: () => undefined,
        hop: () => undefined,
        home: () => sitting.listen(false),
      };
    } else if (spot.current) visit.current = visitSpot(spot.current);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
      const active = new MediaRecorder(media, type ? { mimeType: type } : undefined);
      recorder.current = active;
      chunks.current = [];
      keep.current = true;
      spoke.current = !audio.current; // With no level meter, trust the recording.
      active.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      active.onerror = () => {
        setError("Recording stopped unexpectedly. Try again, or type instead.");
        stop(false);
      };
      active.onstop = () => {
        const recording = new Blob(chunks.current, { type: active.mimeType || type || "audio/webm" });
        chunks.current = [];
        release();
        if (keep.current && spoke.current && recording.size > 0) void write(recording);
        else {
          flyHome();
          setStage("idle");
        }
      };
      watch(media, active);
      startedAt.current = Date.now();
      setSeconds(0);
      active.start(1000);
      setStage("listening");
    } catch (cause) {
      release();
      flyHome();
      setError(describeMicrophoneError(cause));
      setStage("idle");
    }
  }, [spot, release, flyHome, stop, watch, write]);

  /**
   * The level meter's sound context, made during the tap itself: one made
   * later (after the permission prompt) can start paused and hear nothing,
   * so it would never know you'd stopped talking.
   */
  const wakeMeter = () => {
    try {
      audio.current ??= new AudioContext();
      if (audio.current.state === "suspended") void audio.current.resume();
    } catch {
      audio.current = null;
    }
  };

  /** The "Say it" tap. */
  const begin = () => {
    wakeMeter();
    if (provider === "elevenlabs" && !noticeAccepted()) setStage("notice");
    else void start();
  };

  const acceptNotice = () => {
    wakeMeter();
    try {
      window.localStorage.setItem(CONSENT_KEY, "yes");
    } catch {
      // Without storage the notice simply shows again next time.
    }
    void start();
  };

  const dismissNotice = () => setStage("idle");

  /** The Stop button: you said you're done, so it's sent even if the meter heard nothing. */
  const finish = () => {
    spoke.current = true;
    stop(true);
  };

  /** Cancel at any point: drops the recording, or stops waiting for the words. */
  const cancel = () => {
    if (request.current) request.current.abort();
    else stop(false);
  };

  // The clock, and the five-minute limit.
  useEffect(() => {
    if (stage !== "listening") return;
    const tick = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_RECORDING_SECONDS) {
        setNote("I stopped at the five-minute limit.");
        stop(true);
      }
    }, 250);
    return () => clearInterval(tick);
  }, [stage, stop]);

  // Never keep recording in a tab nobody is looking at.
  useEffect(() => {
    if (stage !== "listening") return;
    const onHidden = () => {
      if (document.hidden) {
        setNote("I stopped because you left this tab.");
        stop(true);
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [stage, stop]);

  // Leaving the page releases the microphone, drops unsent audio and sends your square home.
  useEffect(
    () => () => {
      keep.current = false;
      request.current?.abort();
      const active = recorder.current;
      if (active && active.state !== "inactive") active.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
      visit.current?.home();
      void audio.current?.close().catch(() => undefined);
    },
    [],
  );

  return { stage, seconds, error, note, setError, begin, acceptNotice, dismissNotice, finish, cancel };
}
