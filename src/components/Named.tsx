"use client";

import { Fragment, type ReactNode } from "react";
import { eyesSvg } from "@/lib/companion/eyes";
import { hasLashes, useLook, type Pronoun } from "@/lib/look";

/**
 * Names in text (the Tour look): wherever the app's words mention the
 * companion or your tab, the word gets a tiny icon of that one's shape and
 * is written in that one's own color, deepened until it reads at 4.6:1 on
 * the page (--comp-strong, --you-strong; lib/look.ts keeps them current for
 * any color). His icon has his little eyes, with her lashes when she has
 * them, so the two are never confused; your tab's icon stays plain.
 */

const FORMS: Record<Pronoun, string[]> = {
  he: ["he", "him", "his", "himself", "he's", "he'd", "he'll"],
  she: ["she", "her", "hers", "herself", "she's", "she'd", "she'll"],
  they: ["they", "them", "their", "theirs", "themselves", "they're", "they'd", "they'll"],
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The tiny icon: a little glass tab at the shared rest angle (thin lower edge), with his eyes. */
export function NameIcon({ who, lashes = false }: { who: "comp" | "you"; lashes?: boolean }) {
  const eyes = who === "comp" ? eyesSvg("open", 10, 10.5, 3.4, 40, "#191816", 1, 0, lashes) : "";
  return (
    <svg className="cc-name-icon" viewBox="0 0 20 20" aria-hidden dangerouslySetInnerHTML={{ __html: `<rect x="1" y="2.2" width="18" height="17" rx="5.4" class="cc-name-edge"/><rect x="1" y="1" width="18" height="17" rx="5.4" class="cc-name-front"/>${eyes}` }} />
  );
}

/**
 * Writes `text` with every mention of him (his name, and the words for him
 * in the pronoun picked) and of "your tab" marked up. Pass the pronoun,
 * name and lashes while they're being edited; otherwise the saved look is used.
 * `youOnly` marks only "your tab" (for his own lines, where he says "I").
 * `pop` wraps each word for the box's word-by-word entrance.
 */
export function Named({
  text,
  pronoun,
  name,
  lashes,
  youOnly = false,
  pop = false,
  from = 0,
}: {
  text: string;
  pronoun?: Pronoun;
  name?: string;
  lashes?: boolean;
  youOnly?: boolean;
  /** Each word in its own span (.cc-w, --i its place), so his box can pop them in one after another. */
  pop?: boolean;
  /** Where this text's words start counting (a title's words come before its line's). */
  from?: number;
}) {
  const look = useLook();
  const p = pronoun ?? look.pronoun;
  const n = (name ?? look.name).trim();
  const withLashes = lashes ?? hasLashes(look);
  const words = [...FORMS[p], ...FORMS[p].filter((w) => w.includes("'")).map((w) => w.replace("'", "’"))];
  // In his own lines he speaks as "I", so there only "your tab" is marked.
  const parts = [`[Yy]our tab(?:['’]s)?`];
  if (!youOnly) parts.push(`\\b(?:${words.map(escape).join("|")})\\b(?!['’][a-z])`);
  if (n && !youOnly) parts.unshift(`\\b${escape(n)}(?:['’]s)?\\b`);
  const re = new RegExp(parts.join("|"), "gi");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const word = m[0];
    const at = m.index ?? 0;
    // "your tab" is matched case-sensitively on its first letter only; pronouns by whole word.
    const you = /^your tab/i.test(word);
    if (you && !/^[Yy]our tab/.test(word)) continue;
    out.push(text.slice(last, at));
    out.push(
      <span key={at} className="cc-name" data-who={you ? "you" : "comp"}>
        <NameIcon who={you ? "you" : "comp"} lashes={withLashes} />
        {word}
      </span>,
    );
    last = at + word.length;
  }
  out.push(text.slice(last));
  if (!pop) return <Fragment>{out}</Fragment>;
  let i = from;
  const popped: ReactNode[] = [];
  out.forEach((part, n) => {
    if (typeof part !== "string") {
      popped.push(
        <span key={`n${n}`} className="cc-w" style={{ ["--i" as string]: i++ }}>
          {part}
        </span>,
      );
      return;
    }
    part.split(/(\s+)/).forEach((w, k) => {
      if (!w) return;
      popped.push(
        /^\s+$/.test(w) ? (
          w
        ) : (
          <span key={`${n}-${k}`} className="cc-w" style={{ ["--i" as string]: i++ }}>
            {w}
          </span>
        ),
      );
    });
  });
  return <Fragment>{popped}</Fragment>;
}
