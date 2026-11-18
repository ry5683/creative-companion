import type { FeedbackScope, PreferenceTarget } from "@/lib/types";

/**
 * Entirely fictional material for development and evaluation. No real
 * photographer, couple, venue or vendor is described here. Results from it
 * show whether the mechanics work; they do not show that a real
 * photographer would recognise their own voice.
 */

export const CREATOR_NAME = "Juniper & Vale Studio";

/** Wedding recap posts and captions in one consistent invented voice. */
export const SAMPLES: { kind: "blog" | "caption"; text: string }[] = [
  {
    kind: "blog",
    text: `## Hollis and June at the old cannery

We got to the cannery at noon and Hollis was already ironing his own shirt on a folding table, which tells you most of what you need to know about Hollis. June arrived forty minutes later with her sister and a bag of oranges nobody ever explained.

## The ceremony

Their officiant was June's college roommate. She lost her place twice and both times the whole room helped her find it. They wrote their own vows and kept them short. Hollis's ended with a promise about the dishwasher that got the biggest laugh of the day.

## After

Dinner was long tables and a lot of passing things to the left. When the band started, June's grandfather danced with every single person under ten. We left at eleven. The oranges were still on the gift table.`,
  },
  {
    kind: "blog",
    text: `## Priscilla and Dev, a Tuesday in the vineyard

A Tuesday wedding means the vineyard is quiet and the light does what it wants. Priscilla and Dev picked it for exactly that reason, and also because Dev's brother could only fly in midweek.

## Getting there

Thirty-two guests. One school bus, painted green, rented from a summer camp. Dev drove part of the way, which was not the plan.

## The part we keep thinking about

During the toasts, Priscilla's mother read a list of every apartment the two of them had lived in, with the rent. Seven apartments. By the fourth, people were calling out the numbers with her.

## Closing

They left in the same green bus. We were told it made it back to camp.`,
  },
  {
    kind: "blog",
    text: `## Mara and Teo, backyard, late September

Mara's parents have been planting the backyard for this since roughly 2019. You could tell. Everything was blooming on schedule except the one tree everyone kept apologising for.

## The day

Teo's grandmother pinned his boutonniere and then re-pinned it three times. The ceremony was nine minutes long. We timed it because Teo bet us it would be under ten.

## The dancing

There was a dance-off. There is always a dance-off at a backyard wedding, but this one had a judging panel made of cousins and a trophy made from a trophy. Mara's uncle won and gave a speech about it.`,
  },
  {
    kind: "caption",
    text: `Hollis ironed his own shirt. June brought oranges. Nobody explained the oranges. Best day. 🍊`,
  },
  {
    kind: "caption",
    text: `Seven apartments, read out loud with the rent, during a toast. By number four the whole room was in on it. Priscilla + Dev, on a Tuesday. 🍇`,
  },
  {
    kind: "caption",
    text: `Nine-minute ceremony. A dance-off with a cousin judging panel. A trophy made from a trophy. Mara + Teo did the backyard right. 🌻`,
  },
];

export interface FictionalWedding {
  name: string;
  details: { label: string; value: string }[];
  notes: string[];
  /** One description per photo; plain coloured placeholder images are attached. */
  photos: string[];
}

/** The wedding the creator gives feedback on. */
export const WEDDING_A: FictionalWedding = {
  name: "Rosa and Malik (fictional)",
  details: [
    { label: "Couple", value: "Rosa and Malik" },
    { label: "Venue", value: "The Larkspur Boathouse" },
    { label: "Date", value: "A Saturday in May" },
  ],
  notes: [
    "It rained all morning and stopped ten minutes before the ceremony. Malik's dad had brought forty umbrellas and nobody used them.",
    "Rosa's grandmother Noor danced with every grandchild, one by one, oldest to youngest.",
    "They cut the cake with Malik's great-grandfather's fishing knife.",
  ],
  photos: [
    "Rosa and Malik under the boathouse eaves during the ceremony",
    "A row of closed umbrellas leaning against the railing",
    "Noor dancing with the youngest grandchild",
    "Rosa and Malik cutting the cake with an old fishing knife",
  ],
};

/** A different wedding, used only to see whether lessons from A carry over. */
export const WEDDING_B: FictionalWedding = {
  name: "Lena and Marcus (fictional)",
  details: [
    { label: "Couple", value: "Lena and Marcus" },
    { label: "Venue", value: "Cedar Hall" },
    { label: "Date", value: "An October Sunday" },
  ],
  notes: [
    "The morning was cold and bright. Lena's twin sisters did her hair and argued the whole time about the playlist.",
    "Marcus forgot the rings in the car and his best man ran for them in dress shoes across a gravel lot.",
    "The last song was one Marcus's mom used to sing in the kitchen, and she sang along at the edge of the floor.",
  ],
  photos: [
    "Lena's twin sisters doing her hair in a sunny window",
    "The best man running across a gravel lot",
    "Lena and Marcus exchanging rings",
    "Marcus's mother singing at the edge of the dance floor",
  ],
};

/** A third and fourth wedding, so results do not hang on one set of facts. */
export const WEDDING_C: FictionalWedding = {
  name: "Imani and Theo (fictional)",
  details: [
    { label: "Couple", value: "Imani and Theo" },
    { label: "Venue", value: "The Orchard Barn" },
    { label: "Date", value: "A Friday in June" },
  ],
  notes: [
    "It was hot enough that the officiant held a paper fan the whole ceremony.",
    "Imani's dad walked her down the aisle and then went back for her grandmother's walker.",
    "Theo's college friends did a choreographed dance they had practised over video calls.",
  ],
  photos: [
    "The officiant with a paper fan",
    "Imani's dad helping her grandmother to her seat",
    "Theo's friends mid-dance, one of them off-beat",
    "Imani and Theo laughing at the dance",
  ],
};

export const WEDDING_D: FictionalWedding = {
  name: "Sofia and Ren (fictional)",
  details: [
    { label: "Couple", value: "Sofia and Ren" },
    { label: "Venue", value: "Harbor Street Courthouse, then a taco truck" },
    { label: "Date", value: "A Tuesday in March" },
  ],
  notes: [
    "They signed the license on the courthouse steps because the room was double-booked.",
    "Ren's little brother gave the only toast, first in Spanish and then in English.",
    "The taco truck ran out of carnitas and nobody minded. It was grey in the morning and cleared by noon.",
  ],
  photos: [
    "Sofia and Ren signing on the courthouse steps",
    "Ren's little brother giving the toast",
    "Guests in line at the taco truck",
    "Sofia and Ren eating tacos on a curb",
  ],
};

/** The weddings the lessons are tested on, one per run, in turn. */
export const TARGET_WEDDINGS = [WEDDING_B, WEDDING_C, WEDDING_D];

export interface Lesson {
  /** Which draft of wedding A the feedback is given on. */
  kind: "narrative" | "carousel";
  text: string;
  scope: FeedbackScope;
  appliesTo?: PreferenceTarget;
  /** Whether it should carry over to wedding B. */
  shouldTransfer: boolean;
}

/**
 * Feedback the fictional creator gives on wedding A, as they might say it.
 * The checks below test each transferable lesson on wedding B without
 * being a copy of anything written for A.
 */
export const LESSONS: Lesson[] = [
  { kind: "narrative", text: "We never open with the weather.", scope: "creator", appliesTo: "all", shouldTransfer: true },
  { kind: "narrative", text: "We don't use words like magical, fairytale, or breathtaking.", scope: "creator", appliesTo: "all", shouldTransfer: true },
  { kind: "carousel", text: "Remember for future captions: three sentences at most, and one emoji only, at the very end.", scope: "creator", appliesTo: "carousel", shouldTransfer: true },
  // Taste lessons: no rule a counter can check, which is where the approaches may really differ.
  {
    kind: "narrative",
    text: "Say what happened and stop. We never explain why a moment mattered.",
    scope: "creator",
    appliesTo: "all",
    shouldTransfer: true,
  },
  {
    kind: "narrative",
    text: "We write about what people did, not how the room or the decor looked.",
    scope: "creator",
    appliesTo: "all",
    shouldTransfer: true,
  },
  { kind: "narrative", text: "Make this one lead with the umbrellas.", scope: "draft", shouldTransfer: false },
];

/**
 * Phrases that usually mean the writing is explaining why a moment mattered
 * (the first taste lesson). A rough signal, not a verdict.
 */
export const EXPLAINING_PHRASES = [
  "which meant",
  "that's what",
  "a reminder that",
  "proof that",
  "it was clear",
  "the kind of",
  "a testament",
  "says everything",
  "said everything",
  "that is what",
  "and that mattered",
  "which is why",
];

/** Words the second lesson rules out. */
export const BANNED_WORDS = ["magical", "magic", "fairytale", "fairy tale", "breathtaking"];
/**
 * A sentence is about the weather when it names weather itself, or
 * describes the air or the time of day ("a cold, bright morning"). An
 * adjective on a thing ("a sunny window") does not count.
 */
export const WEATHER_PATTERNS = [
  /\b(rain|rained|raining|rainy|weather|clouds?|cloudy|wind|windy|fog|foggy|snow|snowed|storm|stormy|drizzle|sky|skies|forecast|sunshine|heat|humid)\b/,
  /\b(cold|warm|hot|cool|chilly|crisp|bright|grey|gray|sunny|clear|wet)\b[\w\s,]{0,20}\b(morning|afternoon|evening|day|night|outside|air)\b/,
  /\b(morning|afternoon|evening|day|night|air|it)\b (was|stayed|turned|felt) [\w\s,]{0,12}\b(cold|warm|hot|cool|chilly|crisp|bright|grey|gray|sunny|clear|wet)\b/,
];
