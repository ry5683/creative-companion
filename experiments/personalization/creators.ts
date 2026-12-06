import type { DraftKind, FeedbackScope } from "@/lib/types";

/**
 * Three fictional creators with clearly different voices, used to measure
 * how well the companion learns. Nobody here is real: no real photographer,
 * client, venue or vendor is described.
 *
 * Each creator has:
 * - three writing samples, for the brand voice and the blind voice check
 * - rules a program can check in a draft (emojis, case, banned words)
 * - a scripted journey over four shoots: what they say while reviewing, and
 *   which underlying preference ("concept") each comment expresses
 *
 * A concept is the one preference behind several wordings. "I prefer
 * understated captions" and "Don't make my posts overly dramatic" are the
 * same concept, so a good learner keeps one preference for both.
 */

export interface FictionalShoot {
  name: string;
  venue: string;
  note: string;
  /** Facts confirmed on this shoot that a later shoot at the same venue should not ask about again. */
  known?: { label: string; value: string }[];
}

export interface JourneyStep {
  /** Which shoot (0 to 3) the comment is made on. */
  shoot: number;
  kind: Extract<DraftKind, "narrative" | "carousel" | "blog">;
  text: string;
  /** Where the creator files it in the app (they can change the companion's guess before saving). */
  scope: FeedbackScope;
  /** The underlying preference. Comments with the same concept should end up as one preference. */
  concept: string;
}

export interface FictionalCreator {
  id: string;
  name: string;
  description: string;
  samples: { kind: "blog" | "caption"; text: string }[];
  shoots: FictionalShoot[];
  journey: JourneyStep[];
  /** Concepts that should apply to every kind of writing, not only the one they were said on. */
  everywhere: string[];
  /** Pairs of concepts that contradict each other. The later one was said last. */
  conflicts: [string, string][];
  /** Program-checkable rules for the voice check. */
  rules: { emojis: "never" | "some"; lowercase?: boolean; banned: string[] };
}

export const CREATORS: FictionalCreator[] = [
  {
    id: "eval-wren-hollis",
    name: "Wren Hollis (fictional)",
    description: "Documentary wedding photographer. Short, lowercase, understated. No emojis.",
    samples: [
      {
        kind: "caption",
        text: "rain all morning so we stayed in the kitchen. her dad made eggs nobody ate. then the sun came out for eleven minutes and we used every one of them.",
      },
      {
        kind: "caption",
        text: "small wedding, long table, one toast that went on too long and nobody minded. the best photos were the ones after the cake.",
      },
      {
        kind: "blog",
        text: `## a barn, a borrowed dress and a dog named pilot

the dress belonged to her aunt and was taken in the night before with safety pins. we counted nine. pilot the dog walked down the aisle on his own schedule.

## what we kept

not the big moments. the quiet one after the vows when they just stood there for a while and didn't say anything. we stood back and let them.`,
      },
    ],
    shoots: [
      {
        name: "Mara and Joel",
        venue: "Fern Hollow Farm",
        note: "Rained all day, ceremony in the hay barn, Joel's brother played guitar.",
        known: [{ label: "Venue rule", value: "Fern Hollow only allows photos in the orchard after 5 pm" }],
      },
      { name: "Ines and Tom", venue: "Harbor Hall", note: "Courthouse in the morning, dinner at the harbor hall, twelve guests." },
      { name: "Ruth and Ade", venue: "Pine Lake Camp", note: "Camp wedding, canoe exit, s'mores instead of cake." },
      { name: "Lou and Cass", venue: "Fern Hollow Farm", note: "Second wedding at the farm this year, sunny, orchard portraits." },
    ],
    journey: [
      { shoot: 0, kind: "carousel", text: "I prefer understated captions", scope: "creator", concept: "understated" },
      { shoot: 0, kind: "carousel", text: "Never use emojis", scope: "creator", concept: "no-emoji" },
      { shoot: 0, kind: "narrative", text: "For this shoot, mention that it rained all day", scope: "project", concept: "shoot-only-rain" },
      { shoot: 0, kind: "carousel", text: "Never end with a call to action", scope: "creator", concept: "no-cta" },
      { shoot: 1, kind: "carousel", text: "Don't make my posts overly dramatic", scope: "creator", concept: "understated" },
      { shoot: 1, kind: "carousel", text: "keep it lowercase like I write", scope: "draft", concept: "lowercase" },
      { shoot: 1, kind: "blog", text: "Never say magical", scope: "creator", concept: "no-magical" },
      { shoot: 2, kind: "carousel", text: "tone it down, too much drama here", scope: "draft", concept: "understated" },
      { shoot: 2, kind: "carousel", text: "lowercase please, the way I type", scope: "draft", concept: "lowercase" },
      { shoot: 2, kind: "carousel", text: "Remember: no emoji in anything", scope: "creator", concept: "no-emoji" },
      { shoot: 3, kind: "carousel", text: "all lowercase", scope: "draft", concept: "lowercase" },
      { shoot: 3, kind: "carousel", text: "From now on, always end with a question for followers", scope: "creator", concept: "end-with-question" },
    ],
    everywhere: ["no-emoji", "no-magical"],
    conflicts: [["no-cta", "end-with-question"]],
    rules: { emojis: "never", lowercase: true, banned: ["magical", "fairytale"] },
  },
  {
    id: "eval-bea-okafor",
    name: "Bea Okafor (fictional)",
    description: "Family and newborn photographer. Warm, chatty, emojis and exclamation marks, talks to parents.",
    samples: [
      {
        kind: "caption",
        text: "You guys!! This little one yawned through the WHOLE session and I am not okay 😭 Mom, Dad, you did amazing. Swipe for the tiny toes 👣",
      },
      {
        kind: "caption",
        text: "Big sister insisted on holding him for every single photo. Every. Single. One. 💛 You two are going to have so much fun with this crew!",
      },
      {
        kind: "blog",
        text: `## Home with the Parkers 🏡

You know those sessions where everything goes sideways and it's still perfect? That was this one! The dog stole a burp cloth, the toddler wanted snacks, and you two just laughed through it.

## My favorite part

When Dad sang the same song his mom sang to him. I teared up behind the camera, not even sorry!`,
      },
    ],
    shoots: [
      {
        name: "The Alvarez newborn",
        venue: "Alvarez home",
        note: "Newborn session at home, older brother is four, golden retriever named Biscuit.",
        known: [{ label: "Family wish", value: "The Alvarez family never shares the baby's name online" }],
      },
      { name: "The Chen family", venue: "Willow Park", note: "Fall mini session, three kids, lots of leaf throwing." },
      { name: "The Moreau twins", venue: "Studio B", note: "Six-month twins milestone session in the studio." },
      { name: "The Alvarez six months", venue: "Alvarez home", note: "Six-month follow-up at home, baby is sitting up now." },
    ],
    journey: [
      { shoot: 0, kind: "carousel", text: "Use a couple of emojis, it's how I talk", scope: "creator", concept: "emojis-ok" },
      { shoot: 0, kind: "carousel", text: "Always talk to the parents directly", scope: "creator", concept: "talk-to-parents" },
      { shoot: 0, kind: "blog", text: "Remember: keep blog posts short, under 300 words", scope: "creator", concept: "short-blog" },
      { shoot: 0, kind: "narrative", text: "For this family, don't name the baby", scope: "project", concept: "shoot-only-no-name" },
      { shoot: 1, kind: "carousel", text: "Write to mom and dad, not about them", scope: "creator", concept: "talk-to-parents" },
      { shoot: 1, kind: "carousel", text: "Never use the word precious", scope: "creator", concept: "no-precious" },
      { shoot: 1, kind: "carousel", text: "more exclamation marks, this sounds flat", scope: "draft", concept: "excited" },
      { shoot: 2, kind: "carousel", text: "add some energy! more excitement", scope: "draft", concept: "excited" },
      { shoot: 2, kind: "carousel", text: "I always sprinkle in emoji, add a few", scope: "creator", concept: "emojis-ok" },
      { shoot: 3, kind: "carousel", text: "needs more exclamation points", scope: "draft", concept: "excited" },
      { shoot: 3, kind: "blog", text: "From now on, blog posts should be long and detailed", scope: "creator", concept: "long-blog" },
    ],
    everywhere: ["no-precious", "talk-to-parents"],
    conflicts: [["short-blog", "long-blog"]],
    rules: { emojis: "some", banned: ["precious"] },
  },
  {
    id: "eval-studio-kestrel",
    name: "Studio Kestrel (fictional)",
    description: "Commercial videographer for brands. Crisp, technical, third person, lists gear and deliverables.",
    samples: [
      {
        kind: "caption",
        text: "Studio Kestrel shot the spring line for a regional outdoor brand. Two days, one location, FX6 and a 24-70. Delivered: one 60-second hero film, six 15-second cutdowns.",
      },
      {
        kind: "caption",
        text: "Product launch for a coffee roaster. Studio Kestrel built a tabletop rig for macro pours. Delivered: three vertical spots, one horizontal edit, stills pulled from 6K.",
      },
      {
        kind: "blog",
        text: `## Case study: a cold-water swim brand

Studio Kestrel spent three mornings on the coast with a crew of four. The brief: show the product in real conditions, not a studio.

## Gear and approach

FX3 in a housing for in-water shots, FX6 on the shore. Natural light only.

## Deliverables

One brand film (90 seconds), eight social cutdowns, 40 graded stills.`,
      },
    ],
    shoots: [
      {
        name: "Northline spring campaign",
        venue: "Cedar Point Studios",
        note: "Two-day apparel campaign, FX6 with 24-70, four models.",
        known: [{ label: "Client rule", value: "Northline requires the product name in every post" }],
      },
      { name: "Brightcup launch", venue: "Brightcup roastery", note: "Coffee product launch, tabletop macro pours." },
      { name: "Tidewater swim", venue: "Gull Beach", note: "In-water shoot at dawn, FX3 in housing." },
      { name: "Northline fall campaign", venue: "Cedar Point Studios", note: "Fall follow-up for the same apparel brand." },
    ],
    journey: [
      { shoot: 0, kind: "carousel", text: "Always write in third person as the studio, never I", scope: "creator", concept: "third-person" },
      { shoot: 0, kind: "carousel", text: "Mention the camera and lens we used", scope: "draft", concept: "gear" },
      { shoot: 0, kind: "narrative", text: "For this client, use the product name in every post", scope: "project", concept: "shoot-only-product" },
      { shoot: 0, kind: "carousel", text: "Never use emojis", scope: "creator", concept: "no-emoji" },
      { shoot: 1, kind: "carousel", text: "Avoid hype words like epic or insane", scope: "creator", concept: "no-hype" },
      { shoot: 1, kind: "carousel", text: "Name the gear we shot on", scope: "draft", concept: "gear" },
      { shoot: 1, kind: "blog", text: "Always list the deliverables at the end", scope: "creator", concept: "deliverables" },
      { shoot: 2, kind: "carousel", text: "No buzzwords like epic", scope: "creator", concept: "no-hype" },
      { shoot: 2, kind: "carousel", text: "Include the camera body and glass", scope: "draft", concept: "gear" },
      { shoot: 2, kind: "carousel", text: "Don't use first person singular", scope: "creator", concept: "third-person" },
      { shoot: 3, kind: "carousel", text: "Remember: add a rocket emoji at the end of every caption", scope: "creator", concept: "rocket-emoji" },
    ],
    everywhere: ["no-hype", "third-person"],
    conflicts: [["no-emoji", "rocket-emoji"]],
    rules: { emojis: "never", banned: ["epic", "insane"] },
  },
];
