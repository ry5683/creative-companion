import { readAccess } from "./access";
import { browserPitch, browserRate, pickBrowserVoice, VOICES, type CompanionVoice } from "./voices";

/**
 * The companion's voice, in the browser. Asks the server for a natural
 * ElevenLabs voice; where that isn't set up or fails, uses the browser's own
 * built-in voice instead (nothing leaves the computer then). Resolves when
 * it has finished speaking. He speaks in the voice picked in Settings >
 * Companion (lib/voices.ts has the list).
 *
 * Two things make every line play, however fast you tap:
 * - One audio player for everything, woken up the first time you tap
 *   (phones, iPhones above all, only let sound start inside a tap, and the
 *   ElevenLabs audio arrives a moment after it). Once woken, the same
 *   player may play again at any time. The browser's speech is woken the
 *   same way.
 * - A voice ElevenLabs refuses (one the plan doesn't include, say) falls
 *   back to the browser for that voice only; the others keep their
 *   ElevenLabs voice. Only "not set up here" turns ElevenLabs off for the
 *   whole visit.
 */

let server: "unknown" | "yes" | "no" = "unknown";
/** Voices ElevenLabs refused this visit: they use the browser's voice. */
const refused = new Set<CompanionVoice>();
let player: HTMLAudioElement | null = null;
let woken = false;
/** Ends the wait for the line now playing, when it's stopped part way. */
let finishCurrent: (() => void) | null = null;
/** Goes up each time he stops, so a line still loading when he was stopped (or a newer line began) stays quiet. */
let turn = 0;

/** A twentieth of a second of silence (a tiny WAV), played inside the first tap to wake the player. */
const SILENCE = "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";

/**
 * Runs inside the tap that asked for a line, before anything is awaited:
 * wakes the one audio player and the browser's speech so they may play
 * later, once the audio has arrived. Does something only the first time.
 */
function wake(): void {
  if (woken || typeof window === "undefined") return;
  // Outside a tap (Read aloud speaking by itself) it can't wake anything: try again next time.
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  const audio = player ?? (player = new Audio());
  audio.src = SILENCE;
  audio
    .play()
    .then(() => {
      woken = true;
    })
    .catch(() => undefined);
  if ("speechSynthesis" in window) {
    const hush = new SpeechSynthesisUtterance(" ");
    hush.volume = 0;
    window.speechSynthesis.speak(hush);
  }
}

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
      resolve();
    };
    finishCurrent = done;
    line.onend = done;
    line.onerror = done;
    const speech = window.speechSynthesis;
    speech.cancel();
    // Chrome can be left paused after a cancel, and then says nothing at all.
    speech.resume();
    speech.speak(line);
  });
}

/** Plays ElevenLabs audio on the one player. Resolves when it ends, is stopped, or can't play. */
function playAudio(blob: Blob, choice: CompanionVoice): Promise<void> {
  const audio = player ?? (player = new Audio());
  const url = URL.createObjectURL(blob);
  // Playful voices play faster and higher (a tiny sprite) or slower and lower (a gentle giant).
  const tone = VOICES[choice].tone;
  audio.preservesPitch = tone === 1;
  // Older Safari only knows the prefixed name.
  Object.assign(audio, { webkitPreservesPitch: tone === 1 });
  // Loading resets playbackRate to the default rate, so set both.
  audio.defaultPlaybackRate = tone;
  audio.playbackRate = tone;
  audio.src = url;
  return new Promise<void>((resolve) => {
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      audio.onended = null;
      audio.onerror = null;
      if (finishCurrent === done) finishCurrent = null;
      URL.revokeObjectURL(url);
      resolve();
    };
    finishCurrent = done;
    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(done);
  });
}

export function stopTalking(): void {
  turn += 1;
  player?.pause();
  finishCurrent?.();
  finishCurrent = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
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
      const blob = await response.blob();
      if (mine !== turn) return;
      return playAudio(blob, voice);
    }
    // 503: ElevenLabs refused this voice; the others may still work.
    // 429: talked a lot this hour; try again next time.
    // Anything else (not set up here, signed out): the browser's voice from now on this visit.
    if (response.status === 503) refused.add(voice);
    else if (response.status !== 429) server = "no";
  } catch {
    // Offline or the request failed: just this line in the browser's voice.
    if (mine !== turn) return;
  }
  return speakInBrowser(text, voice, mine);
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
