"use client";

import { useState } from "react";
import { addMyWord, cleanWord, removeMyWord, useMyWords } from "@/lib/companion/words";

/**
 * Settings: the words the spell checker leaves alone (names, brands,
 * places, slang). Added from a spelling note with "Add to my words", or
 * typed here. Saved straight away, like the website.
 */
export function MyWords({ field, hint, smallBtn }: { field: string; hint: string; smallBtn: string }) {
  // Your words live in this browser: the server draws the row empty.
  const words = useMyWords();
  const [draft, setDraft] = useState("");

  const add = () => {
    for (const w of draft.split(/[,\s]+/)) if (cleanWord(w)) addMyWord(w);
    setDraft("");
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={field}
          value={draft}
          maxLength={80}
          placeholder="A name, brand or place"
          aria-label="Add a word"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className={smallBtn} disabled={!cleanWord(draft)} onClick={add}>
          Add
        </button>
      </div>
      {words.length > 0 && (
        <ul aria-label="Your words" className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {words.map((w) => (
            <li key={w} className="inline-flex items-center gap-1 rounded-full border border-stone-200 py-0.5 pl-2.5 pr-1 text-[13px] text-stone-700">
              {w}
              <button
                type="button"
                aria-label={`Remove ${w}`}
                className="grid h-6 w-6 place-items-center rounded-full text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                onClick={() => removeMyWord(w)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className={hint}>
        {words.length
          ? "He never calls these typos. Tap × to forget one."
          : "Names, brands and places he should never call typos. “Add to my words” on a spelling note puts them here too."}
      </p>
    </div>
  );
}
