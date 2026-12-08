import { getProvider, type AIProvider } from "./ai/provider";
import { findSampleLeaks } from "./brandVoice";
import { badRequest } from "./errors";
import { getLearning, updateLearning } from "./learning";
import { MIN_TALK_ANSWERS, MIN_TALK_CHARS } from "./talkQuestions";
import type { CreatorLearning, SaidSample, TalkNotes, VoiceSample } from "./types";

/**
 * Talk to me: how someone talks, carried into how they write.
 *
 * People answer a few questions out loud (or type, if they can't or would
 * rather not): some about a shoot, some about everyday life. Each answer is
 * kept as a "said" sample (lib/tones teachVoice). Then one AI call reads the
 * answers and writes short notes on how this person talks and how that
 * should sound in a caption or blog post. The notes show in /setup and in
 * Teach me, where the person can edit or remove them, and every draft is
 * written with them (learning.buildSaidSection).
 *
 * Only the words are used here. The recording itself is sent for
 * transcription and dropped (see VoiceNote and /api/transcribe).
 */

/** Answers read for one round of learning: enough to hear someone, small enough to stay quick. */
const MAX_ANSWERS = 12;
const MAX_ANSWER_CHARS = 1200;
const MAX_NOTES = 8;
export const MAX_NOTES_CHARS = 1500;

export const TALK_SYSTEM_PROMPT = `You listen to how a photographer or videographer talks and describe it, so captions and blog posts can be written to sound like them.

You get their answers to a few questions, transcribed from speech (or typed). Some are about their work and some are about everyday life.

Rules you must follow:
1. Describe how they talk, not what they said. Be concrete: word choices they reach for, how long their sentences run, how they start and finish a story, humor, energy, how they describe people, how they show feeling.
2. Then say how that should carry into their writing. Spoken habits that don't belong in writing (um, like, you know, false starts, repeating themselves) are dropped, and say so only if it matters.
3. Ignore transcription mistakes. Never mention the transcription.
4. Never carry a fact over: no names of people, places, venues, brands or pets, and no dates. Where an example needs one, use a bracketed placeholder such as [couple] or [venue].
5. Write to them, as "you" ("You start in the middle of the moment"). Plain, friendly American English.
6. Write 4 to 8 short notes, one per line, each starting with "- ". Under 120 words in all.
7. Reply with the notes only, nothing before or after them.`;

/** Their answers, newest last, each with the question it answered when there was one. */
function answersFrom(learning: CreatorLearning): SaidSample[] {
  return (learning.said ?? []).filter((s) => s.text.trim().length >= MIN_TALK_CHARS).slice(-MAX_ANSWERS);
}

/** The request that asks the AI how this person talks. */
export function buildTalkPrompt(answers: SaidSample[]): string {
  const blocks = answers.map((a, i) => {
    const asked = a.question ? `QUESTION: ${a.question}\n` : "";
    const how = a.how === "said" ? "SAID OUT LOUD" : "TYPED";
    return `ANSWER ${i + 1} (${how})\n${asked}${a.text.trim().slice(0, MAX_ANSWER_CHARS)}`;
  });
  return `${blocks.join("\n\n")}\n\nTASK\nDescribe how this person talks, and how their writing should sound because of it.`;
}

/**
 * Turns the AI's reply into clean notes: one per line, a "- " dropped,
 * at most MAX_NOTES, and any line that carries a name or year from the
 * answers left out (those belong to other shoots, never to new drafts).
 */
export function parseTalkNotes(raw: string, answers: SaidSample[]): string {
  const samples: VoiceSample[] = answers.map((a) => ({ id: a.id, kind: "caption", text: a.text }));
  return raw
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((l) => l.length > 3 && !/^(here are|notes?:)/i.test(l))
    .filter((l) => findSampleLeaks(samples, l).length === 0)
    .slice(0, MAX_NOTES)
    .join("\n")
    .slice(0, MAX_NOTES_CHARS);
}

/**
 * Learns how they talk from everything they've said or typed in Talk to me,
 * and saves it as their talk notes (replacing earlier ones, edits included:
 * the person asked to learn again).
 */
export async function learnFromTalk(creatorId: string, options: { provider?: AIProvider } = {}): Promise<TalkNotes> {
  const answers = answersFrom(await getLearning(creatorId));
  if (answers.length < MIN_TALK_ANSWERS) {
    throw badRequest(`Answer at least ${MIN_TALK_ANSWERS} questions first, a sentence or two each.`, "NOT_ENOUGH_ANSWERS");
  }
  const ai = options.provider ?? (await getProvider());
  const raw = await ai.complete({ kind: "talk", system: TALK_SYSTEM_PROMPT, user: buildTalkPrompt(answers), images: [], effort: "low" });
  const notes = parseTalkNotes(raw, answers);
  if (!notes) throw badRequest("I couldn't make sense of that yet. Try answering one more question.", "AI_UNREADABLE");
  const talk: TalkNotes = { notes, generated: notes, at: new Date().toISOString(), answers: answers.length };
  await updateLearning(creatorId, (learning) => {
    learning.talk = talk;
  });
  return talk;
}

/** The person's own edit of their notes. Empty notes remove them. */
export async function editTalkNotes(creatorId: string, notesIn: unknown): Promise<TalkNotes | null> {
  if (typeof notesIn !== "string") throw badRequest("Send the notes as text.");
  const notes = notesIn
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_NOTES_CHARS);
  return updateLearning(creatorId, (learning) => {
    if (!notes) {
      delete learning.talk;
      return null;
    }
    const before = learning.talk;
    learning.talk = { notes, generated: before?.generated ?? "", at: new Date().toISOString(), answers: before?.answers ?? 0 };
    return learning.talk;
  });
}
