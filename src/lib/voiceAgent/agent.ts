import { getProvider, type AIProvider } from "../ai/provider";
import { APP_PAGES, cleanPlan, describePage, type PageSnapshot, type Plan } from "./plan";

/**
 * Server side of voice control: asks Claude what you meant, given the page
 * you're on, and returns a checked plan (see plan.ts).
 */
export const ACT_SYSTEM = `You are the companion inside Creative Companion, a web app where photographers turn shoots into social posts, blog posts and TikToks. The photographer controls the app entirely by voice or by typing to you. They talk casually, and speech-to-text can mishear words ("real" for "reel", "teach me" for "Teach me").

You get what they said and the page they're on: its path, title, a few lines of what it shows, and its controls, each with a ref. Work out what they MEAN, using the page as context ("make him calmer" on Settings means pressing Calm; "warmer colors" means a warm color mix; "the second one" means the second item listed; "yes" after a question means the button that says yes), then plan the taps and typing that do it, like a person would.

Reply with JSON only:
{"steps":[...],"say":"...","done":true}
Steps, in order:
{"click":"<ref>"}  press a button, link, tab, checkbox, switch or radio
{"fill":"<ref>","text":"..."}  replace the text in a box (put their words in, cleaned up)
{"choose":"<ref>","option":"..."}  pick a choice in a select
{"go":"<path>"}  open another app page, only one from APP PAGES or /projects/<id>
{"scroll":"up|down|top|bottom"}
{"back":true}
Rules:
- Only use refs from the list. Prefer the fewest steps. When a control is already in the wanted state, don't press it.
- If what they want is on another page, end with {"go":...} and set "done": false; you'll be called again on that page with the same request.
- Never refuse risky actions (delete, sign out, publish, send, pay): plan them, the app asks for a yes first.
- "say" is one short, warm line in first person (at most 12 words) about what you did or need, e.g. "Switched to Calm." If you can't do it here, give no steps and say what they could say instead.
- Never make up facts, names or post text beyond what they asked for.`;

export async function planVoice(text: string, page: PageSnapshot, options: { provider?: AIProvider; after?: string[] } = {}): Promise<Plan> {
  const provider = options.provider ?? (await getProvider());
  const refs = new Set(page.controls.map((c) => c.ref));
  const already = options.after?.length ? `\nALREADY DONE FOR THIS REQUEST: ${options.after.join("; ")}` : "";
  const reply = await provider.complete({
    kind: "act",
    system: ACT_SYSTEM,
    user: `THEY SAID: "${text}"${already}\n\n${describePage(page)}`,
    images: [],
    effort: "low",
  });
  try {
    const json = reply.replace(/^```(json)?|```$/gm, "");
    return cleanPlan(JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1)), refs);
  } catch {
    return { steps: [], say: "", done: true };
  }
}

const WORDS = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !["the", "to", "a", "an", "my", "me", "please", "can", "you", "go", "open", "show", "press", "tap", "click", "it", "on", "and", "for"].includes(w));

/**
 * The offline stand-in (no AI key): a page it names, or the control whose
 * name shares the most words with what was said. Plain on purpose.
 */
export function mockPlan(user: string): string {
  const said = /THEY SAID: "(.*)"/.exec(user)?.[1] ?? "";
  const want = WORDS(said);
  const page = APP_PAGES.find((p) => WORDS(p.name).every((w) => want.includes(w)));
  const here = /^PATH: (.*)$/m.exec(user)?.[1];
  if (page && page.path !== here) return JSON.stringify({ steps: [{ go: page.path }], say: `Opening ${page.name}.`, done: false });
  if (page) return JSON.stringify({ steps: [], say: `Here's ${page.name}.`, done: true });
  let best: { ref: string; name: string; score: number } | null = null;
  for (const [, ref, name] of user.matchAll(/^(e\d+) \| \w+ \| ([^|]*) \|/gm)) {
    const have = WORDS(name);
    if (!have.length) continue;
    const score = want.filter((w) => have.includes(w)).length / Math.max(have.length, want.length, 1);
    if (score > (best?.score ?? 0)) best = { ref, name: name.trim(), score };
  }
  if (best && best.score >= 0.6) return JSON.stringify({ steps: [{ click: best.ref }], say: `Pressed ${best.name}.`, done: true });
  return JSON.stringify({ steps: [], say: "Add an AI key and I'll understand anything you say.", done: true });
}
