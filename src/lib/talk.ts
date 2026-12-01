/**
 * The companion's voice, in the browser. Asks the server for a natural
 * ElevenLabs voice; where that isn't set up or fails, uses the browser's own
 * built-in voice instead (nothing leaves the computer then). Resolves when
 * it has finished speaking.
 */

let serverVoice: "unknown" | "yes" | "no" = "unknown";
let current: HTMLAudioElement | null = null;

/** A natural-sounding English voice the browser has, if any. */
function browserVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const preferred = ["Samantha", "Google US English", "Ava", "Allison", "Serena", "Karen", "Moira"];
  return english.find((v) => preferred.some((name) => v.name.includes(name))) ?? english[0] ?? null;
}

function speakInBrowser(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const line = new SpeechSynthesisUtterance(text);
    const voice = browserVoice();
    if (voice) line.voice = voice;
    line.rate = 1.04;
    line.onend = () => resolve();
    line.onerror = () => resolve();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(line);
  });
}

export function stopTalking(): void {
  current?.pause();
  current = null;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

export async function talk(text: string): Promise<void> {
  stopTalking();
  if (serverVoice !== "no") {
    try {
      const response = await fetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!response.ok) {
        // Not set up here (or refused): the browser's voice from now on this visit.
        serverVoice = "no";
        return speakInBrowser(text);
      }
      serverVoice = "yes";
      const url = URL.createObjectURL(await response.blob());
      const audio = new Audio(url);
      current = audio;
      await new Promise<void>((resolve) => {
        const done = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      });
      return;
    } catch {
      serverVoice = "no";
    }
  }
  return speakInBrowser(text);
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
