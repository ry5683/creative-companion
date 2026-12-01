"use client";

import Link from "next/link";
import { Children, Fragment, cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { learningStage } from "@/lib/learningStage";
import { MARK_COMPANION, MARK_YOU } from "./icons";

/** The two corners the learning mark adds, in the companion's line, as it learns. */
const LEARN_TOP = "M35 7A2 2 0 0 1 37 9V16";
const LEARN_BOTTOM = "M16 37H9.5A2.5 2.5 0 0 1 7 34.5V28";
import type { Preference, Project } from "@/lib/types";
import { FORWARD } from "./PageMotion";
import { usePresence } from "./usePresence";

/**
 * The brand's own pieces (see the brand guide): the companion's line, the
 * framed steps of a shoot, the learning mark and the menus.
 */

/** Short lines only: anything longer than this appears at once, never word by word. */
const SPEAK_MAX_WORDS = 24;

/** Wraps each word in a span that fades up, a few hundredths of a second after the last. */
function speak(node: ReactNode, counter: { n: number }): ReactNode {
  if (typeof node === "string") {
    return node.split(/(\s+)/).map((part, index) => {
      if (!part.trim()) return part;
      const delay = counter.n++ * 100;
      return (
        <span key={index} className="cc-word" style={{ animationDelay: `${delay}ms` }}>
          {part}
        </span>
      );
    });
  }
  if (Array.isArray(node)) return node.map((child, index) => <Fragment key={index}>{speak(child, counter)}</Fragment>);
  if (isValidElement<{ children?: ReactNode }>(node) && node.props.children !== undefined) {
    return cloneElement(node as ReactElement<{ children?: ReactNode }>, undefined, speak(node.props.children, counter));
  }
  return node;
}

function wordCount(node: ReactNode): number {
  let count = 0;
  Children.forEach(node, (child) => {
    if (typeof child === "string") count += child.trim() ? child.trim().split(/\s+/).length : 0;
    else if (isValidElement<{ children?: ReactNode }>(child)) count += wordCount(child.props.children);
  });
  return count;
}

/**
 * The companion speaking: one or two short sentences between its corners.
 * Short lines arrive a word at a time, like someone talking.
 */
export function CompanionLine({ children, className = "" }: { children: ReactNode; className?: string }) {
  const body = wordCount(children) <= SPEAK_MAX_WORDS ? speak(children, { n: 0 }) : children;
  return <p className={`cc-framed w-fit max-w-full px-4 py-2.5 text-[15px] leading-[22px] text-stone-900 ${className}`}>{body}</p>;
}

type StepState = "done" | "now" | "todo";

/**
 * Where a shoot stands (design brief: Progress): a thin line through three
 * stops, Photos, Posts written, Approved. When the shoot opens, the line
 * draws forward to the stop it has reached. Done stops are filled, the
 * current one is a ring, later ones are dim.
 */
export function FramedSteps({ project }: { project: Project }) {
  const hasMaterial = project.photos.length > 0 || project.notes.some((n) => n.text.trim());
  // The reel script is optional: it counts once it has been written.
  const written = (["carousel", "blog", "reel"] as const).filter((k) => project[k]);
  const approved = written.filter((k) => project[k]?.approved).length;
  // A social post needs photos; without them only the blog post is expected.
  const total = Math.max(project.photos.length > 0 ? 2 : 1, written.length);
  const steps: { label: string; state: StepState }[] = [
    { label: "Photos", state: hasMaterial ? "done" : "now" },
    { label: "Posts written", state: written.length > 0 ? "done" : hasMaterial ? "now" : "todo" },
    {
      label: "Approved",
      state: written.length > 0 && approved === total ? "done" : written.length > 0 ? "now" : "todo",
    },
  ];
  // How far the line reaches: to the current stop, or all the way when everything is done.
  const reached = steps.findIndex((step) => step.state !== "done");
  const reach = reached === -1 ? 100 : (reached / (steps.length - 1)) * 100;
  return (
    <div className="w-full max-w-md">
      <div aria-hidden className="relative mx-1.5 h-3">
        <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[var(--line-strong)] opacity-60" />
        <span
          key={reach}
          className="cc-progress-line absolute left-0 top-1/2 h-px -translate-y-1/2 bg-[var(--peri)]"
          style={{ width: `${reach}%` }}
        />
        {steps.map((step, index) => (
          <span
            key={step.label}
            className={`absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
              step.state === "done"
                ? "bg-[var(--peri)]"
                : step.state === "now"
                  ? "bg-[var(--ground)] ring-1 ring-[var(--peri)]"
                  : "bg-[var(--line-strong)]"
            }`}
            style={{ left: `${(index / (steps.length - 1)) * 100}%` }}
          />
        ))}
      </div>
      <ol className="mt-2 flex justify-between text-xs tracking-wide" aria-label="Where this shoot is">
        {steps.map((step) => (
          <li
            key={step.label}
            data-state={step.state}
            aria-current={step.state === "now" ? "step" : undefined}
            className={step.state === "now" ? "text-stone-900" : "text-stone-500"}
          >
            {step.label}
            <span className="sr-only">{step.state === "done" ? " (done)" : step.state === "now" ? " (now)" : ""}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The logo, growing as the companion learns your preferences: the corner
 * pair, then a third corner, then the full frame. Links to what it learned.
 */
export function LearningMark({ preferences, href }: { preferences: Preference[]; href: string }) {
  const stage = learningStage(preferences);
  return (
    <Link
      href={href}
      transitionTypes={FORWARD}
      className="inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-xs font-medium text-violet-700 hover:bg-stone-100"
      title="What the companion has learned from your feedback"
    >
      <svg viewBox="0 0 44 44" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-6 w-6">
        <path d={MARK_YOU} stroke="var(--ink)" strokeWidth={6} />
        <path d={MARK_COMPANION} stroke="var(--peri)" strokeWidth={4} />
        <path d={LEARN_TOP} stroke="var(--line-strong)" strokeWidth={4} />
        <path d={LEARN_BOTTOM} stroke="var(--line-strong)" strokeWidth={4} />
        {stage.level >= 2 && <path className="cc-draw" d={LEARN_TOP} stroke="var(--peri)" strokeWidth={4} pathLength={20} />}
        {stage.level >= 3 && <path className="cc-draw" d={LEARN_BOTTOM} stroke="var(--peri)" strokeWidth={4} pathLength={20} />}
      </svg>
      <span>{stage.label}</span>
    </Link>
  );
}

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  /** A value or shortcut shown on the right. */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Draw a separator above this item. */
  separated?: boolean;
  onSelect?: () => void;
  href?: string;
}

/**
 * A ··· button that opens a short menu. Escape or a click elsewhere closes
 * it; arrow keys move between items.
 */
export function Menu({ label, items, trigger, align = "right" }: { label: string; items: MenuItem[]; trigger?: ReactNode; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const presence = usePresence(open, 120);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const first = box.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])");
    first?.focus();
    const away = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled=true])") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? (at + 1) % all.length : (at - 1 + all.length) % all.length;
      all[next]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const itemClass = (item: MenuItem) =>
    `flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm sm:min-h-8 ${
      item.danger ? "text-red-600" : "text-stone-900"
    } ${item.disabled ? "opacity-50" : "hover:bg-stone-100 focus:bg-stone-100 focus:outline-none"}`;
  const close = () => setOpen(false);

  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900 sm:min-h-9 sm:min-w-9 ${
          open ? "bg-stone-100 text-stone-900" : ""
        }`}
      >
        {trigger ?? <MoreIcon />}
      </button>
      {presence.mounted && (
        <div
          id={menuId}
          role={presence.leaving ? undefined : "menu"}
          aria-label={label}
          className={`shadow-menu absolute z-30 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-stone-200 bg-surface p-1.5 ${presence.leaving ? "cc-menu-out pointer-events-none" : "cc-menu-in"} ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {items.map((item) => (
            <div key={item.label}>
              {item.separated && <div className="mx-1.5 my-1 h-px bg-stone-200" role="separator" />}
              {item.href ? (
                <Link role="menuitem" href={item.href} transitionTypes={FORWARD} className={itemClass(item)} onClick={close}>
                  <ItemBody item={item} />
                </Link>
              ) : (
                <button
                  role="menuitem"
                  type="button"
                  aria-disabled={item.disabled || undefined}
                  className={itemClass(item)}
                  onClick={() => {
                    if (item.disabled) return;
                    close();
                    item.onSelect?.();
                  }}
                >
                  <ItemBody item={item} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ItemBody({ item }: { item: MenuItem }) {
  return (
    <>
      {item.icon && <span className={item.danger ? "text-red-600" : "text-stone-500"}>{item.icon}</span>}
      <span className="min-w-0 flex-1">{item.label}</span>
      {item.hint && <span className="font-mono text-[11px] text-stone-500">{item.hint}</span>}
    </>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className="h-5 w-5">
      <path d="M6 12h.01M12 12h.01M18 12h.01" />
    </svg>
  );
}

/**
 * Something that opens and closes in place: it unfolds when opened and folds
 * away when closed. Already open when the page loads, it simply shows.
 */
export function Collapsible({ open, children }: { open: boolean; children: ReactNode }) {
  const presence = usePresence(open, 400);
  const [quiet, setQuiet] = useState(open);
  if (!open && quiet) setQuiet(false);
  if (!presence.mounted) return null;
  return (
    <div className={presence.leaving ? "cc-fold" : quiet ? undefined : "cc-unfold"} aria-hidden={presence.leaving || undefined}>
      <div>{children}</div>
    </div>
  );
}

/** A labelled section that unfolds and folds when you tap its label. */
export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 text-sm text-stone-700">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-8 items-center gap-1.5 text-left font-medium text-stone-700 hover:text-stone-900 sm:min-h-0"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          className={`h-4 w-4 transition-transform duration-500 ${open ? "rotate-90" : ""}`}
          style={{ transitionTimingFunction: "var(--ease-move)" }}
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
        {label}
      </button>
      <Collapsible open={open}>{children}</Collapsible>
    </div>
  );
}
