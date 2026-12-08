import { readAccess } from "./access";
import { browserPitch, browserRate, pickBrowserVoice, sampleLine, VOICES, type CompanionVoice } from "./voices";

/**
 * The companion's voice, in the browser. Asks the server for a natural
 * ElevenLabs voice; where that isn't set up or fails, uses the browser's own
 * built-in voice instead (nothing leaves the computer then). Resolves when
 * it has finished speaking. He speaks in the voice picked in Settings >
 * Companion (lib/voices.ts has the list).
 *
 * How it plays, so that every line plays however fast you tap:
 * - Through Web Audio: the audio is decoded and played on one audio
 *   context, which is woken inside the first tap (phones, iPhones above
 *   all, only let sound start in a tap, and the voice arrives a moment
 *   after it). Web Audio also lets the playful voices play smaller and
 *   quicker with a robot shimmer, and gives the picker a live wave to draw
 *   (`speaking`, below). Browsers without it use a plain audio player.
 * - A voice ElevenLabs refuses (one the plan doesn't include, say) falls
 *   back to the browser for that voice only; the others keep their
 *   ElevenLabs voice. Only "not set up here" turns ElevenLabs off for the
 *   whole visit.
 * - Try-outs (`preview`) are the same fixed line for everyone, fetched once
 *   from /api/speak/sample and kept here, so a tap plays at once.
 *   `prefetchSamples` loads a group's ahead of the tap.
 */

let server: "unknown" | "yes" | "no" = "unknown";
/** Voices ElevenLabs refused this visit: they use the browser's voice. */
const refused = new Set<CompanionVoice>();
/** Ends the wait for the line now playing, when it's stopped part way. */
let finishCurrent: (() => void) | null = null;
/** Stops whatever is making sound right now. */
let stopCurrent: (() => void) | null = null;
/** Goes up each time he stops, so a line still loading when he was stopped (or a newer line began) stays quiet. */
let turn = 0;

/* ---------- who is speaking, for the picker's wave ---------- */

export interface Speaking {
  voice: CompanionVoice;
  /** The live sound, when it plays through Web Audio; null for the browser's own voice. */
  analyser: AnalyserNode | null;
}
let speakingNow: Speaking | null = null;
const listeners = new Set<() => void>();
function setSpeaking(next: Speaking | null): void {
  speakingNow = next;
  for (const l of listeners) l();
}
/** What's speaking now (for useSyncExternalStore). */
export function speaking(): Speaking | null {
  return speakingNow;
}
export function onSpeaking(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* ---------- waking sound inside a tap ---------- */

let context: AudioContext | null = null;
let woken = false;

function audioContext(): AudioContext | null {
  if (context) return context;
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  context = new Ctx();
  return context;
}

/**
 * Runs inside the tap that asked for a line, before anything is awaited:
 * wakes the audio context (and the browser's speech) so they may play once
 * the audio has arrived. Keeps trying on each tap until it has worked.
 */
function wake(): void {
  if (typeof window === "undefined") return;
  const ctx = audioContext();
  if (ctx && ctx.state !== "running") void ctx.resume().catch(() => undefined);
  if (woken) return;
  // Outside a tap (Read aloud speaking by itself) it can't wake anything: try again next time.
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  woken = true;
  if (ctx) {
    // A moment of silence started inside the tap unlocks the context on iPhones.
    const quiet = ctx.createBuffer(1, 1, 22050);
    const node = ctx.createBufferSource();
    node.buffer = quiet;
    node.connect(ctx.destination);
    node.start(0);
  }
  if ("speechSynthesis" in window) {
    const hush = new SpeechSynthesisUtterance(" ");
    hush.volume = 0;
    window.speechSynthesis.speak(hush);
  }
}

/* ---------- the browser's own voice ---------- */

/**
 * The browser's built-in voices. Chrome loads them a moment after the page,
 * so the very first time this waits briefly (up to a second) for them.
 */
function browserVoices(): Promise<SpeechSynthesisVoice[]> {
  const now = window.speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      window.speechSynthesis.removeEventListener("voiceschanged", done);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", done);
    setTimeout(done, 1000);
  });
}

async function speakInBrowser(text: string, choice: CompanionVoice, mine: number): Promise<void> {
  if (!("speechSynthesis" in window) || mine !== turn) return;
  const { voice, matched } = pickBrowserVoice(await browserVoices(), choice);
  if (mine !== turn) return;
  return new Promise((resolve) => {
    const line = new SpeechSynthesisUtterance(text);
    if (voice) line.voice = voice;
    // No voice of the kind picked on this device (some phones have one only), or a playful voice: shift the pitch.
    line.pitch = browserPitch(choice, matched);
    line.rate = browserRate(choice);
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      if (finishCurrent === done) finishCurrent = null;
      if (speakingNow?.voice === choice && mine === turn) setSpeaking(null);
      resolve();
    };
    finishCurrent = done;
    line.onstart = () => {
      if (mine === turn) setSpeaking({ voice: choice, analyser: null });
    };
    line.onend = done;
    line.onerror = done;
    const speech = window.speechSynthesis;
    speech.cancel();
    // Chrome can be left paused after a cancel, and then says nothing at all.
    speech.resume();
    speech.speak(line);
  });
}

/* ---------- ElevenLabs audio ---------- */

/**
 * The little robot shimmer for the playful voices: a share of the sound is
 * ring-modulated (multiplied by a fast hum) and a very short echo adds a
 * tin-can ring. `amount` 0 leaves the voice as it is.
 */
function robotize(ctx: AudioContext, input: AudioNode, amount: number): { out: GainNode; stop: () => void } {
  const out = ctx.createGain();
  const dry = ctx.createGain();
  dry.gain.value = 1 - amount * 0.55;
  input.connect(dry).connect(out);
  if (amount <= 0) return { out, stop: () => undefined };
  // Ring modulation: the voice's loudness follows a 55 Hz hum.
  const ring = ctx.createGain();
  ring.gain.value = 0;
  const hum = ctx.createOscillator();
  hum.frequency.value = 55;
  const depth = ctx.createGain();
  depth.gain.value = amount * 0.9;
  hum.connect(depth).connect(ring.gain);
  input.connect(ring).connect(out);
  hum.start();
  // A 7 ms echo fed back a little: the metal ring.
  const echo = ctx.createDelay(0.05);
  echo.delayTime.value = 0.007;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.35 * amount;
  const wet = ctx.createGain();
  wet.gain.value = 0.4 * amount;
  input.connect(echo);
  echo.connect(feedback).connect(echo);
  echo.connect(wet).connect(out);
  return { out, stop: () => hum.stop() };
}

/** Plays decoded audio on the context. Resolves when it ends, is stopped, or can't play. */
function playDecoded(ctx: AudioContext, buffer: AudioBuffer, choice: CompanionVoice, mine: number): Promise<void> {
  const info = VOICES[choice];
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  // Playful voices play quicker and higher, like a tiny robot.
  source.playbackRate.value = info.tone;
  const shaped = robotize(ctx, source, info.robot);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  shaped.out.connect(analyser).connect(ctx.destination);
  return new Promise<void>((resolve) => {
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      shaped.stop();
      shaped.out.disconnect();
      if (finishCurrent === done) finishCurrent = null;
      if (stopCurrent === done) stopCurrent = null;
      if (speakingNow?.analyser === analyser) setSpeaking(null);
      resolve();
    };
    finishCurrent = done;
    stopCurrent = done;
    source.onended = done;
    if (mine !== turn) return done();
    setSpeaking({ voice: choice, analyser });
    source.start();
  });
}

/** Where there's no Web Audio: a plain audio element. */
function playElement(data: ArrayBuffer, choice: CompanionVoice, mine: number): Promise<void> {
  const url = URL.createObjectURL(new Blob([data], { type: "audio/mpeg" }));
  const audio = new Audio(url);
  const tone = VOICES[choice].tone;
  audio.preservesPitch = tone === 1;
  // Older Safari only knows the prefixed name.
  Object.assign(audio, { webkitPreservesPitch: tone === 1 });
  // Loading resets playbackRate to the default rate, so set both.
  audio.defaultPlaybackRate = tone;
  audio.playbackRate = tone;
  return new Promise<void>((resolve) => {
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      audio.pause();
      URL.revokeObjectURL(url);
      if (finishCurrent === done) finishCurrent = null;
      if (stopCurrent === done) stopCurrent = null;
      if (speakingNow?.voice === choice && !speakingNow.analyser) setSpeaking(null);
      resolve();
    };
    finishCurrent = done;
    stopCurrent = done;
    audio.onended = done;
    audio.onerror = done;
    if (mine !== turn) return done();
    setSpeaking({ voice: choice, analyser: null });
    audio.play().catch(done);
  });
}

/** Decoded try-outs, by voice, so a second tap plays at once. */
const decoded = new Map<CompanionVoice, AudioBuffer>();
/** Try-outs being fetched (or fetched), by voice: the MP3, or null when the server can't say it. */
const samples = new Map<CompanionVoice, Promise<ArrayBuffer | null>>();

async function play(data: ArrayBuffer, choice: CompanionVoice, mine: number, keep: boolean): Promise<void> {
  const ctx = audioContext();
  if (!ctx) return playElement(data, choice, mine);
  let buffer = keep ? decoded.get(choice) : undefined;
  if (!buffer) {
    try {
      // decodeAudioData takes the bytes over, so it gets a copy (the sample stays kept for next time).
      buffer = await ctx.decodeAudioData(data.slice(0));
    } catch {
      return playElement(data, choice, mine);
    }
    if (keep) decoded.set(choice, buffer);
  }
  if (mine !== turn) return;
  return playDecoded(ctx, buffer, choice, mine);
}

/** What a refused request means for the voices after it. */
function noteRefusal(status: number, voice: CompanionVoice): void {
  // 503: ElevenLabs refused this voice; the others may still work.
  // 429: talked a lot this hour; try again next time.
  // Anything else (not set up here, signed out): the browser's voice from now on this visit.
  if (status === 503) refused.add(voice);
  else if (status !== 429) server = "no";
}

function fetchSample(voice: CompanionVoice): Promise<ArrayBuffer | null> {
  const known = samples.get(voice);
  if (known) return known;
  const loading = fetch(`/api/speak/sample?voice=${encodeURIComponent(voice)}`)
    .then(async (response) => {
      if (response.ok) {
        server = "yes";
        return response.arrayBuffer();
      }
      noteRefusal(response.status, voice);
      // A 429 may pass: let a later tap try again.
      if (response.status === 429) samples.delete(voice);
      return null;
    })
    .catch(() => {
      samples.delete(voice);
      return null;
    });
  samples.set(voice, loading);
  return loading;
}

/**
 * Loads these voices' try-outs ahead of a tap, a few at a time, so they
 * play the moment they're tapped. Does nothing where ElevenLabs isn't set
 * up (the browser's voice needs no loading).
 */
export async function prefetchSamples(voices: CompanionVoice[]): Promise<void> {
  const queue = voices.filter((v) => !samples.has(v) && !refused.has(v));
  const worker = async () => {
    while (queue.length && server !== "no") await fetchSample(queue.shift()!);
  };
  // One first, to learn whether the server can speak at all, then three at a time.
  if (server === "unknown" && queue.length) await worker().catch(() => undefined);
  await Promise.all([worker(), worker(), worker()]).catch(() => undefined);
}

/* ---------- speaking ---------- */

export function stopTalking(): void {
  turn += 1;
  stopCurrent?.();
  stopCurrent = null;
  finishCurrent?.();
  finishCurrent = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  if (speakingNow) setSpeaking(null);
}

/** Says a line out loud. `voice` is for trying one out; otherwise he uses the one picked in Settings. */
export async function talk(text: string, voice: CompanionVoice = readAccess().voice): Promise<void> {
  // Before anything is awaited, while this may still be inside a tap.
  wake();
  stopTalking();
  const mine = turn;
  if (server === "no" || refused.has(voice)) return speakInBrowser(text, voice, mine);
  try {
    const response = await fetch("/api/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice }),
    });
    if (mine !== turn) return;
    if (response.ok) {
      server = "yes";
      const data = await response.arrayBuffer();
      if (mine !== turn) return;
      return play(data, voice, mine, false);
    }
    noteRefusal(response.status, voice);
  } catch {
    // Offline or the request failed: just this line in the browser's voice.
    if (mine !== turn) return;
  }
  return speakInBrowser(text, voice, mine);
}

/** Plays a voice's try-out line (the voice picker). Tapping another one, or the same again, starts over at once. */
export async function preview(voice: CompanionVoice): Promise<void> {
  wake();
  stopTalking();
  const mine = turn;
  if (server !== "no" && !refused.has(voice)) {
    const data = await fetchSample(voice);
    if (mine !== turn) return;
    if (data) return play(data, voice, mine, true);
  }
  return speakInBrowser(sampleLine(voice), voice, mine);
}

/**
 * What the companion says for a reply, kept short and human. Scrolling,
 * closing and moving between pages are silent: you can see those happen.
 */
export function spokenLine(label: string, tone: "ok" | "miss" | "working" | "pending"): string {
  const line = label.trim();
  if (tone === "pending") return "Got it.";
  if (tone === "working") return /^going there|^opening/i.test(line) ? "" : "On it.";
  if (tone === "miss") return line.replace(/“|”/g, "");
  if (/^(scrolled|closed|back)\.?$/i.test(line)) return "";
  if (/^pressed /i.test(line) || /^typed\.?$/i.test(line)) return "Done.";
  return line.replace(/“|”/g, "");
}
