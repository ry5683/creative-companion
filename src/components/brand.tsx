"use client";

import Link from "next/link";
import { Children, Fragment, cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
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
 * The companion speaking: one or two short sentences beside a small square
 * in its color (the prototype's "why" line).
 * Short lines arrive a word at a time, like someone talking.
 */
export function CompanionLine({ children, className = "" }: { children: ReactNode; className?: string }) {
  const body = wordCount(children) <= SPEAK_MAX_WORDS ? speak(children, { n: 0 }) : children;
  return (
    <p className={`cc-why cc-why-comp w-fit max-w-full !text-[15px] !text-stone-900 ${className}`}>
      <i aria-hidden />
      <span>{body}</span>
    </p>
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
  /** Stands out in his color (the tour, so it's easy to find). */
  accent?: boolean;
  onSelect?: () => void;
  href?: string;
}

/**
 * A ··· button that opens a short menu. Escape or a click elsewhere closes
 * it; arrow keys move between items. `showOpen` holds it open from outside
 * (the guided tour shows what's inside), without moving the keyboard focus.
 */
export function Menu({
  label,
  items,
  trigger,
  header,
  align = "right",
  showOpen = false,
}: {
  label: string;
  items: MenuItem[];
  trigger?: ReactNode;
  header?: ReactNode;
  align?: "left" | "right";
  showOpen?: boolean;
}) {
  const [opened, setOpen] = useState(false);
  const open = opened || showOpen;
  const presence = usePresence(open, 120);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  // Opened by you: the first item takes the focus, and a click elsewhere closes it.
  useEffect(() => {
    if (!opened) return;
    const first = box.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])");
    first?.focus();
    const away = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [opened]);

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
      item.danger ? "text-red-600" : item.accent ? "font-semibold text-stone-900" : "text-stone-900"
    } ${item.accent && !item.disabled ? "bg-[color-mix(in_srgb,var(--comp)_12%,transparent)]" : ""} ${
      item.disabled ? "opacity-50" : "hover:bg-stone-100 focus:bg-stone-100 focus:outline-none"
    }`;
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
          {header}
          {items.map((item, index) => (
            // data-menu-item lets the guided tour point at one item.
            <div key={item.label} data-menu-item={item.label}>
              {/* A separator only ever goes between items, never above the first. */}
              {item.separated && index > 0 && <div className="mx-1.5 my-1 h-px bg-stone-200" role="separator" />}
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
      {item.icon && <span className={item.danger ? "text-red-600" : item.accent ? "text-[var(--comp-strong)]" : "text-stone-500"}>{item.icon}</span>}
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
