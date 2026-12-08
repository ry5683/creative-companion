import { randomUUID } from "node:crypto";
import { creatorOf } from "./creators";
import { badRequest } from "./errors";
import { getLearning, updateLearning } from "./learning";
import { getProject, updateProject } from "./store";
import { voiceConfidence } from "./voiceConfidence";
import type { CreatorLearning, DraftKind, Preference, Project, SaidSample, TalkNotes, ToneId, ToneState } from "./types";

/**
 * Tones the companion offers, and how he learns which ones are you.
 *
 * - At most two offers a shoot, one per draft, for drafts not yet approved.
 * - Yes rewrites the draft that way. After yes on three different shoots it
 *   settles: a preference is added and new drafts are written that way.
 * - Not now rests it for two shoots, then four. Three in a row and it's not
 *   for you, unless your own words drift toward it (asking for it yourself,
 *   twice since, or three times once it was retired): then he offers again
 *   and says why.
 * - Off on the learning page: never offered until you turn it back on.
 *
 * A tone changes only how the words sound, never the facts in them.
 */

export interface Tone {
  id: ToneId;
  name: string;
  /** "Make it ___" on the button. */
  verb: string;
  /** What the rewrite is asked to do. */
  instruction: string;
  /** How well it suits each kind of draft (0 = never offered there). */
  fits: Partial<Record<DraftKind, number>>;
  /** Your own words that lean this way. */
  words: RegExp;
}

export const TONES: Tone[] = [
  {
    id: "punchier",
    name: "Punchier",
    verb: "punchier",
    instruction: "Make it punchier: shorter sentences, a stronger first line, cut the filler. Keep every fact.",
    fits: { carousel: 1, reel: 1, blog: 0.35 },
    words: /\b(punch(y|ier)|snapp(y|ier)|tight(er)?|short(er)?|cut (it )?down|get to the point)\b/i,
  },
  {
    id: "warmer",
    name: "Warmer",
    verb: "warmer",
    instruction: "Make it warmer: more feeling for the people in it, kinder words, a little closer. Keep every fact.",
    fits: { carousel: 0.85, blog: 1, reel: 0.5 },
    words: /\b(warm(er)?|heart(felt)?|tender|kind(er)?|emotional|soft(er)?)\b/i,
  },
  {
    id: "story",
    name: "Story-led",
    verb: "more of a story",
    instruction: "Tell it as a story: start in a moment from the day and let the rest follow from it. Keep every fact and invent nothing.",
    fits: { blog: 1, carousel: 0.6, reel: 0.55 },
    words: /\b(story|stories|narrative|moment|tell it like)\b/i,
  },
  {
    id: "playful",
    name: "Playful",
    verb: "more playful",
    instruction: "Make it more playful: lighter, a touch of humor, still sounding like the photographer. Keep every fact.",
    fits: { reel: 1, carousel: 0.65, blog: 0.3 },
    words: /\b(playful|fun(nier)?|cheeky|light(er|hearted)?|joke|humou?r)\b/i,
  },
  {
    id: "lens",
    name: "Behind the lens",
    verb: "behind the lens",
    instruction: "Write it from behind the lens: what the photographer saw, chose and felt while shooting. Mention gear or light only if it's already in the notes.",
    fits: { blog: 0.9, carousel: 0.7, reel: 0.6 },
    words: /\b(behind the (lens|scenes)|bts|gear|lens|light(ing)?|how i shot|process)\b/i,
  },
  {
    id: "understated",
    name: "Understated",
    verb: "quieter",
    instruction: "Make it understated: calm, simple and confident. No hype, no exclamation marks. Keep every fact.",
    fits: { carousel: 0.7, blog: 0.6, reel: 0.3 },
    words: /\b(understated|quiet(er)?|calm(er)?|subtle|simple|simpler|less (hype|salesy)|tone it down)\b/i,
  },
];

export const toneById = (id: unknown): Tone | undefined => TONES.find((t) => t.id === id);

/** Offers a shoot gets at most. */
const PER_SHOOT = 2;
/** Once he knows your voice (lib/voiceConfidence), one offer a shoot is enough. */
const PER_SHOOT_ONCE_KNOWN = 1;
/** Shoots of yes before a tone settles. */
const SETTLE = 3;
/** Not nows in a row before it's not for you. */
const RETIRE_AFTER = 3;
/** Drafts a tone can be offered on (the story is behind the scenes). */
const OFFERED_ON: DraftKind[] = ["carousel", "blog", "reel"];

const blank = (): ToneState => ({ liked: 0, likedOn: [], passed: 0, streak: 0, restUntil: 0, offered: [] });

/** How many shoots you've reviewed: rests count in shoots, not days. */
export function shootClock(learning: CreatorLearning): number {
  return new Set(learning.events.map((e) => e.projectId).filter(Boolean)).size;
}

/** Words that turn a mention around ("not warmer", "don't make it so playful", "less of a story"). */
const NEGATION = /\b(?:not|no|never|don'?t|doesn'?t|isn'?t|stop|less|without|too|nothing|avoid|instead of)\b(?:\W+\w+){0,3}\W*$/i;

/** Whether your words ask for this tone: a mention that isn't negated just before it. */
export function asksFor(text: string, tone: Tone): boolean {
  const words = new RegExp(tone.words.source, "gi");
  for (const m of text.matchAll(words)) {
    const before = text.slice(Math.max(0, m.index - 40), m.index).split(/[.!?;\n]/).pop() ?? "";
    if (!NEGATION.test(before)) return true;
  }
  return false;
}

/** Times your own words leaned toward a tone since a moment (feedback you typed or said, and Teach me). */
export function driftToward(learning: CreatorLearning, tone: Tone, since?: string): number {
  const after = (at: string) => !since || at > since;
  const fromFeedback = learning.events.filter((e) => e.text && after(e.at) && e.verdict !== "approve" && asksFor(e.text, tone)).length;
  const fromSaid = (learning.said ?? []).filter((s) => after(s.at) && asksFor(s.text, tone)).length;
  return fromFeedback + fromSaid;
}

/**
 * A settled tone only counts while its preference is in use. If you stopped
 * using it or forgot it on the learning page, the tone is treated as retired
 * from that moment: offered again only if your own words lean back toward it.
 */
export function toneNow(learning: CreatorLearning, s: ToneState): ToneState {
  if (!s.settled) return s;
  const linked = learning.preferences.find((p) => p.id === s.settled);
  if (linked && linked.status !== "retired") return s;
  return { ...s, settled: undefined, retired: true, likedOn: [], streak: 0, restUntil: 0, passedAt: linked?.updatedAt ?? s.passedAt };
}

export type ToneStatus = "new" | "liked" | "resting" | "retired" | "off" | "settled";

export interface ToneView {
  id: ToneId;
  name: string;
  status: ToneStatus;
  liked: number;
  passed: number;
  /** Shoots until it may be offered again (resting). */
  restsFor: number;
}

export function toneViews(learning: CreatorLearning): ToneView[] {
  const clock = shootClock(learning);
  return TONES.map((tone) => {
    const s = toneNow(learning, learning.tones?.[tone.id] ?? blank());
    const status: ToneStatus = s.off
      ? "off"
      : s.settled
        ? "settled"
        : s.retired
          ? "retired"
          : s.restUntil > clock
            ? "resting"
            : s.liked
              ? "liked"
              : "new";
    return { id: tone.id, name: tone.name, status, liked: s.liked, passed: s.passed, restsFor: Math.max(0, s.restUntil - clock) };
  });
}

export interface ToneOffer {
  tone: ToneId;
  kind: DraftKind;
  name: string;
  verb: string;
  /** Why now, when it's back early because your own words leaned that way. */
  why?: string;
}

/**
 * Offers he could make on this shoot now, best first, without remembering
 * them. Once he knows the person's voice (`asks` false, lib/voiceConfidence),
 * he makes one a shoot instead of two: each offer needs an answer, and he
 * asks less as he learns.
 */
export function pickTones(learning: CreatorLearning, project: Project, { asks = true }: { asks?: boolean } = {}): ToneOffer[] {
  const clock = shootClock(learning);
  const open = OFFERED_ON.filter((k) => project[k] && !project[k]!.approved);
  const here = TONES.flatMap((tone) =>
    (learning.tones?.[tone.id]?.offered ?? []).filter((o) => o.projectId === project.id).map((o) => ({ tone, ...o })),
  );
  // Made here already and not answered: still on offer while its draft is open.
  const offers: ToneOffer[] = here
    .filter((o) => !o.answer && open.includes(o.kind) && !learning.tones?.[o.tone.id]?.off)
    .map((o) => offer(o.tone, o.kind));
  let room = (asks ? PER_SHOOT : PER_SHOOT_ONCE_KNOWN) - here.length;
  if (room <= 0) return offers;

  const candidates: { tone: Tone; kind: DraftKind; score: number; why?: string }[] = [];
  for (const tone of TONES) {
    const s = toneNow(learning, learning.tones?.[tone.id] ?? blank());
    if (s.off || s.settled || here.some((o) => o.tone.id === tone.id)) continue;
    let why: string | undefined;
    if (s.retired || s.restUntil > clock) {
      // Back early only when your own words lean that way.
      const drift = driftToward(learning, tone, s.passedAt);
      if (drift < (s.retired ? 3 : 2)) continue;
      why = `You've asked for it ${tone.verb} yourself lately, so I thought I'd offer again.`;
    }
    for (const kind of open) {
      const fit = tone.fits[kind] ?? 0;
      // Only where it suits the draft; how you've answered decides the order, not whether.
      if (fit < 0.5) continue;
      // Liked tones come up more; ones passed on, less. Your own words count too.
      const rate = (s.liked + 1) / (s.liked + s.passed + 2);
      const lean = 1 + Math.min(3, driftToward(learning, tone)) * 0.15;
      candidates.push({ tone, kind, score: fit * rate * lean, why });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  // One per draft, counting the drafts already offered something here.
  const kindsUsed = new Set(here.map((o) => o.kind));
  for (const c of candidates) {
    if (room <= 0) break;
    if (kindsUsed.has(c.kind) || offers.some((o) => o.tone === c.tone.id)) continue;
    offers.push(offer(c.tone, c.kind, c.why));
    kindsUsed.add(c.kind);
    room--;
  }
  return offers;
}

function offer(tone: Tone, kind: DraftKind, why?: string): ToneOffer {
  return { tone: tone.id, kind, name: tone.name, verb: tone.verb, ...(why ? { why } : {}) };
}

/** The offers for a shoot, remembered as made (so a reload shows the same ones). */
export async function offerTones(projectId: string): Promise<ToneOffer[]> {
  const project = await getProject(projectId);
  const { asks } = await voiceConfidence(creatorOf(project));
  return updateLearning(creatorOf(project), (learning) => {
    const offers = pickTones(learning, project, { asks });
    learning.tones = learning.tones ?? {};
    for (const o of offers) {
      const s = (learning.tones[o.tone] = learning.tones[o.tone] ?? blank());
      if (!s.offered.some((x) => x.projectId === projectId)) s.offered = [...s.offered, { projectId, kind: o.kind }].slice(-50);
    }
    return offers;
  });
}

const TARGET_WORDS: Partial<Record<DraftKind, string>> = { carousel: "Instagram captions", blog: "blog posts", reel: "TikTok scripts" };

/**
 * Yes or Not now to a tone on this shoot. Yes on a third shoot settles it.
 * Yes also leaves the tone's instruction on that draft, so the page's
 * revision writes it that way. It's the companion's suggestion, not your
 * own words, so it never counts toward habits or your voice drifting; only
 * this (three shoots of yes) settles a tone. Answering the same offer again
 * changes nothing.
 */
export async function answerTone(
  projectId: string,
  toneId: unknown,
  kindIn: unknown,
  answer: unknown,
): Promise<{ project: Project; status: ToneStatus; settled: Preference | null }> {
  const tone = toneById(toneId);
  if (!tone) throw badRequest("Unknown tone.");
  if (answer !== "yes" && answer !== "no") throw badRequest("Answer yes or no.");
  const said: "yes" | "no" = answer;
  const kind = OFFERED_ON.find((k) => k === kindIn);
  if (!kind) throw badRequest("Unknown draft type.");
  const before = await getProject(projectId);
  if (!before[kind]) throw badRequest("Generate this draft first.");
  const result = await updateLearning(creatorOf(before), (learning) => {
    learning.tones = learning.tones ?? {};
    const s = (learning.tones[tone.id] = toneNow(learning, learning.tones[tone.id] ?? blank()));
    const at = new Date().toISOString();
    let settled: Preference | null = null;
    const status = () => toneViews(learning).find((v) => v.id === tone.id)!.status;
    const made = s.offered.find((o) => o.projectId === projectId);
    // Already answered on this shoot: count it once.
    if (made?.answer) return { status: status(), settled, answer: made.answer };
    if (made) Object.assign(made, { answer: said, answeredAt: at });
    else s.offered = [...s.offered, { projectId, kind, answer: said, answeredAt: at }].slice(-50);
    if (said === "yes") {
      s.liked++;
      s.streak = 0;
      s.retired = false;
      s.restUntil = 0;
      if (!s.likedOn.includes(projectId)) s.likedOn.push(projectId);
      if (s.likedOn.length >= SETTLE && !s.settled) {
        // Kinds you said yes to it on: one preference for those, or all writing.
        const kinds = new Set(s.offered.filter((o) => s.likedOn.includes(o.projectId)).map((o) => o.kind));
        const appliesTo = kinds.size === 1 ? [...kinds][0] : "all";
        settled = {
          id: randomUUID(),
          text: tone.instruction.replace(/^Make it /, "Write it "),
          appliesTo,
          origin: "inferred",
          strength: "established",
          status: "active",
          evidence: s.likedOn.map((p) => ({ eventId: "", at, projectId: p, type: "confirmed" as const, text: `Said yes to ${tone.name.toLowerCase()} (${TARGET_WORDS[kind] ?? kind})` })),
          createdAt: at,
          updatedAt: at,
        };
        learning.preferences.push(settled);
        s.settled = settled.id;
      }
    } else {
      s.passed++;
      s.streak++;
      s.passedAt = at;
      if (s.streak >= RETIRE_AFTER) s.retired = true;
      else s.restUntil = shootClock(learning) + (s.streak === 1 ? 2 : 4);
    }
    return { status: status(), settled, answer: said };
  });
  // Goes by the answer on record, so Yes after Not now changes nothing, and a
  // retry adds the instruction only if an earlier try didn't (used or not).
  const project =
    result.answer === "yes"
      ? await updateProject(projectId, (current) => {
          current.instructions = current.instructions ?? [];
          const there = current.instructions.some((i) => i.scope === "draft" && i.kind === kind && i.text === tone.instruction);
          if (!there) {
            current.instructions.push({ id: randomUUID(), scope: "draft", kind, text: tone.instruction, source: "conversation", createdAt: new Date().toISOString() });
          }
        })
      : before;
  return { project, status: result.status, settled: result.settled };
}

/** From the learning page: offer it again, or never. */
export async function setTone(creatorId: string, toneId: unknown, action: unknown): Promise<ToneView[]> {
  const tone = toneById(toneId);
  if (!tone) throw badRequest("Unknown tone.");
  if (action !== "again" && action !== "off") throw badRequest("Say again or off.");
  return updateLearning(creatorId, (learning) => {
    learning.tones = learning.tones ?? {};
    const s = (learning.tones[tone.id] = learning.tones[tone.id] ?? blank());
    if (action === "off") s.off = true;
    else {
      Object.assign(s, toneNow(learning, s));
      s.off = false;
      s.retired = false;
      s.streak = 0;
      s.restUntil = 0;
    }
    return toneViews(learning);
  });
}

/* ---------- Teach me ---------- */

const MAX_SAID = 30;
const MAX_SAID_CHARS = 2000;

/**
 * Rules said straight out ("never use the word stunning", "no exclamation
 * marks", "I like it short"): each settles at once as a preference you asked for.
 */
export function rulesIn(text: string): string[] {
  const out: string[] = [];
  const t = text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  for (const m of t.matchAll(/\b(?:never|don'?t|do not|please don'?t|stop)\s+(?:ever\s+)?(?:use|say|write)\s+(?:the\s+word\s+|the\s+phrase\s+)?"?([a-z][\w' -]{1,30}?)"?(?=[.,!?;\n]|$|\s+(?:again|anymore|please))/gi)) {
    // Exclamation marks, emoji and hashtags ("don't use emoji or hashtags") have their own rules, so no "Never use" copy.
    const what = m[1].trim();
    if (/^(?:(?:exclamation (?:marks?|points?)|emojis?|hashtags?)(?:\s*,\s*|\s+(?:or|and)\s+|$))+$/i.test(what)) {
      if (/exclamation/i.test(what)) out.push("No exclamation marks.");
      if (/emoji/i.test(what)) out.push("No emoji.");
      if (/hashtag/i.test(what)) out.push("No hashtags.");
      continue;
    }
    out.push(`Never use "${what}".`);
  }
  if (/\bno exclamation (?:marks|points)\b|\b(?:never|don'?t) use exclamation/i.test(t)) out.push("No exclamation marks.");
  if (/\bno emoj(?:i|is)\b|\b(?:never|don'?t) use emoj/i.test(t)) out.push("No emoji.");
  if (/\bno hashtags\b|\b(?:never|don'?t) use hashtags/i.test(t)) out.push("No hashtags.");
  const tags = /\b(?:no more than|at most|max(?:imum)?(?: of)?)\s+(\d|one|two|three|four|five)\s+hashtags\b/i.exec(t);
  if (tags) out.push(`At most ${tags[1]} hashtags.`);
  // A wish said the other way round ("don't keep it short") isn't the rule.
  const not = "(?<!\\b(?:don'?t|do not|never|not|no need to|stop)\\s+(?:always\\s+)?)";
  if (new RegExp(`\\bI (?:like|prefer|want) (?:it|them|things|my (?:captions|posts)) (?:short|shorter|brief)\\b|${not}\\bkeep (?:it|them) short\\b`, "i").test(t)) out.push("Keep it short.");
  if (/\bI (?:like|prefer|want) (?:it|them|things) (?:long(?:er)?|detailed)\b/i.test(t)) out.push("Longer, more detailed writing is welcome.");
  return [...new Set(out)];
}

/** "Teach me": what you said or typed is kept as a sample of how you sound, and any rule in it settles at once. */
export async function teachVoice(
  creatorId: string,
  textIn: unknown,
  howIn: unknown,
  questionIn?: unknown,
): Promise<{ said: SaidSample; rules: Preference[] }> {
  const text = typeof textIn === "string" ? textIn.trim().slice(0, MAX_SAID_CHARS) : "";
  if (!text) throw badRequest("Say or type something first.");
  const how = howIn === "said" ? "said" : "typed";
  // The question it answers (Talk to me's questions), so the AI knows what was asked.
  const question = typeof questionIn === "string" ? questionIn.trim().slice(0, 200) : "";
  return updateLearning(creatorId, (learning) => {
    const at = new Date().toISOString();
    const said: SaidSample = { id: randomUUID(), text, at, how, ...(question ? { question } : {}) };
    learning.said = [...(learning.said ?? []), said].slice(-MAX_SAID);
    const rules: Preference[] = [];
    for (const rule of rulesIn(text)) {
      const existing = learning.preferences.find((p) => p.status !== "retired" && p.text.toLowerCase() === rule.toLowerCase());
      if (existing) {
        // Said straight out now: it's yours, for all writing, from here on.
        const changed = existing.origin !== "explicit" || existing.strength !== "established" || existing.appliesTo !== "all";
        existing.origin = "explicit";
        existing.strength = "established";
        existing.status = "active";
        existing.appliesTo = "all";
        existing.evidence.push({ eventId: said.id, at, projectId: "", type: "stated", text });
        existing.updatedAt = at;
        if (changed) rules.push(existing);
        continue;
      }
      const preference: Preference = {
        id: randomUUID(),
        text: rule,
        appliesTo: "all",
        origin: "explicit",
        strength: "established",
        status: "active",
        evidence: [{ eventId: said.id, at, projectId: "", type: "stated", text }],
        createdAt: at,
        updatedAt: at,
      };
      learning.preferences.push(preference);
      rules.push(preference);
    }
    return { said, rules };
  });
}

export async function forgetSaid(creatorId: string, id: string): Promise<void> {
  await updateLearning(creatorId, (learning) => {
    learning.said = (learning.said ?? []).filter((s) => s.id !== id);
  });
}

export async function voiceState(creatorId: string): Promise<{ tones: ToneView[]; said: SaidSample[]; talk: TalkNotes | null }> {
  const learning = await getLearning(creatorId);
  return { tones: toneViews(learning), said: [...(learning.said ?? [])].reverse(), talk: learning.talk ?? null };
}
