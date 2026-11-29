import Link from "next/link";
import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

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

const VARIANTS = {
  primary: "accent-gradient border border-transparent font-semibold hover:brightness-110 disabled:opacity-50",
  secondary: "border border-stone-200 bg-transparent text-stone-900 hover:bg-stone-100 disabled:text-stone-400",
  quiet: "text-stone-600 hover:bg-stone-100 disabled:text-stone-300",
  yes: "accent-gradient border border-transparent font-semibold hover:brightness-110 disabled:opacity-50",
} as const;

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      type="button"
      {...props}
      className={`${BUTTON_BASE} ${VARIANTS[variant]} ${className}`}
    />
  );
}

/**
 * Buttons are at least 44 px tall on phones, a comfortable size for a thumb,
 * and a little smaller where there is a mouse.
 */
const BUTTON_BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition duration-150 ease-settle disabled:cursor-not-allowed sm:min-h-9";

/** A link that looks like a secondary button. */
export function LinkButton({ href, children, transitionTypes }: { href: string; children: ReactNode; transitionTypes?: string[] }) {
  return (
    <Link href={href} transitionTypes={transitionTypes} className={`${BUTTON_BASE} ${VARIANTS.secondary}`}>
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
    <section id={id} data-guide={guide} className="glass scroll-mt-24 rounded-2xl p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-3 text-base font-medium text-stone-900">
          {step !== undefined && (
            <span className="flex h-6 w-6 items-center justify-center rounded-sm border border-stone-300 text-xs text-stone-700">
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
