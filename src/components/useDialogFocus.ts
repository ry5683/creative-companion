"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps keyboard focus inside a modal while it's open: focus moves into it
 * on open, Tab and Shift+Tab wrap around inside it, and focus goes back to
 * whatever opened it on close.
 */
export function useDialogFocus(open: boolean, box: RefObject<HTMLElement | null>): void {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const items = () => [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null);
    const first = box.current?.querySelector<HTMLElement>("[data-autofocus]") ?? items()[0];
    (first ?? box.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !box.current) return;
      const list = items();
      if (list.length === 0) {
        event.preventDefault();
        box.current.focus();
        return;
      }
      const start = list[0];
      const end = list[list.length - 1];
      const inside = box.current.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === start || !inside)) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && (document.activeElement === end || !inside)) {
        event.preventDefault();
        start.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const back = opener.current;
      if (back?.isConnected) back.focus();
    };
  }, [open, box]);
}
