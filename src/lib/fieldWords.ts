/**
 * Putting spoken words into a text box, where the cursor is. Pure, so it can
 * be tested; FieldMic applies the result to the real box.
 *
 * - Words replace whatever is selected, or go in at the cursor.
 * - A space is added on either side only where the words would touch other text.
 * - A one-line box gets one line: line breaks become spaces.
 * - A box with a length limit takes as much as fits.
 */
export function spliceWords(
  value: string,
  start: number,
  end: number,
  words: string,
  options: { maxLength?: number; multiline?: boolean } = {},
): { value: string; caret: number } {
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const before = value.slice(0, from);
  const after = value.slice(to);
  let said = words.trim();
  if (!options.multiline) said = said.replace(/\s*\n\s*/g, " ");
  if (!said) return { value, caret: from };
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after && !/^\s/.test(after) ? " " : "";
  let text = lead + said + trail;
  const max = options.maxLength ?? -1;
  if (max >= 0) text = text.slice(0, Math.max(0, max - before.length - after.length));
  return { value: before + text + after, caret: before.length + text.length };
}

/** The kinds of box the mic perches on: free text you'd say out loud. */
export function speakableField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA") {
    const box = el as HTMLTextAreaElement;
    return !box.readOnly && !box.disabled && !el.closest("[data-cc-plain], .cc-voice-dock");
  }
  if (tag !== "INPUT") return false;
  const input = el as HTMLInputElement;
  // Names, captions, notes and searches: not emails, passwords, numbers or codes.
  const type = (input.getAttribute("type") ?? "text").toLowerCase();
  if (type !== "text" && type !== "search") return false;
  if (input.readOnly || input.disabled) return false;
  if (/one-time-code|email|username|current-password|new-password|tel|cc-/.test(input.autocomplete ?? "")) return false;
  if (input.inputMode === "numeric" || input.inputMode === "decimal" || input.inputMode === "email") return false;
  return !el.closest("[data-cc-plain], .cc-voice-dock");
}
