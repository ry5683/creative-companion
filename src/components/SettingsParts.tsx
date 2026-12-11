import type { ReactNode } from "react";
import { Named } from "./Named";

/**
 * The building blocks of the Settings page, shared by its sections
 * (SettingsView.tsx, AccessibilitySettings.tsx): a card of rows, one row
 * (its name on the left, its controls on the right), and the class names
 * for hints, text boxes, small buttons and color wells.
 */

/** One setting: its name, then its controls and hint. `top` lines the name up with the first line instead of the middle. */
export function Row({ label, children, top = false, guide }: { label: string; children: ReactNode; top?: boolean; guide?: string }) {
  return (
    <div data-guide={guide} data-row="" className={`grid gap-2 border-t border-[var(--line)] py-3 first:border-t-0 sm:grid-cols-[112px_minmax(0,1fr)] sm:gap-3.5 ${top ? "sm:items-start" : "sm:items-center"}`}>
      <span data-row-label="" className={`fs-14.5 font-semibold text-[var(--ink)] ${top ? "sm:pt-[9px]" : ""}`}>{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A card of rows. A section with one card leaves out the title: its tab already names it. */
export function Group({ title, children, note }: { title?: string; children: ReactNode; note?: string }) {
  return (
    <section aria-label={title} className="glass scroll-mt-36 rounded-[20px] px-[18px] pb-1.5 pt-1">
      {title && <h2 className="font-display mb-0.5 mt-3.5 fs-19 font-bold leading-[1.1] text-[var(--ink)]"><Named text={title} /></h2>}
      {note && <p className="m-0 mt-1 fs-13.5 leading-snug text-stone-600"><Named text={note} /></p>}
      <div className={title ? "" : "pt-1"}>{children}</div>
    </section>
  );
}

export const hint = "mt-1.5 fs-13.5 leading-snug text-stone-600";
export const field =
  "w-full max-w-[280px] rounded-[11px] border-[1.5px] border-[var(--field-edge)] bg-[var(--ground)] px-3 py-[9px] text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--ink)] focus:outline-none sm:fs-15";
export const smallBtn = "inline-flex min-h-10 items-center rounded-[10px] border border-stone-200 px-3 text-sm font-medium text-stone-800 hover:bg-stone-100 sm:min-h-8";
/** A color you can change: the square, whose it is, and the color's code. The browser's own picker opens on click. */
export const well =
  "relative inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--ground)] py-1.5 pl-1.5 pr-3 text-sm font-medium text-[var(--ink)] hover:border-[var(--ink-muted)] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--peri)]";
