import { readAccess } from "./access";
import { browserPitch, browserRate, pickBrowserVoice, VOICES, type CompanionVoice } from "./voices";

/**
 * The companion's voice, in the browser. Asks the server for a natural
 * ElevenLabs voice; where that isn't set up or fails, uses the browser's own
 * built-in voice instead (nothing leaves the computer then). Resolves when
 * it has finished speaking. He speaks in the voice picked in Settings >
 * Accessibility (lib/voices.ts has the list).
 */

let serverVoice: "unknown" | "yes" | "no" = "unknown";
let current: HTMLAudioElement | null = null;
/** Ends the wait for the line now playing, when it's stopped part way. */
let finishCurrent: (() => void) | null = null;
/** Goes up each time he stops, so a line still loading when he was stopped (or a newer line began) stays quiet. */
let turn = 0;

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
    // No voice of the kind picked on this device (some phones have one only): shift the pitch instead.
    // Playful voices are pitched up or down further still.
    line.pitch = browserPitch(choice, matched);
    line.rate = browserRate(choice);
    line.onend = () => resolve();
    line.onerror = () => resolve();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(line);
  });
}

export function stopTalking(): void {
  turn += 1;
  current?.pause();
  current = null;
  finishCurrent?.();
  finishCurrent = null;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

/** Says a line out loud. `voice` is for trying one out; otherwise he uses the one picked in Settings. */
export async function talk(text: string, voice: CompanionVoice = readAccess().voice): Promise<void> {
  stopTalking();
  const mine = turn;
  if (serverVoice !== "no") {
    try {
      const response = await fetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice }),
      });
      if (!response.ok) {
        // Not set up here (or refused): the browser's voice from now on this visit.
        serverVoice = "no";
        return speakInBrowser(text, voice, mine);
      }
      serverVoice = "yes";
      const blob = await response.blob();
      if (mine !== turn) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      // Playful voices play faster and higher (a tiny sprite) or slower and lower (a gentle giant).
      const tone = VOICES[voice].tone;
      if (tone !== 1) {
        audio.preservesPitch = false;
        // Older Safari only knows the prefixed name.
        Object.assign(audio, { webkitPreservesPitch: false });
        // Loading resets playbackRate to the default rate, so set both.
        audio.defaultPlaybackRate = tone;
        audio.playbackRate = tone;
      }
      current = audio;
      await new Promise<void>((resolve) => {
        const done = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        finishCurrent = done;
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      });
      return;
    } catch {
      serverVoice = "no";
    }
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
