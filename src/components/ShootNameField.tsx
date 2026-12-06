"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * The shoot's name at the top of its page, editable in place. It wraps onto
 * a second line when the name is long, instead of being cut off mid-word
 * (a one-line <input> did that on phones). It is still one line of text:
 * Enter finishes editing, and line breaks pasted in become spaces.
 */
export function ShootNameField({
  value,
  onChange,
  fieldRef,
  className,
}: {
  value: string;
  onChange: (name: string) => void;
  /** Lets "Rename shoot" in the menu put the cursor here. */
  fieldRef: RefObject<HTMLTextAreaElement | null>;
  className?: string;
}) {
  // Grow or shrink to fit the name: on each change and when the window is resized.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    const fit = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(field);
    return () => watch.disconnect();
  }, [value, fieldRef]);

  return (
    <textarea
      ref={fieldRef}
      rows={1}
      className={`block resize-none overflow-hidden ${className ?? ""}`}
      value={value}
      maxLength={120}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n+\s*/g, " "))}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
