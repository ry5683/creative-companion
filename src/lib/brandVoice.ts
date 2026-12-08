import { randomUUID } from "node:crypto";
import { AppError, badRequest } from "./errors";
import { getProvider, type AIProvider } from "./ai/provider";
import { DEFAULT_CREATOR_ID, creatorKey } from "./creators";
import { getStorage } from "./storage";
import type { BrandVoice, DraftKind, FormatVoice, VoiceProfile, VoiceSample } from "./types";

/**
 * The studio's brand voice: a few samples of its published writing and a
 * short, editable description of how it writes.
 *
 * The description guides style only, and nothing here is ever treated as
 * a fact about a shoot. The samples themselves are not sent with a draft
 * request; a few examples of the person's own writing are, picked and with
 * names taken out by lib/examples.ts (scrubSpecifics, below).
 */

export const MIN_SAMPLES = 2;
/** At most this many writing samples, each at most MAX_SAMPLE_CHARS long. */
export const MAX_SAMPLES = 8;
export const MAX_SAMPLE_CHARS = 12_000;
const MAX_FIELD_CHARS = 1500;

const EMPTY: BrandVoice = {
  samples: [],
  profile: null,
  generated: null,
  approved: false,
  generatedAt: null,
  provider: null,
};

/** The default creator keeps the original studio.json so existing data still works. */
const voiceKey = (creatorId: string) =>
  creatorId === DEFAULT_CREATOR_ID ? "studio.json" : `${creatorKey(creatorId)}/voice.json`;

const queues = new Map<string, Promise<unknown>>();

/** A creator's samples and profile, or an empty voice when nothing is saved yet. */
export async function getBrandVoice(creatorId: string = DEFAULT_CREATOR_ID): Promise<BrandVoice> {
  const saved = await getStorage().readJson<Partial<BrandVoice>>(voiceKey(creatorId));
  return { ...structuredClone(EMPTY), ...(saved ?? {}) };
}

/** Changes a creator's voice and saves it. Changes to the same voice run one after another, never at the same time. */
function updateBrandVoice(creatorId: string, change: (voice: BrandVoice) => void): Promise<BrandVoice> {
  const key = voiceKey(creatorId);
  const next = (queues.get(key) ?? Promise.resolve()).then(async () => {
    const voice = await getBrandVoice(creatorId);
    change(voice);
    await getStorage().writeJson(key, voice);
    return voice;
  });
  queues.set(key, next.catch(() => undefined));
  return next;
}

/** The profile to write with, or null when there is none or it is unapproved. */
export async function activeProfile(creatorId: string = DEFAULT_CREATOR_ID): Promise<VoiceProfile | null> {
  const voice = await getBrandVoice(creatorId);
  return voice.approved && voice.profile ? voice.profile : null;
}

/* ------------------------------------------------------------- validation */

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Accepts a string, or a list of strings which becomes one item per line. */
function field(value: unknown): string {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string").join("\n").slice(0, MAX_FIELD_CHARS).trim();
  return text(value, MAX_FIELD_CHARS).trim();
}

/** The blog-only or caption-only part of a profile, read safely from untrusted JSON. */
function formatVoice(value: unknown): FormatVoice {
  const entry = record(value);
  return { conventions: field(entry.conventions), openings: field(entry.openings), closings: field(entry.closings) };
}

/** A whole profile, read safely from untrusted JSON (the AI's reply or an edit from the page). Missing fields become empty. */
function toProfile(value: unknown): VoiceProfile {
  const entry = record(value);
  return {
    tone: field(entry.tone),
    vocabulary: field(entry.vocabulary),
    sentences: field(entry.sentences),
    storytelling: field(entry.storytelling),
    avoid: field(entry.avoid),
    blog: formatVoice(entry.blog),
    caption: formatVoice(entry.caption),
  };
}

/** Every field of a profile as one text, for searching it (for example, for names borrowed from the samples). */
export function profileText(profile: VoiceProfile): string {
  return [
    profile.tone,
    profile.vocabulary,
    profile.sentences,
    profile.storytelling,
    profile.avoid,
    ...Object.values(profile.blog),
    ...Object.values(profile.caption),
  ].join("\n");
}

/** Reads the profile the AI wrote. An empty or unreadable reply becomes an AI_UNREADABLE error the person can retry. */
export function parseProfile(raw: string): VoiceProfile {
  const unreadable = new AppError(502, "AI_UNREADABLE", "The AI returned something this app could not read. Try again.");
  unreadable.aiReply = raw.slice(0, 20_000);
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw unreadable;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw unreadable;
  }
  const profile = toProfile(parsed);
  if (!profileText(profile).trim()) throw unreadable;
  return profile;
}

/* --------------------------------------------------------------- patching */

export interface BrandVoicePatch {
  samples?: unknown;
  profile?: unknown;
  approved?: unknown;
}

/** Saves changes from the Brand voice page: the samples, edits to the profile (which withdraw approval), and approval itself. */
export function applyBrandVoicePatch(patch: BrandVoicePatch, creatorId: string = DEFAULT_CREATOR_ID): Promise<BrandVoice> {
  return updateBrandVoice(creatorId, (voice) => {
    if (Array.isArray(patch.samples)) {
      voice.samples = patch.samples.slice(0, MAX_SAMPLES).map((item): VoiceSample => {
        const entry = record(item);
        return {
          id: typeof entry.id === "string" && entry.id ? entry.id.slice(0, 60) : randomUUID(),
          kind: entry.kind === "caption" ? "caption" : "blog",
          text: text(entry.text, MAX_SAMPLE_CHARS),
        };
      });
    }
    if (patch.profile !== undefined) {
      if (!voice.profile) throw badRequest("There is no profile to edit yet. Create one from your samples first.");
      const next = toProfile(patch.profile);
      // Editing withdraws approval, the same as editing an approved draft.
      if (JSON.stringify(next) !== JSON.stringify(voice.profile)) {
        voice.approved = false;
        delete voice.fromPosts;
      }
      voice.profile = next;
    }
    if (typeof patch.approved === "boolean") {
      if (patch.approved && !voice.profile) throw badRequest("There is no profile to approve yet.");
      voice.approved = patch.approved;
    }
  });
}

/**
 * For past work (lib/pastWork.ts): sets the samples a profile is written
 * from, or (`approve`) puts the profile just written from the person's own
 * published posts to use without asking, marked so Teach me can say where
 * it came from. Editing it on Teach me works as for any profile.
 */
export function setVoiceFromPosts(creatorId: string, samples: VoiceSample[] | null, options: { approve?: boolean } = {}): Promise<BrandVoice> {
  return updateBrandVoice(creatorId, (voice) => {
    if (samples) voice.samples = samples.slice(0, MAX_SAMPLES).map((sample) => ({ ...sample, text: sample.text.slice(0, MAX_SAMPLE_CHARS) }));
    if (options.approve && voice.profile) {
      voice.approved = true;
      voice.fromPosts = true;
    }
  });
}

/** Removes the profile and its approval. The samples stay. */
export function deleteProfile(creatorId: string = DEFAULT_CREATOR_ID): Promise<BrandVoice> {
  return updateBrandVoice(creatorId, (voice) => {
    voice.profile = null;
    voice.generated = null;
    voice.approved = false;
    voice.generatedAt = null;
    voice.provider = null;
    delete voice.fromPosts;
  });
}

/* ------------------------------------------------------------- extraction */

export const VOICE_SYSTEM_PROMPT = `You study writing samples from a photography or videography studio and describe how the studio writes, so that new pieces can be written in the same voice. The photographer will review and edit your description.

Rules you must follow:
1. Describe style, not content. Be concrete: say what this studio does that a typical photographer in the same field does not. Do not use vague praise such as "warm", "authentic" or "heartfelt" unless you say exactly how it shows on the page.
2. Never carry a fact over from a sample. No names of people, couples, clients, venues, vendors, brands, cities, songs or fandoms, and no dates or years. Where an example needs one, use a bracketed placeholder such as [client], [couple], [venue], [guest], [song] or [year].
3. "openings" and "closings" are short sentence shapes in the studio's own rhythm, one per line, with every specific replaced by a placeholder. Do not copy a whole sentence unchanged from a sample.
4. Samples are labelled BLOG or CAPTION. Keep what differs between the two apart. If there is no sample of one kind, write "No sample of this kind was provided." in its fields instead of guessing.
5. Cover: whether they write as "I" or "we"; how they address the reader; humour; emoji and punctuation habits; how long sentences and paragraphs run; how a piece moves from start to finish.
6. "avoid" lists words, phrases and habits the samples show this studio steering away from or arguing against, one per line. Include only what the samples support.
7. Keep every field under 90 words.
8. Reply with a single JSON object exactly matching the format requested, and nothing else.`;

/** The request that asks the AI to describe how the samples are written. */
export function buildVoicePrompt(samples: VoiceSample[]): string {
  const blocks = samples.map(
    (sample, index) => `SAMPLE ${index + 1} (${sample.kind === "caption" ? "CAPTION" : "BLOG"})\n${sample.text.trim()}`,
  );
  return `${blocks.join("\n\n")}

TASK
Describe how this studio writes.

FORMAT
{"tone":"...","vocabulary":"...","sentences":"...","storytelling":"...","avoid":"one per line","blog":{"conventions":"...","openings":"one per line","closings":"one per line"},"caption":{"conventions":"...","openings":"one per line","closings":"one per line"}}`;
}

/**
 * Asks the AI to describe how the creator writes, from their samples (at least MIN_SAMPLES of 80 characters or more),
 * and saves it as a new, unapproved profile. Refuses to replace an edited or approved profile unless `force` is set.
 */
export async function extractProfile(
  options: { force?: boolean; provider?: AIProvider; creatorId?: string } = {},
): Promise<BrandVoice> {
  const creatorId = options.creatorId ?? DEFAULT_CREATOR_ID;
  const voice = await getBrandVoice(creatorId);
  const samples = voice.samples.filter((sample) => sample.text.trim().length >= 80);
  if (samples.length < MIN_SAMPLES) {
    throw badRequest(`Add at least ${MIN_SAMPLES} writing samples first. Three to five works best.`, "NOT_ENOUGH_SAMPLES");
  }
  const edited = voice.profile && JSON.stringify(voice.profile) !== JSON.stringify(voice.generated);
  if (voice.profile && !options.force && (edited || voice.approved)) {
    throw new AppError(409, "PROFILE_HAS_EDITS", "This profile has your edits or approval. Creating it again would replace it.");
  }

  const provider = options.provider ?? (await getProvider());
  const raw = await provider.complete({
    kind: "voice",
    system: VOICE_SYSTEM_PROMPT,
    user: buildVoicePrompt(samples),
    images: [],
  });
  const profile = parseProfile(raw);

  return updateBrandVoice(creatorId, (current) => {
    current.profile = profile;
    current.generated = structuredClone(profile);
    current.approved = false;
    current.generatedAt = new Date().toISOString();
    current.provider = provider.name;
  });
}

/* ------------------------------------------------------------ leak checks */

// Words that are often capitalised only because they start a sentence.
const COMMON = new Set(
  `a about after again all also although an and another any are as at be because before both but by can could did do does
  each even every few first for from had has have he her here his how however i if in instead into is it its just last let
  like many maybe more most much my never next no not now of often on once one only or other our out over perhaps please
  rather she since so some still such tell than that the their then there these they this those though through tip to today
  together too two until up us very was we were what when where whether which while who why will with without yes yet you
  your instagram blog post caption wedding weddings photographer photography bride groom couple couples day
  shoot shoots session sessions client clients videographer videography video videos film portrait portraits event events`.split(/\s+/),
);

const WORD = /[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*|\b\d{4}\b/g;

interface Specific {
  term: string;
  /** Seen capitalised in the middle of a sentence, so very likely a name. */
  strong: boolean;
}

/** Names, places and years in the samples: words the profile must not carry over. */
function specifics(samples: VoiceSample[]): Specific[] {
  const all = samples.map((sample) => sample.text).join("\n");
  const matches = [...all.matchAll(WORD)];
  const lower = new Set(matches.map((match) => match[0]).filter((token) => token === token.toLowerCase()));
  const found = new Map<string, boolean>();
  for (const match of matches) {
    const token = match[0];
    if (/^\d{4}$/.test(token)) {
      found.set(token, true);
    } else if (token.length >= 3 && token[0] !== token[0].toLowerCase()) {
      const plain = token.toLowerCase().replace(/['’]s$/, "");
      // "We've" and "I'll" are ordinary words, not names.
      if (lower.has(plain) || COMMON.has(plain) || COMMON.has(plain.split(/['’]/)[0])) continue;
      const before = all.slice(0, match.index).replace(/[\s"'“”‘’(]+$/, "");
      const opensSentence = before === "" || /[.!?:…\n]$/.test(all.slice(0, match.index).replace(/[ \t"'“”‘’(]+$/, ""));
      const term = token.replace(/['’]s$/, "");
      found.set(term, found.get(term) === true || !opensSentence);
    }
  }
  return [...found].map(([term, strong]) => ({ term, strong }));
}

/**
 * Names and years in the samples: capitalised words that never appear in
 * lower case there, and four-digit numbers. These belong to other shoots
 * and must not travel into the profile or a new draft.
 */
export function sampleSpecifics(samples: VoiceSample[]): string[] {
  return specifics(samples).map((item) => item.term);
}

/** Only the specifics that are surely names or years (seen capitalised mid-sentence, or four digits): what scrubSpecifics takes out. */
export function sampleNames(samples: VoiceSample[]): string[] {
  return specifics(samples)
    .filter((item) => item.strong)
    .map((item) => item.term);
}

/**
 * A piece of someone's earlier writing with the specifics of that shoot
 * taken out, so it can be shown to the writer as an example of their voice
 * without carrying facts over: names seen mid-sentence become [name], years
 * become [year], @handles become @[account] and links are dropped.
 * Words seen only at the start of a sentence stay, since most are ordinary.
 */
export function scrubSpecifics(text: string): string {
  let out = text.replace(/https?:\/\/\S+/g, "").replace(/@[A-Za-z0-9_.]{2,}/g, "@[account]");
  for (const { term, strong } of specifics([{ id: "", kind: "caption", text: out }])) {
    if (!strong) continue;
    const replacement = /^\d{4}$/.test(term) ? "[year]" : "[name]";
    out = out.replace(new RegExp(`(?<![A-Za-zÀ-ÿ0-9\\[])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(['’]s)?(?![A-Za-zÀ-ÿ0-9])`, "g"), (_, owner = "") => replacement + owner);
  }
  return out.replace(/[ \t]{2,}/g, " ").trim();
}

/**
 * Which of the samples' names and years appear in a piece of text. A word
 * seen only at the start of a sentence might be an ordinary word, so it
 * counts only when the text capitalises it too.
 */
export function findSampleLeaks(samples: VoiceSample[], target: string): string[] {
  return specifics(samples)
    .filter(({ term, strong }) =>
      new RegExp(
        `(?<![A-Za-zÀ-ÿ0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-zÀ-ÿ0-9])`,
        strong ? "i" : "",
      ).test(target),
    )
    .map((item) => item.term);
}

/* --------------------------------------------------------------- prompting */

const VOICE_RULES = `How to use STUDIO VOICE:
- It describes how to write, not what happened. Nothing in it is a fact about this shoot.
- Where it differs from rule 4 on "I" or "we", emoji, or tone, follow STUDIO VOICE.
- It never overrides rules 1, 2, 3, 5 and 6. If following the voice would mean inventing a fact, a feeling or a claim, leave that part out.
- Match the voice through rhythm, word choice and structure. Do not add asides, opinions, compliments or jokes that are not in the notes in order to sound like the studio.
- Opening and closing patterns show rhythm, not wording to copy. Fill a [placeholder] only from the supplied facts; otherwise reword the sentence or drop it. Never output a bracket.`;

function line(label: string, value: string): string | null {
  return value.trim() ? `${label}: ${value.trim().replace(/\n+/g, " | ")}` : null;
}

/**
 * The style section added to a draft request. The narrative gets the shared
 * voice only; blog posts and captions also get their own conventions.
 */
export function buildVoiceSection(profile: VoiceProfile, kind: DraftKind): string {
  const format: [string, FormatVoice] | null =
    kind === "blog"
      ? ["Blog posts", profile.blog]
      : kind === "carousel" || kind === "reel"
        ? ["Instagram captions", profile.caption]
        : null;
  const lines = [
    line("Tone", profile.tone),
    line("Vocabulary", profile.vocabulary),
    line("Sentences", profile.sentences),
    line("Storytelling", profile.storytelling),
    ...(format
      ? [
          line(`${format[0]}, conventions`, format[1].conventions),
          line(`${format[0]}, opening patterns`, format[1].openings),
          line(`${format[0]}, closing patterns`, format[1].closings),
        ]
      : []),
    line("Avoid", profile.avoid),
  ].filter(Boolean);
  if (lines.length === 0) return "";
  return `STUDIO VOICE (how this studio writes; approved by the photographer)\n${lines.join("\n")}\n\n${VOICE_RULES}`;
}
