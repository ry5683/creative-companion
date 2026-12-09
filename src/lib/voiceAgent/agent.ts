import { getProvider, type AIProvider } from "../ai/provider";
import { featureOn } from "../readinessServer";
import { APP_PAGES, cleanPlan, describePage, describeShoots, type PageSnapshot, type Plan, type ShootInfo } from "./plan";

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
Work on a shoot directly, wherever they are (ids from YOUR SHOOTS):
{"write":"<shoot id>","kinds":["carousel","blog","reel"]}  write these posts for that shoot (carousel is the social post, reel is the TikTok)
{"approve":"<shoot id>","kinds":["carousel"]}  approve those posts, ONLY when they said approve; approving never posts anything
{"week":"<shoot id>","startsOn":"YYYY-MM-DD"}  plan a week of posts from that shoot, starting that day (TODAY is given)
{"fillWeek":"YYYY-MM-DD"}  fill the coming week from EVERY shoot: approved social posts not planned yet go on the empty days from that day, one a day at a good hour ("fill my week", "plan next week", "schedule what's approved"); nothing goes out without them. Leave "say" empty: the job says what it planned. Add {"go":"/calendar"} after it.
Use these for whole jobs ("make this week's posts from the Smith wedding and schedule them" = write, then week), matching the shoot by name; if two shoots could be meant, give no steps and ask which. After shoot steps, add {"go":"/projects/<id>"} so they can see the result.
Bulk edits across many posts; they see every change as a before/after list and keep it or not, so plan them freely:
{"swap":"#weddingphotography","with":"#elopement","shoots":[]}  swap words or a hashtag wherever they appear; shoots [] means every shoot
{"rewrite":"shorter, at most two sentences","shoots":["<id>", ...]}  rewrite every caption as asked ("this week" = the shoots changed in the last 7 days)
Standing asks, when they say what to ALWAYS make ("always do a carousel and a blog for weddings", "every shoot gets a TikTok"):
{"remember":"<their ask, cleaned up, as a sentence>","make":["carousel","blog"],"match":"wedding"}  match is one word a shoot's name would hold, or "" for every shoot. Only for which posts to make; a writing habit ("never use exclamation marks") is not a standing ask: send them to Teach me.
Questions about their work ("when did I post the Lee engagement?", "what did I shoot last month?", "which shoots still need posts?"): answer in "say" from YOUR SHOOTS only, in at most 30 words, then add {"go":"/projects/<id>"} for the one shoot it's about (or {"go":"/approved"} for posts they approved) so they land on it. "Went out" is what was posted from the Calendar; a post that is approved but not listed there may have been posted by hand, so say it was approved, not that it went out. If the answer isn't there, say so plainly. Never guess dates or numbers.
Rules:
- Only use refs from the list. Prefer the fewest steps. When a control is already in the wanted state, don't press it.
- If what they want is on another page, end with {"go":...} and set "done": false; you'll be called again on that page with the same request.
- Never refuse risky actions (delete, sign out, publish, send, pay): plan them, the app asks for a yes first.
- "say" is one short, warm line in first person (at most 12 words, or 30 for an answer) about what you did or need, e.g. "Switched to Calm." If you can't do it here, give no steps and say what they could say instead.
- Never make up facts, names or post text beyond what they asked for.`;

export async function planVoice(
  text: string,
  page: PageSnapshot,
  options: { provider?: AIProvider; after?: string[]; shoots?: ShootInfo[]; today?: string } = {},
): Promise<Plan> {
  const provider = options.provider ?? (await getProvider());
  const refs = new Set(page.controls.map((c) => c.ref));
  const shoots = options.shoots ?? [];
  const already = options.after?.length ? `\nALREADY DONE FOR THIS REQUEST: ${options.after.join("; ")}` : "";
  const reply = await provider.complete({
    kind: "act",
    system: ACT_SYSTEM,
    // The page changes every time; the shoots and today come first so they read the same.
    user: `TODAY: ${options.today ?? new Date().toISOString().slice(0, 10)}\n${describeShoots(shoots)}\n\nTHEY SAID: "${text}"${already}\n\n${describePage(page)}`,
    images: [],
    effort: "low",
  });
  try {
    const json = reply.replace(/^```(json)?|```$/gm, "");
    return withoutHidden(cleanPlan(JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1)), refs, new Set(shoots.map((s) => s.id))));
  } catch {
    return { steps: [], say: "", done: true };
  }
}

/**
 * Leaves out what people can't see yet (lib/readiness.ts): while planning
 * posts isn't set up, no week plans, no filling the week and no trip to
 * the Calendar.
 */
async function withoutHidden(plan: Plan): Promise<Plan> {
  if (await featureOn("planReminders")) return plan;
  return { ...plan, steps: plan.steps.filter((step) => !("week" in step) && !("fillWeek" in step) && !("go" in step && step.go === "/calendar")) };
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
  // "Write the posts for Maya" / "approve Maya's posts": a whole job on a named shoot.
  const job = /\b(write|approve)\b/i.exec(said)?.[1].toLowerCase();
  if (job) {
    for (const [, id, name] of user.matchAll(/^(\S+) \| ([^|]+) \| [^|]+ \| /gm)) {
      if (id === "YOUR" || !WORDS(name).some((w) => want.includes(w))) continue;
      const kinds = ["carousel", "blog", "reel"];
      const step = job === "write" ? { write: id, kinds } : { approve: id, kinds };
      return JSON.stringify({ steps: [step, { go: `/projects/${id}` }], say: `On ${name.trim()}.`, done: true });
    }
  }
  // "Fill my week" / "plan next week": every approved post that's waiting, on the empty days from tomorrow.
  if (/\b(fill|plan)\b.*\bweek\b/i.test(said) && !/\bfrom\b/i.test(said)) {
    const today = /^TODAY: (\d{4})-(\d{2})-(\d{2})$/m.exec(user);
    const from = today ? new Date(Date.UTC(+today[1], +today[2] - 1, +today[3] + 1)).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    return JSON.stringify({ steps: [{ fillWeek: from }, { go: "/calendar" }], say: "", done: true });
  }
  // "Swap #a for #b everywhere" / "shorten every caption": a bulk edit.
  const swap = /\bswap (\S+) (?:for|with) (\S+)/i.exec(said);
  if (swap) return JSON.stringify({ steps: [{ swap: swap[1], with: swap[2], shoots: [] }], say: "Here's every change.", done: true });
  if (/\b(shorten|shorter)\b.*\bcaptions?\b/i.test(said)) return JSON.stringify({ steps: [{ rewrite: "shorter", shoots: [] }], say: "Here's every change.", done: true });
  // "Always make a carousel and a blog for weddings": a standing ask.
  if (/\balways\b/i.test(said)) {
    const make = [/carousel|social/i.test(said) && "carousel", /blog/i.test(said) && "blog", /tiktok|reel/i.test(said) && "reel"].filter(Boolean);
    const match = /\bfor (?:my |all |every )?(\w+)/i.exec(said)?.[1]?.toLowerCase() ?? "";
    if (make.length) return JSON.stringify({ steps: [{ remember: said, make, match: /^(shoots?|everything|all)$/.test(match) ? "" : match }], say: "I'll remember that.", done: true });
  }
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
