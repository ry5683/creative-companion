import Link from "next/link";
import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

/**
 * Small building blocks shared by every screen: badges, buttons, cards, hints,
 * a text box that grows as you type, and a segmented switch.
 */

const TONES = {
  confirmed: "bg-violet-50 text-violet-700 border-violet-200",
  yours: "bg-stone-100 text-stone-800 border-stone-200",
  ai: "bg-surface text-violet-700 border-violet-300 border-dashed",
  neutral: "bg-surface text-stone-600 border-stone-200",
  approved: "accent-gradient border-transparent",
} as const;

export function Badge({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

/*
 * The prototype's buttons (.cc-b in globals.css): primary and yes are the
 * lit companion color, secondary an ink outline, quiet has no outline.
 * Size "lg" is the page's main action (46 px, with the small square); the
 * default is the compact one (36 px).
 */
const VARIANTS = {
  primary: "cc-b-go",
  secondary: "",
  quiet: "cc-b-ghost",
  yes: "cc-b-go",
} as const;

export function buttonClass(variant: keyof typeof VARIANTS = "secondary", size: "sm" | "lg" = "sm") {
  return `cc-b ${size === "sm" ? "cc-b-sm" : ""} ${VARIANTS[variant]}`;
}

export function Button({
  variant = "secondary",
  size = "sm",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS; size?: "sm" | "lg" }) {
  return <button type="button" {...props} className={`${buttonClass(variant, size)} ${className}`} />;
}

/** A link that looks like a secondary button. */
export function LinkButton({
  href,
  children,
  transitionTypes,
  variant = "secondary",
  size = "sm",
}: {
  href: string;
  children: ReactNode;
  transitionTypes?: string[];
  variant?: keyof typeof VARIANTS;
  size?: "sm" | "lg";
}) {
  return (
    <Link href={href} transitionTypes={transitionTypes} className={buttonClass(variant, size)}>
      {children}
    </Link>
  );
}

export function Card({
  id,
  step,
  title,
  aside,
  children,
  guide,
}: {
  /** A name the walkthrough uses to point at this card. */
  guide?: string;
  id?: string;
  step?: number;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} data-guide={guide} className="cc-card scroll-mt-24 !block">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 flex items-center gap-3 font-display text-[17px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
          {step !== undefined && (
            <span className="grid h-7 w-7 place-items-center rounded-[9px] bg-[var(--raised)] font-mono text-xs font-semibold text-[var(--ink)]">
              {step}
            </span>
          )}
          {title}
        </h2>
        <div className="flex flex-wrap items-center gap-2">{aside}</div>
      </div>
      {children}
    </section>
  );
}

export const inputClass =
  "recessed w-full rounded-md border border-stone-300 px-3 py-2 text-base text-stone-900 sm:text-sm placeholder:text-stone-500 focus:border-violet-600";

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-sm text-stone-600">{children}</p>;
}

/**
 * A text box that grows to fit everything in it, so the story and long
 * drafts are read in full, never scrolled inside a small box.
 */
export function GrowingTextarea({
  className = "",
  value,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const fit = () => {
      box.style.height = "auto";
      box.style.height = `${box.scrollHeight + 2}px`;
    };
    fit();
    // Re-measure whenever the text could wrap differently: when the box gets
    // wider or narrower (window, panel, a sheet opening) and once the app's
    // font has loaded, so the last lines are never cut off.
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth !== width) {
        width = box.clientWidth;
        fit();
      }
    });
    observer.observe(box);
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) fit();
    });
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [value]);
  return <textarea ref={ref} value={value} className={`${className} resize-y overflow-hidden`} {...props} />;
}

/** A segmented choice (the prototype's .seg): the chosen option is ink. */
export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
  small = false,
  className = "",
  disabled = [],
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label: string;
  small?: boolean;
  className?: string;
  /** Choices that can't be picked right now: shown grayed out. Say why next to the control. */
  disabled?: readonly T[];
}) {
  return (
    <div role="group" aria-label={label} className={`cc-seg max-w-full ${className}`}>
      {options.map(([k, text]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          disabled={disabled.includes(k)}
          onClick={() => onChange(k)}
          className={`max-w-[16rem] truncate transition-colors disabled:cursor-not-allowed disabled:text-[var(--ink-muted)] ${small ? "!px-2.5 !py-1.5 !text-[13px]" : ""} ${value === k ? "" : "enabled:hover:bg-stone-100"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
