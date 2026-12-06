import { randomUUID } from "node:crypto";
import { getProvider, type AIProvider } from "./ai/provider";
import { activeProfile, applyBrandVoicePatch, buildVoiceSection, extractProfile, getBrandVoice, MAX_SAMPLES } from "./brandVoice";
import { creatorKey, getCreator } from "./creators";
import { badRequest } from "./errors";
import { addPreference, buildLearningSection, getLearning } from "./learning";
import { getStorage } from "./storage";
import type { Preference, VoiceSample } from "./types";
import { recordAppEvent } from "./analytics";

/**
 * The first five minutes: a new photographer pastes two or three things they
 * wrote, answers at most two taps where those left something unclear, and
 * sees a caption for a made-up shoot in their own voice beside what a
 * generic assistant would write. They say what's off, it is remembered as a
 * habit, and the caption is rewritten at once. A 1 to 5 "sounds like me?"
 * ends it, and approves the voice so real drafts use it.
 *
 * Every step can be skipped; skipping leaves the app exactly as it was.
 * When each step happened is kept (onboarding.json) so the time to a first
 * sample and how many finish can be measured. It holds times and the
 * rating only, never the person's writing.
 */

/** When each step happened, for measuring. ISO times. */
export interface QuickStartState {
  openedAt?: string;
  samplesAt?: string;
  firstSampleAt?: string;
  corrections?: number;
  rating?: number;
  finishedAt?: string;
  skippedAt?: string;
}

export type QuickQuestion = "emoji" | "address";

/** The made-up shoot every first sample is written about. Fictional; nothing here is a real client. */
export const DEMO_SHOOT = `A small backyard wedding for Nora and Eli, about thirty guests.
It rained all morning and cleared twenty minutes before the vows.
Nora wore her grandmother's ring. Eli's brother officiated and forgot his notes, so he spoke from memory.
Dinner was at one long table under string lights. The last dance was to a song Eli's parents danced to at their own wedding.`;

/** What a generic writing assistant tends to produce for the same shoot, for comparison. Written by hand, not generated. */
export const GENERIC_CAPTION =
  "What a magical day! ✨ Nora and Eli's stunning backyard wedding was truly a fairytale come to life. From the breathtaking ceremony to the unforgettable last dance, every moment was pure love. Congratulations to the happy couple! 💕 #weddinginspo #loveislove";

const SAMPLE_SYSTEM = `You write one Instagram caption for a photographer about a shoot, in the photographer's own voice. Use only the facts given. Follow the voice and habits given exactly; where they say nothing, keep it plain. Reply with the caption text only: no quotes, no preamble.`;

const MIN_CHARS = 80;
const key = (creatorId: string) => `${creatorKey(creatorId)}/onboarding.json`;

export async function getQuickStart(creatorId: string): Promise<QuickStartState> {
  return (await getStorage().readJson<QuickStartState>(key(creatorId))) ?? {};
}

async function note(creatorId: string, change: (state: QuickStartState) => void): Promise<QuickStartState> {
  const state = await getQuickStart(creatorId);
  change(state);
  await getStorage().writeJson(key(creatorId), state);
  return state;
}

const now = () => new Date().toISOString();

/** Whether to offer the quick start: not finished or skipped, and nothing taught yet. */
export async function shouldOffer(creatorId: string): Promise<boolean> {
  const [state, voice, learning] = await Promise.all([getQuickStart(creatorId), getBrandVoice(creatorId), getLearning(creatorId)]);
  if (state.finishedAt || state.skippedAt) return false;
  return voice.samples.length === 0 && !voice.approved && learning.preferences.length === 0;
}

const EMOJI = /\p{Extended_Pictographic}/u;
const YOU = /\b(you|your|you're|you two|you guys)\b/i;

/**
 * Which taps to ask after reading the samples: only where they disagree with
 * each other. Two or three samples that all use emojis, or none do, already
 * answer the question.
 */
export function questionsFor(samples: string[]): QuickQuestion[] {
  const mixed = (test: RegExp) => {
    const hits = samples.filter((s) => test.test(s)).length;
    return hits > 0 && hits < samples.length;
  };
  return [...(mixed(EMOJI) ? (["emoji"] as const) : []), ...(mixed(YOU) ? (["address"] as const) : [])];
}

/** The habit each tap answer saves. */
export const ANSWERS: Record<QuickQuestion, Record<string, string>> = {
  emoji: { never: "Never use emojis", some: "Use one or two emojis, the way I do", often: "Use emojis freely, the way I do" },
  address: { couple: "Talk to the couple or client directly, using you", others: "Write about the couple or client for people who might book me" },
};

/** Marks the quick start as opened (for measuring how long it takes). */
export async function openQuickStart(creatorId: string): Promise<QuickStartState> {
  await getCreator(creatorId);
  const before = await getQuickStart(creatorId);
  if (!before.openedAt) await recordAppEvent("qs_open");
  return note(creatorId, (s) => {
    s.openedAt ??= now();
  });
}

/**
 * Saves the pasted samples (added to any already saved) and makes a voice
 * profile from them, unapproved until the person says it sounds like them.
 * An approved profile is never replaced here. Returns the taps to ask.
 */
export async function addSamples(
  creatorId: string,
  textsIn: unknown,
  options: { provider?: AIProvider } = {},
): Promise<{ questions: QuickQuestion[] }> {
  await getCreator(creatorId);
  const texts = (Array.isArray(textsIn) ? textsIn : [])
    .map((t) => (typeof t === "string" ? t.trim() : ""))
    .filter((t) => t.length >= MIN_CHARS);
  if (texts.length < 2) throw badRequest("Paste at least two things you wrote, a few sentences each.", "NOT_ENOUGH_SAMPLES");
  const voice = await getBrandVoice(creatorId);
  const added: VoiceSample[] = texts.map((text) => ({ id: randomUUID(), kind: text.length > 600 ? "blog" : "caption", text }));
  await applyBrandVoicePatch({ samples: [...voice.samples, ...added].slice(-MAX_SAMPLES) }, creatorId);
  if (!voice.approved) await extractProfile({ creatorId, force: true, provider: options.provider });
  await note(creatorId, (s) => {
    s.samplesAt ??= now();
  });
  return { questions: questionsFor(texts) };
}

/** Saves a tap answer as a habit. Unknown answers are ignored. */
export async function answerQuestion(creatorId: string, question: unknown, answer: unknown): Promise<Preference | null> {
  const text = ANSWERS[question as QuickQuestion]?.[answer as string];
  return text ? addPreference(creatorId, text, "all") : null;
}

/** The style the sample is written with: the profile (approved or not yet) and every live habit for captions. */
async function styleFor(creatorId: string): Promise<string> {
  const voice = await getBrandVoice(creatorId);
  const profile = voice.profile ?? (await activeProfile(creatorId));
  const learning = await getLearning(creatorId);
  const held = new Set(learning.preferences.flatMap((p) => (p.status === "active" ? (p.conflictsWith ?? []) : [])));
  const habits = learning.preferences.filter(
    (p) => p.status === "active" && !held.has(p.id) && (p.appliesTo === "all" || p.appliesTo === "carousel"),
  );
  return [profile ? buildVoiceSection(profile, "carousel") : "", buildLearningSection(habits, { project: [], draft: [] })]
    .filter(Boolean)
    .join("\n\n");
}

/** Writes the sample caption for the made-up shoot in this person's voice, beside the generic one. One AI call. */
export async function writeSample(
  creatorId: string,
  options: { provider?: AIProvider } = {},
): Promise<{ caption: string; generic: string }> {
  await getCreator(creatorId);
  const style = await styleFor(creatorId);
  const ai = options.provider ?? (await getProvider());
  const raw = await ai.complete({
    kind: "sample",
    system: SAMPLE_SYSTEM,
    user: `THE SHOOT\n${DEMO_SHOOT}\n\n${style || "No voice yet: write plainly."}`,
    images: [],
  });
  const caption = raw.trim().replace(/^"([\s\S]*)"$/, "$1");
  const before = await getQuickStart(creatorId);
  const state = await note(creatorId, (s) => {
    s.firstSampleAt ??= now();
  });
  // Time to the first sample, for the founder's Insights page: seconds only.
  if (!before.firstSampleAt && state.openedAt && state.firstSampleAt) {
    await recordAppEvent("qs_sample", (Date.parse(state.firstSampleAt) - Date.parse(state.openedAt)) / 1000);
  }
  return { caption, generic: GENERIC_CAPTION };
}

/** "What's off?": remembered as a habit for all writing, then the sample is rewritten with it. */
export async function correctSample(
  creatorId: string,
  textIn: unknown,
  options: { provider?: AIProvider } = {},
): Promise<{ caption: string; generic: string; habit: Preference }> {
  const habit = await addPreference(creatorId, textIn, "all");
  await note(creatorId, (s) => {
    s.corrections = (s.corrections ?? 0) + 1;
  });
  return { ...(await writeSample(creatorId, options)), habit };
}

/** "Sounds like me?" 1 to 5. Approves the voice profile so real drafts use it. */
export async function finishQuickStart(creatorId: string, ratingIn: unknown): Promise<QuickStartState> {
  await getCreator(creatorId);
  const rating = Number(ratingIn);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw badRequest("Pick a number from 1 to 5.");
  const voice = await getBrandVoice(creatorId);
  if (voice.profile && !voice.approved) await applyBrandVoicePatch({ approved: true }, creatorId);
  const before = await getQuickStart(creatorId);
  if (!before.finishedAt) await recordAppEvent("qs_finish", rating);
  return note(creatorId, (s) => {
    s.rating = rating;
    s.finishedAt ??= now();
  });
}

/** "Not now": the card stops showing. Nothing else changes. */
export async function skipQuickStart(creatorId: string): Promise<QuickStartState> {
  const before = await getQuickStart(creatorId);
  if (!before.skippedAt && !before.finishedAt) await recordAppEvent("qs_skip");
  return note(creatorId, (s) => {
    s.skippedAt ??= now();
  });
}
