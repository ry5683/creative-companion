"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { backToBar, drain, DRAIN_TOTAL_MS, inside, leaveBar, pageLayer, splash } from "@/lib/companion/boxSplash";
import { companionHold, prefersReducedMotion } from "@/lib/companion/store";
import type { Visit } from "@/lib/companion/visit";
import { speakableField, spliceWords } from "@/lib/fieldWords";
import { RecordingNotice } from "./RecordingNotice";
import { useSpeakInto } from "./useSpeakInto";

/**
 * Your square comes to the box you're typing in.
 *
 * Tap any box you'd fill with words (a caption, a note, a name, a search)
 * and your square pops out of the voice bar and pops in right where your
 * finger landed. Its color washes from there to the box's edges and becomes
 * the box's border (lib/companion/boxSplash.ts draws the pops and the wash).
 * A mic sits inside the box at its end: tap it, or press Alt+M, to say it
 * instead. The border swells with your voice while it listens, brightens a
 * little with each key you type, and the words go in where your cursor was.
 * Leave the box and the border drains into the mic, the mic pops, and your
 * square pops back into the bar.
 *
 * The box itself is never replaced: typing, pasting, autofill, spell check
 * and screen readers work exactly as before, and it's usable the moment you
 * tap it. Its own border changes color (no second outline), and the mic is
 * painted by the box itself (a background picture at its end, see micArt),
 * so it shows the instant you tap and moves with the box exactly, even while
 * iPhone's keyboard pans the page. A see-through button over that spot takes
 * the tap and keyboard focus. With Less motion nothing
 * pops or washes: the border just takes your color.
 *
 * Boxes for emails, passwords, codes and numbers are left alone (see
 * speakableField), as is anything inside [data-cc-plain].
 */

/** The mic inside the box's end, in px. */
const SIZE = 30;
/** How far in from the box's edges it sits. */
const INSET = 6;
/** The room kept clear for it at the box's end, so typed words never run under it. */
const ROOM = SIZE + INSET * 2;
/** A tap counts as the one that opened the box if focus follows within this, in ms. */
const TAP_MS = 800;
/** The hold name used for his listening and thinking while you talk into a box. */
const HOLD = "speak-into";

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Where the mic goes inside `box`: at its end, centered on a one-line box, near the top of a tall one. */
function micSpot(r: DOMRect): { x: number; y: number; size: number } {
  const size = Math.max(20, Math.min(SIZE, r.height - INSET * 2));
  const x = r.right - size - INSET;
  const y = r.height <= 56 ? r.top + (r.height - size) / 2 : r.top + INSET;
  return { x, y, size };
}

/** Reads a color token from the page (your square's color, the raised surface, ...). */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * The mic the box paints at its end: a small chip edged in your color, solid
 * while it listens. A data URL, since a picture can't read the page's colors.
 */
function micArt(listening: boolean): string {
  const you = token("--you") || "#F28C38";
  const chip = listening ? you : token("--raised") || "#24231f";
  const ink = listening ? token("--on-you") || "#191816" : you;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30">` +
    `<rect x=".75" y=".75" width="28.5" height="28.5" rx="9" fill="${chip}" stroke="${you}" stroke-width="1.5"/>` +
    `<g fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round">` +
    `<rect x="12" y="7" width="6" height="10" rx="3"/><path d="M9.5 14.5a5.5 5.5 0 0 0 11 0M15 20v3"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** True if nothing (a top bar, a dialog) covers `point` above `box`. */
function uncovered(box: Element, button: Element, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === button || button.contains(el)) continue;
    return el === box || box.contains(el);
  }
  return false;
}

export function FieldMic() {
  const [field, setField] = useState<Field | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const perch = useRef<Visit | null>(null);
  const fieldRef = useRef<Field | null>(null);
  const caret = useRef<{ start: number; end: number } | null>(null);
  /** The last tap anywhere, so the wash can start where your finger landed. */
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);

  const speak = useSpeakInto({
    spot: button,
    perch,
    provider,
    onWords: ({ text }) => {
      const box = fieldRef.current;
      if (!box || !box.isConnected) return;
      const at = caret.current ?? { start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
      const next = spliceWords(box.value, at.start, at.end, text, {
        maxLength: box.maxLength,
        multiline: box.tagName === "TEXTAREA",
      });
      // Set through the browser's own setter, so React and every other listener sees an ordinary edit.
      const proto = box.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(box, next.value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      if (document.activeElement === box) box.setSelectionRange(next.caret, next.caret);
      caret.current = { start: next.caret, end: next.caret };
    },
  });
  const busy = speak.stage === "starting" || speak.stage === "listening" || speak.stage === "writing";
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy || speak.stage === "notice";
  }, [busy, speak.stage]);

  // Which box you're in. Leaving it lets go, unless it's still listening there.
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      lastTap.current = { x: event.clientX, y: event.clientY, at: performance.now() };
    };
    const onIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (target === button.current) return;
      if (speakableField(target)) {
        if (busyRef.current && target !== fieldRef.current) return;
        const rect = target.getBoundingClientRect();
        if (rect.width < 120) return;
        fieldRef.current = target;
        caret.current = null;
        setField(target);
      } else if (!busyRef.current) {
        fieldRef.current = null;
        setField(null);
      }
    };
    const onOut = () =>
      requestAnimationFrame(() => {
        const now = document.activeElement;
        if (busyRef.current || now === button.current || now === fieldRef.current) return;
        if (speakableField(now)) return; // onIn has it.
        fieldRef.current = null;
        setField(null);
      });
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);

  // Done listening and you've moved on: let go now.
  useEffect(() => {
    if (busy || speak.stage === "notice" || !field) return;
    if (document.activeElement !== field && document.activeElement !== button.current) {
      fieldRef.current = null;
      setField(null);
    }
  }, [busy, speak.stage, field]);

  // Where the transcriber is, once (it decides whether the one-time notice shows).
  useEffect(() => {
    if (!field || provider) return;
    api<{ transcription: string }>("/api/status")
      .then((status) => setProvider(status.transcription))
      .catch(() => setProvider("unknown"));
  }, [field, provider]);

  // The box's border takes your color, and swells with your voice while it listens.
  useEffect(() => {
    if (!field) return;
    field.setAttribute("data-cc-box", busy ? "listening" : "");
    if (!busy) field.style.removeProperty("--cc-voice");
  }, [field, busy]);
  // The box paints the mic at its end, right away; solid while it listens.
  const listening = speak.stage === "listening" || speak.stage === "starting";
  useEffect(() => {
    if (!field) return;
    field.style.setProperty("--cc-mic", micArt(listening));
    field.style.setProperty("--cc-mic-size", `${micSpot(field.getBoundingClientRect()).size}px`);
  }, [field, listening]);
  // Tapping the painted mic works even if the see-through button isn't exactly over it.
  const tapRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!field) return;
    const onDown = (event: Event) => {
      if (!(event instanceof PointerEvent)) return;
      const spot = micSpot(field.getBoundingClientRect());
      if (event.clientX < spot.x - INSET || event.clientY < spot.y - INSET || event.clientY > spot.y + spot.size + INSET) return;
      event.preventDefault();
      tapRef.current();
    };
    field.addEventListener("pointerdown", onDown);
    return () => field.removeEventListener("pointerdown", onDown);
  }, [field]);
  // Room at the box's end for the mic; on the way out the border fades back to the box's own.
  useEffect(() => {
    const box = fieldRef.current;
    if (!field || !box) return;
    const own = box.style.paddingInlineEnd;
    if (parseFloat(getComputedStyle(box).paddingInlineEnd) < ROOM) box.style.paddingInlineEnd = `${ROOM}px`;
    return () => {
      box.style.paddingInlineEnd = own;
      box.style.removeProperty("--cc-voice");
      box.style.removeProperty("--cc-mic");
      box.style.removeProperty("--cc-mic-size");
      box.style.removeProperty("--cc-mic-delay");
      box.setAttribute("data-cc-box", "leaving");
      setTimeout(() => {
        if (box.getAttribute("data-cc-box") === "leaving") box.removeAttribute("data-cc-box");
      }, 320);
    };
  }, [field]);
  // Each key you type brightens the border a little.
  useEffect(() => {
    if (!field || prefersReducedMotion()) return;
    const onInput = () =>
      field.animate([{ "--cc-ring": "0px" }, { "--cc-ring": "3px" }, { "--cc-ring": "0px" }], { duration: 240, easing: "ease-out" });
    field.addEventListener("input", onInput);
    return () => field.removeEventListener("input", onInput);
  }, [field]);

  // Talking into the box: he listens and thinks wherever he is; the border carries your voice.
  useEffect(() => {
    perch.current = field
      ? {
          setLevel: (level) => field.style.setProperty("--cc-voice", Math.max(0, Math.min(1, level)).toFixed(2)),
          think: (on) => companionHold(HOLD, on ? "think" : "listen"),
          listen: (on) => {
            companionHold(HOLD, on ? "listen" : null);
            if (!on) field.style.removeProperty("--cc-voice");
          },
          home: () => companionHold(HOLD, null),
        }
      : null;
  }, [field]);
  useEffect(() => () => companionHold(HOLD, null), []);

  // Keeps the mic inside the box's end as the page scrolls or the box grows; hidden when
  // something covers that spot. It's placed relative to the page (boxSplash's inside), never
  // the screen: on iPhone the screen's coordinates shift while the keyboard pans the page,
  // which once left it floating over the tabs above its box.
  const place = useCallback(() => {
    const box = fieldRef.current;
    const el = button.current;
    if (!box || !el) return;
    // The box went away (its dialog closed, the page changed): let go.
    if (!box.isConnected && !busyRef.current) {
      fieldRef.current = null;
      setField(null);
      return;
    }
    const r = box.getBoundingClientRect();
    const spot = micSpot(r);
    const cx = spot.x + spot.size / 2;
    const cy = spot.y + spot.size / 2;
    const shown = r.width >= 1 && uncovered(box, el, cx, cy);
    const at = inside(pageLayer(), spot);
    el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    el.style.width = el.style.height = `${spot.size}px`;
    el.style.visibility = shown ? "visible" : "hidden";
  }, []);
  useEffect(() => {
    if (!field) return;
    let frame = 0;
    const loop = () => {
      place();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [field, place]);

  // Pops out of the bar into the box you tapped, box to box, and home when you leave.
  const lastField = useRef<Field | null>(null);
  /** Your square is out of the bar (it stays out while you hop from box to box). */
  const away = useRef(false);
  useLayoutEffect(() => {
    const before = lastField.current;
    lastField.current = field;
    if (before === field) return;
    place();
    const calm = prefersReducedMotion();
    if (field) {
      if (!away.current) leaveBar(calm);
      away.current = true;
      if (calm) return;
      const r = field.getBoundingClientRect();
      const tapped = lastTap.current;
      const fresh = tapped && performance.now() - tapped.at < TAP_MS;
      const inside = fresh && tapped.x >= r.left && tapped.x <= r.right && tapped.y >= r.top && tapped.y <= r.bottom;
      // The mic arrives last, as the wash reaches it at the box's end (Ryan: it goes with the flow).
      const spot = micSpot(r);
      const wait = splash(field, inside ? tapped : { x: r.left + Math.min(24, r.width / 4), y: r.top + r.height / 2 }, {
        x: spot.x + spot.size / 2,
        y: spot.y + spot.size / 2,
      });
      field.style.setProperty("--cc-mic-delay", `${wait}ms`);
      return;
    }
    if (!before) return;
    if (calm || !before.isConnected) {
      backToBar(calm);
      away.current = false;
      return;
    }
    drain(before, (r) => {
      const spot = micSpot(r);
      return new DOMRect(spot.x, spot.y, spot.size, spot.size);
    });
    const timer = setTimeout(() => {
      // Only if you haven't tapped into another box meanwhile.
      if (lastField.current) return;
      backToBar(false);
      away.current = false;
    }, DRAIN_TOTAL_MS);
    return () => clearTimeout(timer);
  }, [field, place]);
  useEffect(
    () => () => {
      if (away.current) backToBar(true);
    },
    [],
  );

  const tap = () => {
    const box = fieldRef.current;
    if (speak.stage === "idle") {
      if (box) caret.current = { start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
      speak.begin();
    } else if (speak.stage === "listening") speak.finish();
    else if (speak.stage === "starting") speak.cancel();
  };
  useEffect(() => {
    tapRef.current = tap;
  });

  // Alt+M in the box: talk, or stop and send. Esc while listening: cancel.
  useEffect(() => {
    if (!field) return;
    const onKey = (event: Event) => {
      if (!(event instanceof KeyboardEvent)) return;
      if (event.altKey && !event.metaKey && !event.ctrlKey && event.code === "KeyM") {
        event.preventDefault();
        tap();
      } else if (event.key === "Escape" && (speak.stage === "listening" || speak.stage === "starting")) {
        event.preventDefault();
        speak.cancel();
      }
    };
    field.addEventListener("keydown", onKey);
    return () => field.removeEventListener("keydown", onKey);
  });

  // A short line under the box after it stops on its own fades by itself.
  const line = speak.error ?? speak.note;
  const [faded, setFaded] = useState<string | null>(null);
  useEffect(() => {
    if (!line) return;
    const timer = setTimeout(() => setFaded(line), 5000);
    return () => clearTimeout(timer);
  }, [line]);
  const shownNote = line && line !== faded ? line : null;

  if (!field) return null;
  const rect = field.getBoundingClientRect();
  const below = rect.bottom + 8;
  const roomBelow = window.innerHeight - below > 220;
  const cardStyle = {
    left: Math.max(12, Math.min(rect.left, window.innerWidth - 372)),
    ...(roomBelow ? { top: below } : { bottom: window.innerHeight - rect.top + 22 }),
  };
  const label =
    speak.stage === "listening" ? "Stop and put in what I said" : speak.stage === "writing" ? "Writing it down" : "Say it instead of typing";

  return createPortal(
    <>
      <button
        ref={button}
        type="button"
        className="cc-field-mic"
        data-stage={speak.stage}
        aria-label={label}
        aria-keyshortcuts="Alt+M"
        title={`${label} (Alt+M)`}
        // Keeps the cursor in the box (and a phone's keyboard up) when you tap.
        onPointerDown={(event) => event.preventDefault()}
        onClick={tap}
        disabled={speak.stage === "writing"}
      >
      </button>
      {speak.stage === "notice" && (
        <div className="cc-field-card cc-rise" style={cardStyle}>
          <RecordingNotice onNotNow={speak.dismissNotice} onAccept={speak.acceptNotice} />
        </div>
      )}
      {shownNote && speak.stage !== "notice" && (
        <p role={speak.error ? "alert" : "status"} className="cc-field-card cc-rise text-sm text-stone-800" style={cardStyle}>
          {shownNote}
        </p>
      )}
      <span className="sr-only" role="status">
        {speak.stage === "listening" ? "Listening. Press Alt+M to stop." : speak.stage === "writing" ? "Writing down what you said." : ""}
      </span>
    </>,
    pageLayer(),
  );
}
