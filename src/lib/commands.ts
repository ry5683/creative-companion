/**
 * Understands short spoken or typed commands such as "yes to the writing,
 * no to the photos" without an AI request, so a command costs only its
 * transcription. Pure: used by the browser and tested on its own.
 */

export type CommandTarget = "narrative" | "carousel" | "blog" | "reel";
export type Answer = "yes" | "no";

export interface Command {
  /** The draft named in the command, if any ("the blog post"). */
  target?: CommandTarget;
  writing?: Answer;
  photos?: Answer;
  /** Yes or no to the whole draft, when neither writing nor photos was named. */
  all?: Answer;
  /** What should change in the writing, in the photographer's words. */
  reason?: string;
  /** "Show me the blog post": switch tabs only. */
  show?: boolean;
  /** "Write it again". */
  rewrite?: boolean;
}

const TARGETS: [RegExp, CommandTarget][] = [
  // "real" is how speech-to-text often hears "reel".
  [/\b(tik ?tok|reels?|video|script)\b|\bthe real\b|\breal (script|video)\b/, "reel"],
  [/\b(blog|article)\b/, "blog"],
  [/\b(social|instagram|insta|carousel|slides?)\b/, "carousel"],
  [/\b(story|narrative)\b/, "narrative"],
];

const YES = /\b(yes|yeah|yep|yup|approve[sd]?|approved|looks? (good|great|right)|love|like|perfect|good|great|keep|that'?s (good|great|right|perfect)|fine|ok(ay)?|sure)\b/;
const NO =
  /\b(no|nope|nah|don'?t like|not (right|good|great|it|quite)|change|redo|different|replace|swap|other|new|wrong|try again)\b/;
const WRITING = /\b(writing|written|words?|text|caption|copy|wording|hook|title)\b/;
const PHOTOS = /\b(photos?|pictures?|pics?|images?|shots?|frames?)\b/;
const SHOW = /\b(show( me)?|open|go to|switch to|look at)\b/;
const REWRITE = /\b(write (it|that|this|them) again|start (over|again)|rewrite (it|everything|the whole thing)|from scratch)\b/;
/** Words that carry no instruction once the yes, no and subject are taken out. */
const FILLER =
  /\b(yes|yeah|yep|yup|no|nope|nah|to|the|a|an|and|but|for|on|of|it|its|it's|that|this|them|please|thanks|thank you|i|i'm|im|think|just|so|ok|okay|um|uh|writing|written|words?|text|caption|copy|wording|photos?|pictures?|pics?|images?|shots?|frames?|social|post|instagram|insta|carousel|blog|tiktok|tik tok|reels?|video|script|story|narrative|change|different|new|other)\b/g;

function clean(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”"]/g, "")
    .replace(/[.!?]+$/g, "")
    .trim();
}

/** Splits "yes to the writing, no to the photos" into its clauses. */
function clauses(text: string): string[] {
  return text
    .split(/[,;.!?]+|\s+(?:and|but|then)\s+(?=(?:yes|yeah|yep|no|nope|nah|keep|change|the|swap|replace|redo|love|approve)\b)/)
    .map((c) => c.trim().replace(/^(and|but|then|so)\s+/, ""))
    .filter(Boolean);
}

/** True when a clause is only a yes or no to something, with nothing else to act on. */
function isBare(clause: string): boolean {
  return clause.replace(FILLER, "").replace(/\s+/g, " ").trim().length === 0;
}

/**
 * Reads a command. Returns null when it says nothing the app can act on;
 * a phrase like "make it shorter" is read as no to the writing, with that
 * phrase as the reason.
 */
/**
 * "That's Priya", "This is Sam and Alex": a name for the photo selected in
 * Lightroom. Null for anything else, including "that's good" or "that's
 * not right", which are answers, not names.
 */
export function parseNaming(input: string): string | null {
  const match = /^\s*(?:that'?s|that is|this is|it'?s|it is)\s+(.+?)[.!]*\s*$/i.exec(input.replace(/[“”"]/g, ""));
  if (!match) return null;
  const name = match[1].trim();
  const words = name.split(/\s+/);
  if (words.length > 6) return null;
  if (YES.test(name.toLowerCase()) || NO.test(name.toLowerCase())) return null;
  // Names start with a capital letter (the transcriber writes them that way).
  if (!/^[A-ZÀ-Ö]/.test(name)) return null;
  return name;
}

export function parseCommand(input: string): Command | null {
  const text = clean(input);
  if (!text) return null;
  const command: Command = {};

  for (const [pattern, target] of TARGETS) {
    if (pattern.test(text)) {
      command.target = target;
      break;
    }
  }
  if (REWRITE.test(text)) {
    command.rewrite = true;
    return command;
  }

  const reasons: string[] = [];
  for (const clause of clauses(text)) {
    const no = NO.test(clause) && !/\bno (problem|worries)\b/.test(clause);
    // A yes counts only when nothing else is asked for: "I'd like it shorter" is a change, not a yes.
    const yes = !no && YES.test(clause) && isBare(clause.replace(new RegExp(YES.source, "g"), " "));
    const writing = WRITING.test(clause);
    const photos = PHOTOS.test(clause);
    if (yes || no) {
      const answer: Answer = yes ? "yes" : "no";
      if (writing) command.writing = answer;
      if (photos) command.photos = answer;
      if (!writing && !photos) command.all = answer;
      // "No to the writing, it's too long": the rest of the clause is the reason.
      if (no && !photos && !isBare(clause)) reasons.push(clause);
    } else if (!SHOW.test(clause) && !isBare(clause)) {
      // An instruction with no yes or no ("make it shorter") asks for a change to the writing.
      reasons.push(clause);
    }
  }

  if (reasons.length > 0) {
    command.reason = reasons.join(". ").replace(/^\w/, (c) => c.toUpperCase());
    if (!command.writing && command.all !== "yes") command.writing = "no";
    if (command.all === "no") delete command.all;
  }

  const answered = command.writing || command.photos || command.all;
  if (!answered) {
    if (command.target && SHOW.test(text)) return { target: command.target, show: true };
    if (command.target) return { target: command.target, show: true };
    return null;
  }
  return command;
}

const NAME: Record<CommandTarget, string> = {
  narrative: "the story",
  carousel: "the social post",
  blog: "the blog post",
  reel: "the reel script",
};

/** A short line saying what the app is about to do, shown before it acts. */
export function describeCommand(command: Command, target: CommandTarget, hasPhotos: boolean): string {
  const name = NAME[target];
  const Name = name[0].toUpperCase() + name.slice(1);
  if (command.show) return `Showing ${name}.`;
  if (command.rewrite) return `${Name}: write it again from the start.`;
  const bits: string[] = [];
  if (command.all === "yes") bits.push("approve it");
  if (command.all === "no") bits.push(hasPhotos ? "ask what isn't right" : "rewrite it");
  if (command.writing === "yes") bits.push("yes to the writing");
  if (command.writing === "no") bits.push(command.reason ? `rewrite the writing (“${command.reason}”)` : "rewrite the writing");
  if (command.photos === "yes" && hasPhotos) bits.push("yes to the photos");
  if (command.photos === "no" && hasPhotos) bits.push("choose new photos");
  if (bits.length === 0) return `${Name} has no photos to change.`;
  return `${Name}: ${bits.join(", ")}.`;
}

/**
 * Everything else the photographer can say, beyond yes and no: so the whole
 * app works by voice. Checked before parseCommand. Pure, and tested on its own.
 */
export type Action =
  | { type: "new"; name: string }
  | { type: "open"; name: string }
  | { type: "write" }
  | { type: "write-one"; kind: CommandTarget }
  | { type: "press"; label: string }
  | { type: "scroll"; to: "up" | "down" | "top" | "bottom" }
  | { type: "back" }
  | { type: "close" }
  | { type: "type"; text: string }
  | { type: "note"; text: string }
  | { type: "add-photos" }
  | { type: "confirm"; phrase: string | null }
  | { type: "dismiss"; phrase: string }
  | { type: "add-suggestions" }
  | { type: "replace"; from: string; to: string }
  | { type: "qr" }
  | { type: "copy" }
  | { type: "undo" }
  | { type: "feedback"; text: string };

const unquote = (text: string) => text.trim().replace(/^["“'‘]+|["”'’]+$/g, "").trim();

export function parseAction(input: string, where: "home" | "shoot"): Action | null {
  const raw = input.trim().replace(/[.!?]+$/, "");
  const text = raw.toLowerCase();
  if (!text) return null;

  const feedback = /^(?:send )?feedback[:,]?\s+(.+)$/i.exec(raw);
  if (feedback) return { type: "feedback", text: feedback[1].trim() };

  // Moving around the page.
  const scroll = /^(?:scroll|go|page|move)\s*(up|down)(?:\s+(?:a\s+)?(?:bit|little|lot|more))?$|^(?:scroll|go|jump)\s+to\s+(?:the\s+)?(top|bottom|end|start)$|^(top|bottom)$/.exec(text);
  if (scroll) {
    const word = scroll[1] ?? scroll[2] ?? scroll[3];
    return { type: "scroll", to: word === "end" ? "bottom" : word === "start" ? "top" : (word as "up" | "down" | "top" | "bottom") };
  }
  if (/^(?:close|cancel|done|dismiss|never ?mind)(?: (?:it|that|this|the (?:menu|sheet|box|window)))?$/.test(text)) return { type: "close" };
  // Typing by voice into the box last clicked: "type Golden hour vows".
  const typed = /^(?:type|write in|enter)[:,]?\s+(.+)$/i.exec(raw);
  if (typed) return { type: "type", text: typed[1].trim() };

  // "Press Looks good", "tap Edit the caption": any button on screen, by its name.
  const pressed = /^(?:press|click|tap|hit|push|select|choose)\s+(?:on\s+)?(?:the\s+)?(.+?)(?:\s+button)?$/i.exec(raw);
  if (pressed) return { type: "press", label: unquote(pressed[1]) };

  if (where === "shoot") {
    if (/^(?:add|upload|choose|pick|select)\s+(?:some |more |my |the )?(?:photos|pictures|pics|images)$/.test(text)) return { type: "add-photos" };
    if (/^(?:go )?back(?: to (?:my |the )?shoots)?$|^(?:go to|show me|open) (?:my |all )?shoots$/.test(text)) return { type: "back" };
    const note = /^(?:add (?:a )?note|note|new note)[:,]?\s+(.+)$/i.exec(raw);
    if (note) return { type: "note", text: note[1].trim() };
  }

  if (where === "home") {
    const created = /^(?:new shoot|start (?:a )?(?:new )?shoot|make (?:a )?(?:new )?shoot)[,:]?\s*(?:called |for |named )?(.+)$/i.exec(raw);
    if (created) return { type: "new", name: unquote(created[1]) };
    const opened = /^(?:open|go to|show me|show)\s+(?:the\s+)?(?:shoot\s+)?(?:for\s+)?(.+)$/i.exec(raw);
    if (opened) return { type: "open", name: unquote(opened[1]) };
    return null;
  }

  if (/^(?:write|start writing)\s+(?:my|the)\s+posts?$|^write them$/.test(text)) return { type: "write" };
  const one = /^(?:please\s+)?(?:can you\s+)?(?:write|make|create|generate|do|draft)\s+(?:me\s+)?(?:the|a|my|an)?\s*(?:\w+\s+){0,2}?(tik ?tok|reels?|real|rail|video|script|blog|social|instagram|insta|carousel|caption|story|narrative)\b/.exec(text);
  if (one) {
    const word = one[1];
    const kind: CommandTarget = /tik|reel|real|rail|video|script/.test(word) ? "reel" : word === "blog" ? "blog" : /story|narrative/.test(word) ? "narrative" : "carousel";
    return { type: "write-one", kind };
  }
  if (/^(?:they'?re|those are|all of them are|all|both are|everything'?s?)\s+(?:right|correct|true|fine)$/.test(text)) return { type: "confirm", phrase: null };
  const confirmed = /^(.+?)\s+(?:is|are)\s+(?:right|correct|true|a real (?:name|fact))$/i.exec(raw);
  if (confirmed && !/^(?:that|this|it|the (?:writing|photos?|caption|post))$/i.test(confirmed[1].trim())) {
    return { type: "confirm", phrase: unquote(confirmed[1]) };
  }
  const dismissed = /^(.+?)\s+(?:isn'?t|is not|aren'?t|are not)\s+(?:a\s+)?(?:fact|name|real|right|correct)s?$/i.exec(raw);
  if (dismissed && !/^(?:that|this|it|the (?:writing|photos?))$/i.test(dismissed[1].trim())) {
    return { type: "dismiss", phrase: unquote(dismissed[1]) };
  }
  if (/^add (?:them|those|it|that|the details?|all of them|the suggestions?)$/.test(text)) return { type: "add-suggestions" };
  const replaced = /^(?:change|replace|swap)\s+(.+?)\s+(?:to|with|for)\s+(.+)$/i.exec(raw);
  if (replaced) return { type: "replace", from: unquote(replaced[1]), to: unquote(replaced[2]) };
  if (/\b(?:qr code|post kit|post (?:it )?from my phone|send (?:it )?to my phone)\b/.test(text)) return { type: "qr" };
  if (/^copy(?: it| that| the (?:caption|post|blog(?: post)?|text|script))?$/.test(text)) return { type: "copy" };
  if (/^undo(?: that| it| the approval)?$/.test(text)) return { type: "undo" };
  return null;
}

/** The project whose name best matches what was said, or null. */
export function matchProject<T extends { name: string }>(spoken: string, projects: T[]): T | null {
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && w !== "and");
  const said = new Set(words(spoken));
  let best: T | null = null;
  let bestScore = 0;
  for (const project of projects) {
    const name = words(project.name);
    const score = name.filter((w) => said.has(w)).length / Math.max(1, Math.min(name.length, said.size));
    if (score > bestScore) {
      best = project;
      bestScore = score;
    }
  }
  return bestScore >= 0.5 ? best : null;
}

/** The first case-insensitive match of `from` in `text` replaced by `to`, or null when it isn't there. */
export function replaceOnce(text: string, from: string, to: string): string | null {
  const at = text.toLowerCase().indexOf(from.toLowerCase());
  if (at < 0 || !from) return null;
  return text.slice(0, at) + to + text.slice(at + from.length);
}
