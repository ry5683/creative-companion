/**
 * What to record, and the names each clip should come back with.
 *
 * Every couple, family and story here is invented. The names were chosen
 * because they are the kind transcription gets wrong: South Asian,
 * Filipino, Mexican, Irish, Nigerian and Vietnamese names, plus wedding
 * terms like mandap and baraat, said in an ordinary American accent.
 *
 * "read" clips are read word for word, so overall accuracy can be scored.
 * "natural" clips are said in your own words; only the names are scored.
 */

export interface Clip {
  id: string;
  style: "read" | "read-with-music" | "natural";
  /** For read clips, the exact words. For natural clips, what to talk about. */
  script: string;
  /** Names and terms that must come back spelled right, once each. */
  terms: string[];
}

export const CLIPS: Clip[] = [
  {
    id: "clip-01",
    style: "read",
    script:
      "Juhi and Aman got married under a mandap covered in marigolds. The baraat came down the street with a dhol player, and Aman's cousins carried him the last few steps.",
    terms: ["Juhi", "Aman", "mandap", "baraat", "dhol"],
  },
  {
    id: "clip-02",
    style: "read",
    script:
      "Maricel's grandmother, her Lola, pinned the veil herself. Joaquín wore a barong his father had worn at his own wedding, and it still fit.",
    terms: ["Maricel", "Lola", "Joaquín", "barong"],
  },
  {
    id: "clip-03",
    style: "read",
    script:
      "Siobhan and Oluwaseun had the ceremony at the Larkspur Boathouse. Oluwaseun's sister Adaeze gave the first toast and made everyone stand up for it.",
    terms: ["Siobhan", "Oluwaseun", "Larkspur Boathouse", "Adaeze"],
  },
  {
    id: "clip-04",
    style: "read",
    script:
      "We culled the whole gallery in Aftershoot, edited in Lightroom, and delivered it through Pic-Time the following week. Ximena asked for the sangeet photos first.",
    terms: ["Aftershoot", "Lightroom", "Pic-Time", "Ximena", "sangeet"],
  },
  {
    id: "clip-05",
    style: "read",
    script:
      "Thanh and Malik met at a climbing gym in Temecula. Malik's mom Noor cried during the vows and then laughed at herself for crying.",
    terms: ["Thanh", "Malik", "Temecula", "Noor"],
  },
  {
    id: "clip-06",
    style: "read",
    script:
      "The mehndi was the night before. Saoirse sat with Juhi for three hours while the artist worked, and they never stopped talking.",
    terms: ["mehndi", "Saoirse", "Juhi"],
  },
  {
    id: "clip-07",
    style: "read-with-music",
    script:
      "During the first dance, Joaquín forgot the steps and Maricel just kept leading. By the end the whole floor was clapping along.",
    terms: ["Joaquín", "Maricel"],
  },
  {
    id: "clip-08",
    style: "read-with-music",
    script:
      "Adaeze grabbed the microphone after dinner and sang to Siobhan in Igbo, and Oluwaseun's aunties joined in from the back.",
    terms: ["Adaeze", "Siobhan", "Igbo", "Oluwaseun"],
  },
  {
    id: "clip-09",
    style: "natural",
    script:
      "In your own words, as if telling a friend: describe Juhi and Aman's baraat arriving at the mandap. Say all three of those words at least once.",
    terms: ["Juhi", "Aman", "baraat", "mandap"],
  },
  {
    id: "clip-10",
    style: "natural",
    script:
      "In your own words: say what you liked about Thanh and Malik's wedding in Temecula, and mention Noor. Pause, say 'um', restart a sentence, the way you really talk.",
    terms: ["Thanh", "Malik", "Temecula", "Noor"],
  },
];

/** Every term, once: what the app would pass as vocabulary, from project details. */
export const VOCABULARY = [...new Set(CLIPS.flatMap((clip) => clip.terms))];
