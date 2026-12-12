import type { DraftKind } from "./types";

/**
 * Writing rules: the house rules a photographer sets once in Settings >
 * Writing, so every post follows them without being asked again.
 *
 *   Emoji        match my voice · none · one or two · a few
 *   Hashtags     match my voice · none · up to 1, 3 or 5
 *   Call to action  words to end on ("Booking 2027 weddings, link in bio"),
 *                said a little differently each time, or exactly as written
 *   Sign-off     a line that ends every social post and blog post ("– Ryan")
 *   Your business  what you shoot, where you work, and where people book
 *                you: asked once (Home's card or Settings > Writing) and
 *                used in every post so it brings work, not just likes
 *
 * Posts are marketing by default: up to 3 hashtags specific to the shoot
 * (Instagram allows 5), a first line with the words people search, and,
 * once you've said where people book you, a short booking line. "Match my
 * voice" for emoji (the default) and hashtags leaves it to the voice the app
 * learned (lib/learning.ts).
 *
 * The rules reach the writing twice: as a section of the AI request
 * (`buildWritingRulesSection`, used by lib/service.ts and the week planner)
 * and as the companion's checks on what you edit (`ruleChecks` in
 * lib/companion/checks.ts). They apply to posts in your own voice only: a
 * client voice posts on the client's accounts, where your call to action and
 * sign-off don't belong.
 *
 * No server code here: Settings, the companion and the server all use it.
 * The rules are saved with the app's settings (lib/settings.ts).
 */

export type EmojiRule = "voice" | "none" | "few" | "some";

/** Hashtag choices: null follows your voice, 0 is none, otherwise "at most this many". */
export const HASHTAG_CHOICES = [null, 0, 1, 3, 5] as const;
export type HashtagRule = (typeof HASHTAG_CHOICES)[number];

/** Instagram takes at most 5 hashtags on a post or reel (since December 2025), so 5 is the most offered. */
export const MAX_HASHTAGS = 5;
export const MAX_CTA_CHARS = 140;
export const MAX_SIGN_OFF_CHARS = 60;
export const MAX_BUSINESS_CHARS = 80;
export const MAX_BOOK_CHARS = 140;
/** Hashtags when you haven't chosen: enough to be found, few enough to read as yours. */
export const DEFAULT_HASHTAGS = 3;

export interface WritingRules {
  emoji: EmojiRule;
  hashtags: HashtagRule;
  /** The call to action, in your words. Empty for none. */
  cta: string;
  /** Use the call to action word for word, instead of letting it vary a little each time. */
  ctaExact: boolean;
  /** The line every social post and blog post ends on. Empty for none. */
  signOff: string;
  /** What you shoot, in your words ("weddings and elopements"). Empty until asked. */
  shoots: string;
  /** Where you work ("Sonoma County"). Empty until asked. */
  area: string;
  /** Where people book you: a link, your bio, an email ("my website, link in bio"). Empty until asked. */
  book: string;
}

export const DEFAULT_WRITING_RULES: WritingRules = {
  emoji: "voice",
  hashtags: DEFAULT_HASHTAGS,
  cta: "",
  ctaExact: false,
  signOff: "",
  shoots: "",
  area: "",
  book: "",
};

/** True once you've told the app about your business (any of the three). */
export function knowsBusiness(rules: WritingRules): boolean {
  return !!(rules.shoots || rules.area || rules.book);
}

const EMOJI_RULES: EmojiRule[] = ["voice", "none", "few", "some"];

/** One line of text: trimmed, inner whitespace folded, cut to `max` characters. */
function oneLine(value: unknown, max: number): string {
  return typeof value === "string" ? [...value.replace(/\s+/g, " ").trim()].slice(0, max).join("").trim() : "";
}

/** Reads saved or sent rules, keeping only what's valid. Anything unknown falls back to the default. */
export function cleanWritingRules(value: unknown): WritingRules {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    emoji: EMOJI_RULES.includes(v.emoji as EmojiRule) ? (v.emoji as EmojiRule) : "voice",
    // Never chosen: the marketing default. A saved null is "Match my voice", chosen on purpose.
    hashtags: v.hashtags === undefined ? DEFAULT_HASHTAGS : HASHTAG_CHOICES.includes(v.hashtags as HashtagRule) ? (v.hashtags as HashtagRule) : DEFAULT_HASHTAGS,
    cta: oneLine(v.cta, MAX_CTA_CHARS),
    ctaExact: v.ctaExact === true,
    signOff: oneLine(v.signOff, MAX_SIGN_OFF_CHARS),
    shoots: oneLine(v.shoots, MAX_BUSINESS_CHARS),
    area: oneLine(v.area, MAX_BUSINESS_CHARS),
    book: oneLine(v.book, MAX_BOOK_CHARS),
  };
}

/** True when no rule is set, so nothing about the writing changes. */
export function noRules(rules: WritingRules): boolean {
  return rules.emoji === "voice" && rules.hashtags === null && !rules.cta && !rules.signOff && !knowsBusiness(rules);
}

/** What each emoji choice means, for the AI and for the companion. */
const EMOJI_WORDS: Record<Exclude<EmojiRule, "voice">, string> = {
  none: "No emoji at all.",
  few: "One or two emoji in the whole post, where they fit naturally.",
  some: "A few emoji (three to five) through the post, where they fit naturally.",
};

/** The most emoji each choice allows (the companion's check). */
export const EMOJI_MAX: Record<Exclude<EmojiRule, "voice">, number> = { none: 0, few: 2, some: 5 };

/** A short way to show a choice on screen ("Up to 3"). */
export function hashtagLabel(choice: HashtagRule): string {
  return choice === null ? "Match my voice" : choice === 0 ? "None" : `Up to ${choice}`;
}

/** The call to action as the AI should treat it. */
function ctaLine(rules: WritingRules): string {
  return rules.ctaExact
    ? `End with this call to action, word for word: "${rules.cta}"`
    : `End with this call to action, in the photographer's own words and a little differently from last time, keeping its meaning and any link or date exactly: "${rules.cta}"`;
}

/** The booking line when you've said where people book you but written no call to action of your own. */
function bookLine(rules: WritingRules): string {
  return `End with one short, plain line inviting people to book or ask about dates, in the photographer's own words and a little different each time, pointing to: "${rules.book}". Links don't open in Instagram, Facebook or TikTok captions, so there say where to find it (for example "link in bio") instead of writing out a web address; a blog post may give the address.`;
}

/** What the photographer told us about their business, and how the writer may use it. Empty until they've said. */
function businessLines(rules: WritingRules, social: boolean): string[] {
  const lines: string[] = [];
  const said = [rules.shoots && `they shoot ${rules.shoots}`, rules.area && `they work in and around ${rules.area}`].filter(Boolean).join("; ");
  if (said) {
    lines.push(
      `- The photographer's business (their own words): ${said}. Use it to choose search words and hashtags. Never say this shoot happened in that area unless the notes or details say so.`,
    );
  }
  if (social) {
    lines.push(
      "- People find photographers by searching Instagram and TikTok, which read captions: let the caption's first sentence name the kind of shoot and, when given, its place, in plain words the photographer would say. Never stuff keywords.",
    );
  }
  return lines;
}

/**
 * The WRITING RULES section of a draft request. Social posts (the carousel's
 * caption and the TikTok's caption) get every rule; the blog post gets the
 * call to action and the sign-off (emoji and hashtags don't belong on a
 * blog); the story of the shoot gets none, since it is never posted as is.
 * Empty when nothing applies, so the request reads as it did without rules.
 */
export function buildWritingRulesSection(rules: WritingRules, kind: DraftKind): string {
  if (kind === "narrative") return "";
  const social = kind === "carousel" || kind === "reel";
  const where = kind === "blog" ? "the blog post's body" : kind === "reel" ? '"caption"' : '"postCaption"';
  const lines: string[] = [];
  if (social && rules.emoji !== "voice") lines.push(`- Emoji: ${EMOJI_WORDS[rules.emoji]}`);
  if (social && rules.hashtags !== null) {
    lines.push(
      rules.hashtags === 0
        ? "- Hashtags: none."
        : `- Hashtags: at most ${rules.hashtags}, on their own line at the very end (after the sign-off). Specific to this shoot and the business (the kind of shoot, the place when given, the area they work in), the tags a nearby client would search, never generic tags like #love or #photooftheday.`,
    );
  }
  lines.push(...businessLines(rules, social));
  if (rules.cta) lines.push(`- ${ctaLine(rules)}`);
  else if (rules.book) lines.push(`- ${bookLine(rules)}`);
  if (rules.signOff) lines.push(`- Sign-off: end ${where} with this line, on its own line, exactly as written: "${rules.signOff}"`);
  if (lines.length === 0) return "";
  return `WRITING RULES (the photographer set these for every post; they apply to ${where} only)
${lines.join("\n")}
- These replace rule 4 on emoji and hashtags, and win over STUDIO VOICE and learned preferences where they differ. They never override rules 1, 2, 3, 5 and 6.
- Never put emoji or hashtags in Pinterest or Google Business words; those places have their own rules.`;
}

/** The rules for a week of posts: the call to action only now and then, so the week doesn't repeat itself. */
export function buildWeekRulesSection(rules: WritingRules): string {
  const lines: string[] = [];
  if (rules.emoji !== "voice") lines.push(`- Emoji in each post: ${EMOJI_WORDS[rules.emoji]}`);
  if (rules.hashtags !== null) lines.push(rules.hashtags === 0 ? "- Hashtags: none." : `- Hashtags: at most ${rules.hashtags} per post, at the very end, specific to this shoot and the area they work in.`);
  lines.push(...businessLines(rules, true));
  if (rules.cta) lines.push(`- In at most two of the week's posts: ${ctaLine(rules)}`);
  else if (rules.book) lines.push(`- In at most two of the week's posts: ${bookLine(rules)}`);
  if (rules.signOff) lines.push(`- End each post on Instagram, Facebook and LinkedIn with this line, exactly as written: "${rules.signOff}"`);
  if (lines.length === 0) return "";
  return `WRITING RULES (the photographer set these for every post)
${lines.join("\n")}
- These replace rule 4 on emoji and hashtags, and win over STUDIO VOICE and learned preferences where they differ. Pinterest and Google Business posts never get emoji or hashtags.`;
}

/* --------------------------------------------------------------- reading */

/** Emoji in a piece of text (pictographs, flags and keycaps count once each). */
export function emojiIn(text: string): string[] {
  return text.match(/\p{Regional_Indicator}{2}|[#*0-9]️?⃣|\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}️?)*/gu) ?? [];
}

/** True when the text ends on the sign-off (hashtags after it are fine). */
export function endsWithSignOff(text: string, signOff: string): boolean {
  if (!signOff) return true;
  const body = text.replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
  return body.toLowerCase().endsWith(signOff.toLowerCase());
}

/** Adds the sign-off on its own line, before any hashtags at the end. */
export function addSignOff(text: string, signOff: string): string {
  const tags = /(?:\s*#[\p{L}\p{N}_]+)+\s*$/u.exec(text);
  const body = (tags ? text.slice(0, tags.index) : text).trimEnd();
  return `${body}\n\n${signOff}${tags ? `\n\n${tags[0].trim()}` : ""}`;
}
