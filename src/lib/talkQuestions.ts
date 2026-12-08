/**
 * The questions Talk to me asks (in /setup and Teach me), so the companion
 * hears how someone talks. Half are about their work and half are about
 * everyday life: people talk most like themselves about ordinary things.
 * They are asked in this order, alternating, so a person who stops after
 * two has still answered one of each.
 *
 * Safe to import in the browser. The learning itself is in lib/talkVoice.ts.
 */

export interface TalkQuestion {
  id: string;
  /** "shoot" questions are about their work; "everyday" ones are about anything else. */
  about: "shoot" | "everyday";
  text: string;
  /** A nudge shown under the question for anyone stuck. */
  nudge: string;
}

export const TALK_QUESTIONS: readonly TalkQuestion[] = [
  { id: "loved-shoot", about: "shoot", text: "Tell me about a shoot you loved. What happened?", nudge: "Who was there, what surprised you, the moment you knew you had it." },
  { id: "weekend", about: "everyday", text: "What did you get up to last weekend?", nudge: "Anything counts, even doing nothing at all." },
  { id: "your-style", about: "shoot", text: "How would you describe your work to someone you just met?", nudge: "The way you'd say it at a party, not on your website." },
  { id: "meal", about: "everyday", text: "Tell me about a meal or a place you still think about.", nudge: "Where it was, who you were with, why it stuck." },
  { id: "went-wrong", about: "shoot", text: "What's something that went wrong on a shoot, and what did you do?", nudge: "Rain, a dead battery, a late couple. How it turned out." },
  { id: "hour-long", about: "everyday", text: "What could you talk about for an hour without getting bored?", nudge: "A hobby, a show, a place, a person. Tell me why." },
];

/** Answers it takes before there's enough to learn from. */
export const MIN_TALK_ANSWERS = 2;

/** An answer this short says little about how someone talks. */
export const MIN_TALK_CHARS = 20;
