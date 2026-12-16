import type { OutputKind } from "./types";

/**
 * Companion leads Home (Ryan, 15 Dec: "He leads, from one spot"). One piece
 * at a time, post, then blog, then Reel: he says in one short line what you
 * are looking at and what's next, and offers one or two buttons. He moves on
 * only when you press his button; nothing jumps by itself.
 *
 * Pure: the screen (components/home/NewHome.tsx) asks leadFor() what he
 * says and which buttons he holds, and the server (lib/notQuite.ts) reads
 * NOT_QUITE for what each "Not quite" answer does.
 */

/** What Home shows: the story with its three pieces, one piece, or all three approved. */
export type HomeView = "story" | OutputKind | "done";

export const ORDER = ["carousel", "blog", "reel"] as const satisfies readonly OutputKind[];

/** "post", "blog", "Reel": how he names a piece inside a sentence. */
export const SAY: Record<OutputKind, string> = { carousel: "post", blog: "blog", reel: "Reel" };
/** "Post", "Blog", "Reel": at the start of a sentence. */
export const SAY_FIRST: Record<OutputKind, string> = { carousel: "Post", blog: "Blog", reel: "Reel" };

/** One "Not quite" answer: what it says, what it asks for, and his line once it's done. */
export interface NotQuiteChoice {
  id: string;
  label: string;
  /** His line after it's done ("Shorter now."). */
  done: string;
  /** What the rewrite is asked to do. Missing for a change made without the AI. */
  instruction?: string;
  /** Only the words change; photos, their order and beat timing stay. */
  wordsOnly?: boolean;
  /** Made without the AI: every beat a second longer or shorter. */
  pace?: 1 | -1;
}

/**
 * The answers he offers, one row each. Words-only answers cost one small
 * rewrite; Quicker and Slower cost nothing (Ryan's cost rule, 15 Dec).
 * "In my words" (typed) and "Never mind" are added by the screen.
 */
export const NOT_QUITE: Record<OutputKind, NotQuiteChoice[]> = {
  carousel: [
    { id: "shorter", label: "Shorter", done: "Shorter now.", wordsOnly: true, instruction: "Make the caption shorter: keep the line that matters most and cut the rest. Keep every fact." },
    { id: "warmer", label: "Warmer", done: "Warmer now.", wordsOnly: true, instruction: "Make it warmer: more feeling for the people in it, kinder words, a little closer. Keep every fact." },
    { id: "people", label: "More about them", done: "More about them now.", wordsOnly: true, instruction: "Say more about the people in it and less about the place. Keep every fact and invent nothing." },
    { id: "photos", label: "Other photos", done: "I picked other photos.", instruction: "Choose a different set of photos, or the same ones in a different order, and write the caption to match." },
  ],
  blog: [
    { id: "shorter", label: "Shorter", done: "Shorter now.", wordsOnly: true, instruction: "Make the blog shorter: keep the best moments and cut the rest. Keep every fact." },
    { id: "warmer", label: "Warmer", done: "Warmer now.", wordsOnly: true, instruction: "Make it warmer: more feeling for the people in it, kinder words, a little closer. Keep every fact." },
    { id: "story", label: "More of a story", done: "It reads as a story now.", wordsOnly: true, instruction: "Tell it as a story: start in a moment from the day and let the rest follow from it. Keep every fact and invent nothing." },
  ],
  reel: [
    { id: "quicker", label: "Quicker", done: "Quicker now, a second less on each photo.", pace: -1 },
    { id: "slower", label: "Slower", done: "Slower now, a second more on each photo.", pace: 1 },
    { id: "punchier", label: "Punchier words", done: "Punchier now.", wordsOnly: true, instruction: "Make the words punchier: shorter lines, a stronger first line, cut the filler. Keep every fact." },
  ],
};

/** The answer typed in your own words. */
export const OWN_WORDS = "own";

export function notQuiteChoice(kind: OutputKind, id: string): NotQuiteChoice | undefined {
  return NOT_QUITE[kind].find((c) => c.id === id);
}

/** Where the piece on screen stands, for his line. */
export type LeadMode =
  | { is: "idle" }
  | { is: "asking" }
  | { is: "typing" }
  | { is: "rewriting" }
  | { is: "revised"; done: string }
  | { is: "failed"; message: string };

export type LeadAction =
  | { do: "open"; kind: OutputKind; label: string }
  | { do: "write"; kind: OutputKind; label: string }
  | { do: "notQuite" | "approve" | "putBack" | "change" | "post" | "neverMind" | "retry"; label: string }
  | { do: "choice"; id: string; label: string };

export interface Lead {
  line: string;
  actions: LeadAction[];
  /** The action his solid button does (the rest are quiet). */
  primary?: LeadAction["do"];
}

export interface PieceState {
  written: boolean;
  approved: boolean;
}

/** The first piece that's written and still waiting for your yes. */
export function nextToApprove(pieces: Record<OutputKind, PieceState>, after?: OutputKind): OutputKind | undefined {
  const order = after ? [...ORDER.slice(ORDER.indexOf(after) + 1), ...ORDER.slice(0, ORDER.indexOf(after))] : [...ORDER];
  return order.find((k) => pieces[k].written && !pieces[k].approved);
}

const howMany = (n: number) => ["no pieces", "one piece", "two pieces", "three pieces"][n] ?? `${n} pieces`;

/**
 * His line and buttons. Short on purpose (5 to 10 words): the glow on what
 * he means does the explaining.
 */
export function leadFor(view: HomeView, pieces: Record<OutputKind, PieceState>, mode: LeadMode = { is: "idle" }): Lead {
  const written = ORDER.filter((k) => pieces[k].written);
  const next = nextToApprove(pieces);
  const allDone = written.length > 0 && !next;
  const show = (kind: OutputKind): LeadAction => ({ do: "open", kind, label: `Show me the ${SAY[kind]}` });
  const post: LeadAction = { do: "post", label: "Post or download" };

  if (view === "story" || view === "done") {
    if (allDone) return { line: written.length === 3 ? "All three are approved. Post or download?" : "Everything is approved. Post or download?", actions: [post], primary: "post" };
    if (!next) return { line: "Nothing is written yet.", actions: [] };
    const approved = written.filter((k) => pieces[k].approved);
    if (approved.length === 0) {
      return { line: `I found the story and made ${howMany(written.length)}. ${SAY_FIRST[next]} first?`, actions: [show(next)], primary: "open" };
    }
    return { line: `Your ${SAY[approved[approved.length - 1]]} is approved. The ${SAY[next]} is next.`, actions: [show(next)], primary: "open" };
  }

  const kind = view;
  const name = SAY[kind];
  if (!pieces[kind].written) {
    return { line: `There's no ${name} for this shoot yet. Want one?`, actions: [{ do: "write", kind, label: `Write the ${name}` }], primary: "write" };
  }
  if (pieces[kind].approved) {
    const after = nextToApprove(pieces, kind);
    if (after) return { line: `${SAY_FIRST[kind]} approved. Your ${SAY[after]} next.`, actions: [{ do: "change", label: "Change" }, show(after)], primary: "open" };
    return { line: allDone && written.length === 3 ? "All three approved. Post or download?" : `${SAY_FIRST[kind]} approved. Post or download?`, actions: [{ do: "change", label: "Change" }, post], primary: "post" };
  }

  switch (mode.is) {
    case "asking":
      return {
        line: "What should change?",
        actions: [
          ...NOT_QUITE[kind].map((c): LeadAction => ({ do: "choice", id: c.id, label: c.label })),
          { do: "choice", id: OWN_WORDS, label: "In my words" },
          { do: "neverMind", label: "Never mind" },
        ],
      };
    case "typing":
      return { line: `Say what's off. I'll redo only the ${name}.`, actions: [{ do: "neverMind", label: "Never mind" }] };
    case "rewriting":
      return { line: `Redoing your ${name}. The others stay as they are.`, actions: [] };
    case "revised":
      return { line: mode.done, actions: [{ do: "putBack", label: "Put it back" }, { do: "approve", label: "Approve" }], primary: "approve" };
    case "failed":
      return { line: mode.message, actions: [{ do: "neverMind", label: "Never mind" }, { do: "retry", label: "Try again" }], primary: "retry" };
    default: {
      const ask = kind === "reel" ? "Press play. Happy with it?" : "Happy with it?";
      return { line: `Here's your ${name}. ${ask}`, actions: [{ do: "notQuite", label: "Not quite" }, { do: "approve", label: "Approve" }], primary: "approve" };
    }
  }
}
