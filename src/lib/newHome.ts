import type { OutputKind, Project, ProjectSummary, ReelShot } from "./types";

/**
 * The new Home (components/home/): one shoot's line with its post, blog and
 * Reel side by side, read, changed and signed in place. Pure: the rules the
 * screen follows, kept here so they can be tested without a browser.
 *
 * It is shown in a build with NEXT_PUBLIC_CC_NEW_HOME=on, or in one browser
 * that opened /new-look. Otherwise Home is the page it always was, so this can sit in the code until every
 * new page is ready to come out.
 */

/** The cookie that turns the new Home on for one browser (set by /new-look). */
export const NEW_LOOK_COOKIE = "cc-new-look";

/** On for everyone: a build with NEXT_PUBLIC_CC_NEW_HOME=on. */
export function newHomeOn(): boolean {
  return process.env.NEXT_PUBLIC_CC_NEW_HOME === "on";
}

/**
 * Whether "/" should show the new Home to this one browser: it opened
 * /new-look (the cookie) and the new Home isn't already on for everyone.
 * Lets the new pages sit on the live site for a look before anyone else sees them.
 */
export function newLookFor(cookieValue: string | undefined): boolean {
  return !newHomeOn() && cookieValue === "on";
}

/**
 * In the browser: whether this browser sees the new Home (on for everyone,
 * or it opened /new-look). The old welcome and the old tour don't start by
 * themselves there: they were made for the old Home and would land on top of
 * New shoot the moment you tap "Choose photos". Help still opens the tour.
 */
export function newLookHere(): boolean {
  if (newHomeOn()) return true;
  if (typeof document === "undefined") return false;
  if (document.cookie.split(/;\s*/).some((c) => c === `${NEW_LOOK_COOKIE}=on`)) return true;
  // Set by the new Home when it shows (components/home/OldChrome): covers a cookie made before it was readable.
  try {
    return sessionStorage.getItem(NEW_LOOK_COOKIE) === "on";
  } catch {
    return false;
  }
}

/** The three pieces, in the order they are read and signed. */
export const PIECES = ["carousel", "blog", "reel"] as const satisfies readonly OutputKind[];

/** What each piece is called on a tab, in a column head and in its Approve button. */
export const PIECE_NAMES: Record<OutputKind, { tab: string; full: string; approve: string; write: string }> = {
  carousel: { tab: "Post", full: "Social post", approve: "Approve the post", write: "Write the post" },
  blog: { tab: "Your blog", full: "Blog on your site", approve: "Approve the blog", write: "Write the blog" },
  reel: { tab: "Reel", full: "Reel", approve: "Approve the Reel", write: "Write the Reel" },
};

/**
 * The shoot Home opens on: the one asked for by address, else the one
 * waiting on you that changed last, else none (Home then says nothing is
 * waiting). The list arrives newest first and is left in that order.
 */
export function shootForHome(projects: ProjectSummary[], asked?: string | null): ProjectSummary | null {
  if (asked) {
    const found = projects.find((p) => p.id === asked);
    if (found) return found;
  }
  return projects.find((p) => p.stage === "drafts") ?? projects.find((p) => p.stage === "start" && p.writing) ?? null;
}

/** The other shoots with something to approve, for "Also waiting on you". */
export function alsoWaiting(projects: ProjectSummary[], current: string | undefined, limit = 3): ProjectSummary[] {
  return projects.filter((p) => p.id !== current && p.stage === "drafts").slice(0, limit);
}

/** A shoot's place in a list, in a few words: "Blog to approve", "2 to approve", "All approved". */
export function waitingWords(project: Pick<ProjectSummary, "stage" | "drafts">): string {
  if (project.stage === "done") return "All approved";
  const open = (project.drafts ?? []).filter((d) => d.state !== "approved");
  if (project.stage === "start" || open.length === 0) return "Not written yet";
  if (open.length === 1) return `${PIECE_NAMES[open[0].kind].tab.replace("Your blog", "Blog")} to approve`;
  return `${open.length} to approve`;
}

/** Which field the headline lives in. */
export type LineSource = "concept" | "hook" | "title";

/**
 * The line of the story, the headline of Home. A shoot has no line of its
 * own yet, so it is the idea behind the social post, else the Reel's
 * opening words, else the blog's title. Changing it changes that field.
 */
export function storyLine(project: Pick<Project, "carousel" | "blog" | "reel">): { text: string; source: LineSource; his: boolean } | null {
  const c = project.carousel;
  if (c?.concept.trim()) return { text: c.concept.trim(), source: "concept", his: c.concept === c.generated.concept };
  const r = project.reel;
  if (r?.hook.trim()) return { text: r.hook.trim(), source: "hook", his: r.hook === r.generated.hook };
  const b = project.blog;
  if (b?.title.trim()) return { text: b.title.trim(), source: "title", his: b.title === b.generated.title };
  return null;
}

/**
 * A caption as a feed shows it before "more": on one run of text (line
 * breaks folded away), cut at a word near `limit` characters.
 */
export function captionCut(text: string, limit = 125): { shown: string; cut: boolean } {
  const whole = text.trim();
  const firstPart = whole.replace(/\s+/g, " ");
  if (firstPart.length <= limit) return { shown: whole, cut: false };
  const slice = firstPart.slice(0, limit);
  const space = slice.lastIndexOf(" ");
  const shown = (space > 40 ? slice.slice(0, space) : slice).replace(/[ ,.;:]+$/, "");
  return { shown: `${shown}…`, cut: true };
}

/** "0:11" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function reelSeconds(shots: Pick<ReelShot, "seconds">[]): number {
  return shots.reduce((sum, shot) => sum + shot.seconds, 0);
}

/** Which beat is on screen `t` seconds in (the last one once it's over). */
export function shotAt(shots: Pick<ReelShot, "seconds">[], t: number): number {
  let end = 0;
  for (let i = 0; i < shots.length; i++) {
    end += shots[i].seconds;
    if (t < end) return i;
  }
  return Math.max(0, shots.length - 1);
}

/** A beat holds between 1 and 6 seconds: shorter can't be read, longer loses people. */
export const BEAT_MIN = 1;
export const BEAT_MAX = 6;

export function withSeconds(shots: ReelShot[], index: number, change: number): ReelShot[] {
  return shots.map((shot, i) => (i === index ? { ...shot, seconds: Math.min(BEAT_MAX, Math.max(BEAT_MIN, shot.seconds + change)) } : shot));
}

/** The blog's body as the pieces you edit one at a time: a heading or a paragraph each. */
export type BodyPart = { heading: boolean; mark: string; text: string };

export function bodyParts(body: string): BodyPart[] {
  return body
    .split(/\n\s*\n/)
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw) => {
      const heading = /^(#{2,3})\s+([\s\S]*)$/.exec(raw);
      return heading ? { heading: true, mark: `${heading[1]} `, text: heading[2] } : { heading: false, mark: "", text: raw };
    });
}

/** The body again, with one part's words changed. An emptied part is dropped. */
export function bodyWith(body: string, index: number, text: string): string {
  return bodyParts(body)
    .map((part, i) => (i === index ? { ...part, text: text.trim() } : part))
    .filter((part) => part.text)
    .map((part) => part.mark + part.text)
    .join("\n\n");
}

/**
 * How the companion is, from what is waiting: the whole meaning of his face.
 * With nothing waiting he is awake and ready, looking at where a shoot comes
 * in; he only dozes off after a while with nobody there (`dozing`), and any
 * touch, key or tap on him wakes him again.
 */
export type HisState = "asleep" | "ready" | "working" | "quiet" | "pleased";

export function hisState(input: { writing: boolean; toSign: number; justFinished: boolean; dozing?: boolean }): { state: HisState; title: string; line: string } {
  if (input.justFinished) return { state: "pleased", title: "Pleased", line: "All three are yours." };
  if (input.writing) return { state: "working", title: "Working", line: "Writing from your photos." };
  if (input.toSign > 0) return { state: "quiet", title: "With you, quiet", line: `${input.toSign} still to approve.` };
  if (input.dozing) return { state: "asleep", title: "Dozing", line: "Tap me when you want me." };
  return { state: "ready", title: "Ready", line: "Nothing is waiting on you." };
}

/** How long he waits with nothing to do and nobody there before he dozes off. */
export const DOZE_AFTER_MS = 45_000;

/**
 * What he says when you tap him: where things stand and the one thing to do
 * next, never a menu. `n` turns the lines over on repeated taps.
 */
export function hisAnswer(input: { state: HisState; toSign: number; next?: string | null; empty: boolean; n: number }): string {
  const pick = (lines: string[]) => lines[input.n % lines.length];
  switch (input.state) {
    case "working":
      return pick(["Still writing. It takes about a minute.", "Reading your photos for the story.", "Nearly there. I'll stay quiet till it's ready."]);
    case "pleased":
      return pick(["All three are yours. Nice work.", "Approved and ready to go out."]);
    case "quiet":
      return input.next
        ? pick([`${input.toSign} still to approve. The ${input.next} is next.`, `Read the ${input.next}, change what isn't you, then Approve.`, "Tap any words to change them."])
        : pick([`${input.toSign} still to approve.`, "Tap any words to change them."]);
    case "asleep":
      return "I'm up. What are we making?";
    default:
      return input.empty
        ? pick(["Choose photos and I'll find the story in them.", "Four photos is enough to start.", "I only look at your photos. I never change them."])
        : pick(["Everything here is approved.", "Bring in your next shoot when you're ready."]);
  }
}
