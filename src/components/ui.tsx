import Link from "next/link";
import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

const TONES = {
  confirmed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  yours: "bg-sky-50 text-sky-800 border-sky-200",
  ai: "bg-amber-50 text-amber-800 border-amber-200",
  neutral: "bg-surface/70 text-stone-600 border-stone-200",
  approved: "bg-emerald-600 text-white border-emerald-600",
} as const;

export function Badge({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

const VARIANTS = {
  primary: "accent-gradient text-white shadow-sm shadow-violet-500/30 hover:brightness-110 disabled:opacity-50 disabled:shadow-none",
  secondary: "border border-stone-200 bg-surface/80 text-stone-800 hover:bg-surface disabled:text-stone-400",
  quiet: "text-stone-600 hover:bg-surface/60 disabled:text-stone-300",
  yes: "bg-emerald-600 text-white shadow-sm shadow-emerald-600/30 hover:bg-emerald-500 disabled:opacity-50",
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
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed sm:min-h-9";

/** A link that looks like a secondary button. */
export function LinkButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={`${BUTTON_BASE} ${VARIANTS.secondary}`}>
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
}: {
  id?: string;
  step?: number;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="glass scroll-mt-24 rounded-2xl p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-3 text-base font-semibold text-stone-900">
          {step !== undefined && (
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-900 text-xs text-white">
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
  "w-full rounded-xl border border-stone-200 bg-surface/85 px-3 py-2 text-base text-stone-900 sm:text-sm placeholder:text-stone-400 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-200";

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-sm text-stone-600">{children}</p>;
}

/**
 * A text box that grows to fit everything in it, so long drafts can be read
 * in full instead of scrolling inside a small box.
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
    // The box gets taller or shorter when the window width changes.
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [value]);
  return <textarea ref={ref} value={value} className={`${className} resize-y overflow-hidden`} {...props} />;
}
