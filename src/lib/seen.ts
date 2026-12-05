import { cleanNoun } from "./companion/shapes/parts";

/**
 * What is in a photo, as up to three plain nouns ("cat", "coffee cup"), so
 * the companion can react to it on screen. Each is cleaned like a shape name.
 */
export function cleanSeen(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const noun = typeof item === "string" ? cleanNoun(item) : null;
    if (noun && !out.includes(noun)) out.push(noun);
    if (out.length >= 3) break;
  }
  return out;
}
