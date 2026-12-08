"use client";

import { saveAccess, TEXT_MAX, TEXT_MIN } from "@/lib/access";
import { useAccess } from "@/lib/useAccess";

/**
 * The Text size slider (Settings > Accessibility, and the setup). Every
 * font in the app grows or shrinks with it at once; nothing else moves.
 * Arrow keys step 5%, Home and End jump to the ends.
 */
export function TextSize({ id = "text-size" }: { id?: string }) {
  const { textSize } = useAccess();
  const pct = Math.round(textSize * 100);
  return (
    <div className="grid max-w-[420px] gap-2">
      <div className="flex items-center gap-3">
        <span aria-hidden className="fs-13 font-semibold text-[var(--ink-muted)]">
          A
        </span>
        <input
          id={id}
          type="range"
          min={Math.round(TEXT_MIN * 100)}
          max={Math.round(TEXT_MAX * 100)}
          step={5}
          value={pct}
          aria-label="Text size"
          aria-valuetext={`${pct} percent`}
          onChange={(e) => saveAccess({ textSize: Number(e.target.value) / 100 })}
          className="cc-range min-h-11 flex-1"
        />
        <span aria-hidden className="fs-22 font-semibold leading-none text-[var(--ink-muted)]">
          A
        </span>
        <output htmlFor={id} className="w-12 text-right font-mono fs-13 tabular-nums text-[var(--ink)]">
          {pct}%
        </output>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="m-0 flex-1 fs-14 leading-snug text-[var(--ink)]">This is how big words will be everywhere in the app.</p>
        {pct !== 100 && (
          <button
            type="button"
            onClick={() => saveAccess({ textSize: 1 })}
            className="cc-pop-in inline-flex min-h-10 items-center rounded-[10px] border border-stone-200 px-3 text-sm font-medium text-stone-800 hover:bg-stone-100 sm:min-h-8"
          >
            Back to 100%
          </button>
        )}
      </div>
    </div>
  );
}
