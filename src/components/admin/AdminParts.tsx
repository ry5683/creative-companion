"use client";

import type { ReactNode } from "react";

/**
 * Small pieces the admin board's sections share: a number with what it
 * means, a row of them, and a one-hue bar for "how much" lists. Text always
 * uses the text colors; the bar alone carries the color.
 */

/** One headline number. `tone="warn"` for something that needs a look (a failed payment). */
export function Stat({ label, value, detail, tone }: { label: string; value: ReactNode; detail?: ReactNode; tone?: "warn" }) {
  return (
    <div className="cc-card gap-1.5">
      <p className="m-0 fs-13 font-semibold text-[var(--ink-muted)]">{label}</p>
      <p className={`m-0 font-display fs-30 font-bold leading-none tracking-[-0.03em] tabular-nums ${tone === "warn" ? "text-red-700" : "text-[var(--ink)]"}`}>{value}</p>
      {detail && <p className="m-0 fs-13 leading-snug text-[var(--ink-muted)]">{detail}</p>}
    </div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
}

/**
 * A labeled bar for lists of "how much" (features used, people at each
 * step). One hue, rounded at the far end, the number written beside it, so
 * nothing depends on reading the bar's length alone.
 */
export function BarRow({ label, value, max, note }: { label: string; value: number; max: number; note?: string }) {
  const share = max > 0 && value > 0 ? Math.max(0.015, Math.min(1, value / max)) : 0;
  return (
    <li className="grid gap-1">
      <div className="flex items-baseline justify-between gap-3 fs-13.5">
        <span className="text-[var(--ink)]">{label}</span>
        <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">
          <b className="font-semibold text-[var(--ink)]">{value.toLocaleString("en-US")}</b>
          {note ? ` · ${note}` : ""}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--line)]" aria-hidden>
        <div className="h-full origin-left rounded-full bg-[var(--you)] cc-bar-grow" style={{ width: `${share * 100}%` }} />
      </div>
    </li>
  );
}

/** "12%", or a dash when there's nothing to divide by. */
export const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value * 100)}%`);

/** A note that the section is still to be set up, with what to do. */
export function SetupNote({ children }: { children: ReactNode }) {
  return <p className="m-0 rounded-[14px] border border-dashed border-[var(--line)] p-3 fs-13.5 text-[var(--ink-muted)]">{children}</p>;
}
