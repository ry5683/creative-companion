import Link from "next/link";
import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

const TONES = {
  confirmed: "bg-emerald-100 text-emerald-900 border-emerald-300",
  yours: "bg-sky-100 text-sky-900 border-sky-300",
  ai: "bg-amber-100 text-amber-900 border-amber-300",
  neutral: "bg-stone-100 text-stone-700 border-stone-300",
  approved: "bg-emerald-700 text-white border-emerald-700",
} as const;

export function Badge({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

const VARIANTS = {
  primary: "bg-stone-900 text-white hover:bg-stone-700 disabled:bg-stone-400",
  secondary: "border border-stone-300 bg-white text-stone-800 hover:bg-stone-100 disabled:text-stone-400",
  quiet: "text-stone-600 hover:bg-stone-100 disabled:text-stone-300",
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
  "inline-flex min-h-11 items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed sm:min-h-9";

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
    <section id={id} className="scroll-mt-32 rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-3 text-lg font-semibold text-stone-900">
          {step !== undefined && (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-stone-900 text-sm text-white">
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
  "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-base text-stone-900 sm:text-sm placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200";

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
