"use client";

import Link from "next/link";
import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { learningStage } from "@/lib/learningStage";
import type { Preference, Project } from "@/lib/types";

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
      const delay = counter.n++ * 45;
      return (
        <span key={index} className="cc-word" style={{ animationDelay: `${delay}ms` }}>
          {part}
        </span>
      );
    });
  }
  if (Array.isArray(node)) return node.map((child) => speak(child, counter));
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

/** Where a shoot stands, as steps framed by corners: Photos, Story, Drafts. */
export function FramedSteps({ project }: { project: Project }) {
  const hasMaterial = project.photos.length > 0 || project.notes.some((n) => n.text.trim());
  const storyApproved = !!project.narrative?.approved;
  const approvedDrafts = (["carousel", "blog", "reel"] as const).filter((k) => project[k]?.approved).length;
  const steps: { label: string; state: StepState }[] = [
    { label: "Photos", state: hasMaterial ? "done" : "now" },
    { label: "Story", state: storyApproved ? "done" : hasMaterial ? "now" : "todo" },
    {
      label: storyApproved ? `Drafts · ${approvedDrafts} of 3` : "Drafts",
      state: approvedDrafts === 3 ? "done" : storyApproved ? "now" : "todo",
    },
  ];
  return (
    <ol className="flex flex-wrap gap-3 text-[13px] leading-[18px]" aria-label="Where this shoot is">
      {steps.map((step) => (
        <li
          key={`${step.label}:${step.state}`}
          data-state={step.state}
          aria-current={step.state === "now" ? "step" : undefined}
          className={`cc-framed cc-step px-3 py-1.5 ${step.state === "todo" ? "text-stone-600" : "text-stone-900"} ${step.state === "now" ? "font-medium" : ""} ${step.state === "done" ? "cc-just-framed" : ""}`}
        >
          {step.label}
          <span className="sr-only">{step.state === "done" ? " (done)" : step.state === "now" ? " (now)" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The logo, growing as the companion learns your preferences: the corner
 * pair, then a third corner, then the full frame. Links to what it learned.
 */
export function LearningMark({ preferences, href }: { preferences: Preference[]; href: string }) {
  const stage = learningStage(preferences);
  const on = (level: number) => (stage.level >= level ? "var(--peri)" : "var(--line-strong)");
  return (
    <Link
      href={href}
      className="inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-xs font-medium text-violet-700 hover:bg-stone-100"
      title="What the companion has learned from your feedback"
    >
      <svg viewBox="0 0 44 44" fill="none" strokeWidth={3} strokeLinecap="round" aria-hidden className="h-6 w-6">
        <path d="M8 22V10.5A2.5 2.5 0 0 1 10.5 8H22" stroke="var(--ink)" />
        <path d="M36 22v11.5a2.5 2.5 0 0 1-2.5 2.5H22" stroke="var(--peri)" />
        <path d="M28 8h5.5A2.5 2.5 0 0 1 36 10.5V16" stroke="var(--line-strong)" />
        <path d="M16 36h-5.5A2.5 2.5 0 0 1 8 33.5V28" stroke="var(--line-strong)" />
        {stage.level >= 2 && (
          <path key={`tr${stage.level === 2 ? "-new" : ""}`} className={stage.level === 2 ? "cc-draw" : undefined} d="M28 8h5.5A2.5 2.5 0 0 1 36 10.5V16" stroke={on(2)} pathLength={20} />
        )}
        {stage.level >= 3 && (
          <path key="bl-new" className="cc-draw" d="M16 36h-5.5A2.5 2.5 0 0 1 8 33.5V28" stroke={on(3)} pathLength={20} />
        )}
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
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={`shadow-menu absolute z-30 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-stone-200 bg-surface p-1.5 motion-safe:animate-[cc-menu-in_120ms_var(--ease-settle)_both] ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {items.map((item) => (
            <div key={item.label}>
              {item.separated && <div className="mx-1.5 my-1 h-px bg-stone-200" role="separator" />}
              {item.href ? (
                <Link role="menuitem" href={item.href} className={itemClass(item)} onClick={close}>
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
