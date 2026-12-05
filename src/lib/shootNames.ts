/** Plain text helpers for naming a new shoot; safe in the browser and on the server. */

const clean = (value: string, max: number): string => value.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** A plain fallback from the note and client, for when Claude can't help (and offline). */
export function namesFromNote(note: string, client: string, declined: string[], month = new Date().toLocaleDateString("en-US", { month: "long" })): string[] {
  const words = (note.match(/[A-Z][a-z]+(?:\s+(?:and|&)\s+[A-Z][a-z]+|\s+[A-Z][a-z]+)*/g) ?? []).filter(
    (w) => !/^(The|A|An|We|I|It|Mention|Make|This|Our|They|She|He|My|Her|His|And|But|So)$/.test(w) && w !== client,
  );
  const out: string[] = [];
  if (words[0]) out.push(words[0] + (client ? ` for ${client}` : ""));
  if (client) out.push(`${client}, ${month}`);
  // The note's first phrase when it's short, otherwise its first words, never ending on "at", "the" and the like.
  const first = note.split(/[.,!?;\n]/)[0].trim().split(/\s+/).filter(Boolean);
  const opening = (first.length <= 5 ? first : first.slice(0, 4))
    .join(" ")
    .replace(/(\s+(?:at|the|a|an|in|on|of|for|and|with|to|from|by|&))+$/i, "");
  if (opening) out.push(opening.charAt(0).toUpperCase() + opening.slice(1));
  out.push(`${month} shoot`);
  return [...new Set(out.map((s) => clean(s, 40)).filter((s) => s && !declined.includes(s)))].slice(0, 3);
}


/** The name a shoot gets when it's left blank: the day it was made. Renamed any time on the shoot page. */
export function dayName(date = new Date()): string {
  return `${date.toLocaleDateString("en-US", { month: "long", day: "numeric" })} shoot`;
}
