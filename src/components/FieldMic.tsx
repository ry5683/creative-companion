"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { reduceMotion } from "@/lib/access";
import { api } from "@/lib/client";
import type { Visit } from "@/lib/companion/visit";
import { speakableField, spliceWords } from "@/lib/fieldWords";
import { MicIcon } from "./icons";
import { RecordingNotice } from "./RecordingNotice";
import { useSpeakInto } from "./useSpeakInto";

/**
 * The box you're typing in takes on your color.
 *
 * Tap or tab into any box you'd fill with words (a caption, a note, a name,
 * a search) and a ring in your square's color comes in around it, washing
 * out from where you tapped, with a small mic inside the box's right edge
 * (never floating over the page). Your square itself stays in the bar: it
 * never flies to the box, so nothing plays before you can type (Dec 9,
 * Ryan: your square is a quiet status light, the companion is the one who
 * moves). Each key you press brightens the ring for a beat. Tap the mic, or
 * press Alt+M, to say it instead: the ring swells with your voice, then
 * turns his color while he writes it down, and the words go in where your
 * cursor was. Leaving the box, the ring fades back out.
 *
 * The box itself is never replaced: typing, pasting, autofill, spell check
 * and screen readers work exactly as before, and it's usable the moment you
 * tap it. Less motion: the ring just appears and just goes.
 *
 * Boxes for emails, passwords, codes and numbers are left alone (see
 * speakableField), as is anything inside [data-cc-plain].
 *
 * The ring and mic are placed in page coordinates (position: absolute), not
 * against the screen (fixed): in the home-screen app on iPhone, opening the
 * keyboard scrolls the page without moving fixed things, which left the mic
 * floating far above its box (Dec 9).
 */

/** The mic chip, in px. */
const SIZE = 32;
/** How far in from the box's right edge it sits. */
const INSET = 6;
/** Room kept clear at the box's end so typed words never run under the mic. */
const ROOM = SIZE + INSET * 2;
/** A tap on the box this recent is where the ring washes out from. */
const TAP_MS = 700;
/** Taller than this, the mic sits at the top of the box rather than its middle. */
const ONE_LINE = 60;

type Field = HTMLInputElement | HTMLTextAreaElement;
type Spot = { x: number; y: number };

/** Where page coordinates start, in screen coordinates (for anything placed with position: absolute in <body>). */
function pageOrigin(): Spot {
  const body = document.body;
  if (getComputedStyle(body).position === "static") return { x: -window.scrollX, y: -window.scrollY };
  // On phones <body> is positioned and is the page's scroller (lib/pageScroll.ts): its content starts scrolled.
  const r = body.getBoundingClientRect();
  return { x: r.left + body.clientLeft - body.scrollLeft, y: r.top + body.clientTop - body.scrollTop };
}

export function FieldMic() {
  const [field, setField] = useState<Field | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const perch = useRef<Visit | null>(null);
  const fieldRef = useRef<Field | null>(null);
  const caret = useRef<{ start: number; end: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number; on: EventTarget | null } | null>(null);
  /** Where in the box the ring washes out from (box coordinates), when you tapped it. */
  const [from, setFrom] = useState<Spot | null>(null);
  /** The ring you just left, fading out where it was. */
  const [leaving, setLeaving] = useState<{ key: number; style: CSSProperties } | null>(null);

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

  // Lets go of the box, leaving its ring behind to fade where it was.
  const release = useCallback(() => {
    const el = ring.current;
    if (el && el.style.visibility !== "hidden" && !reduceMotion()) {
      setLeaving({
        key: Date.now(),
        style: {
          transform: el.style.transform,
          width: el.style.width,
          height: el.style.height,
          ["--cc-radius" as string]: el.style.getPropertyValue("--cc-radius"),
        },
      });
    }
    fieldRef.current = null;
    setField(null);
  }, []);

  // Remembers where you last tapped, so the ring can wash out from there.
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      lastTap.current = { x: event.clientX, y: event.clientY, at: performance.now(), on: event.target };
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  // Which box you're in. Leaving it lets go, unless it's still listening there.
  useEffect(() => {
    const onIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (target === button.current) return;
      if (speakableField(target)) {
        if (busyRef.current && target !== fieldRef.current) return;
        const rect = target.getBoundingClientRect();
        if (rect.width < 120) return;
        if (target === fieldRef.current) return;
        const tap = lastTap.current;
        const tapped = tap && tap.on === target && performance.now() - tap.at < TAP_MS && !reduceMotion();
        setFrom(tapped ? { x: tap.x - rect.left, y: tap.y - rect.top } : null);
        fieldRef.current = target;
        caret.current = null;
        setField(target);
      } else if (!busyRef.current && fieldRef.current) {
        release();
      }
    };
    const onOut = () =>
      requestAnimationFrame(() => {
        const now = document.activeElement;
        if (busyRef.current || now === button.current || now === fieldRef.current) return;
        if (speakableField(now)) return; // onIn has it.
        if (fieldRef.current) release();
      });
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, [release]);

  // Done listening and you've moved on: let go now.
  useEffect(() => {
    if (busy || speak.stage === "notice" || !field) return;
    if (document.activeElement !== field && document.activeElement !== button.current) release();
  }, [busy, speak.stage, field, release]);

  // Where the transcriber is, once (it decides whether the one-time notice shows).
  useEffect(() => {
    if (!field || provider) return;
    api<{ transcription: string }>("/api/status")
      .then((status) => setProvider(status.transcription))
      .catch(() => setProvider("unknown"));
  }, [field, provider]);

  // The box gives its own focus edge over to the ring, and keeps its end clear for the mic.
  useEffect(() => {
    if (!field) return;
    const box: HTMLElement = field;
    box.setAttribute("data-cc-box", "");
    const before = box.style.paddingInlineEnd;
    const pad = parseFloat(getComputedStyle(box).paddingInlineEnd) || 0;
    if (pad < ROOM) box.style.setProperty("padding-inline-end", `${ROOM}px`);
    return () => {
      box.removeAttribute("data-cc-box");
      box.style.setProperty("padding-inline-end", before);
    };
  }, [field]);

  // Each key brightens the ring for a beat.
  useEffect(() => {
    if (!field) return;
    let timer = 0;
    const onInput = () => {
      const el = ring.current;
      if (!el || busyRef.current) return;
      el.setAttribute("data-tick", "");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => el.removeAttribute("data-tick"), 110);
    };
    field.addEventListener("input", onInput);
    return () => {
      field.removeEventListener("input", onInput);
      window.clearTimeout(timer);
    };
  }, [field]);

  // Keeps the ring on the box as the page scrolls, the keyboard opens or the box grows.
  const place = useCallback(() => {
    const box = fieldRef.current;
    const el = ring.current;
    if (!box || !el) return;
    // The box went away (its dialog closed, the page changed): let go.
    if (!box.isConnected && !busyRef.current) {
      fieldRef.current = null;
      setField(null);
      return;
    }
    const r = box.getBoundingClientRect();
    const o = pageOrigin();
    el.style.transform = `translate(${Math.round(r.left - o.x)}px, ${Math.round(r.top - o.y)}px)`;
    el.style.width = `${Math.round(r.width)}px`;
    el.style.height = `${Math.round(r.height)}px`;
    el.dataset.lines = r.height > ONE_LINE ? "many" : "one";
    el.style.visibility = r.width < 1 || r.bottom < 0 || r.top > window.innerHeight ? "hidden" : "visible";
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

  // Listening happens right on the box: nothing flies (see stillOn).
  useLayoutEffect(() => {
    if (!field) {
      perch.current = null;
      return;
    }
    const el = ring.current;
    if (el) el.style.setProperty("--cc-radius", getComputedStyle(field).borderTopLeftRadius || "12px");
    place();
    const still = stillOn(() => ring.current);
    perch.current = still;
    return () => still.home();
  }, [field, place]);

  const tap = () => {
    const box = fieldRef.current;
    if (speak.stage === "idle") {
      if (box) caret.current = { start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
      speak.begin();
    } else if (speak.stage === "listening") speak.finish();
    else if (speak.stage === "starting") speak.cancel();
  };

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

  const leftBehind = leaving && (
    <div
      key={leaving.key}
      aria-hidden="true"
      className="cc-field-ring"
      data-leaving=""
      style={leaving.style}
      onAnimationEnd={() => setLeaving((now) => (now?.key === leaving.key ? null : now))}
    />
  );

  if (!field) return leftBehind ? createPortal(leftBehind, document.body) : null;
  const rect = field.getBoundingClientRect();
  const o = pageOrigin();
  const below = rect.bottom + 8;
  const roomBelow = window.innerHeight - below > 220;
  // Cards hang from a point under the box, or stand on one above it.
  const cardAt = {
    left: Math.max(12, Math.min(rect.left, window.innerWidth - 372)) - o.x,
    top: (roomBelow ? below : rect.top - 22) - o.y,
  };
  const cardStyle = roomBelow ? { top: 0 } : { bottom: 0 };
  const label =
    speak.stage === "listening" ? "Stop and put in what I said" : speak.stage === "writing" ? "Writing it down" : "Say it instead of typing";
  // The wash is a circle big enough to reach the box's far corner from where you tapped.
  const wash = from && {
    left: from.x,
    top: from.y,
    width: 2 * Math.hypot(Math.max(from.x, rect.width - from.x), Math.max(from.y, rect.height - from.y)) + 24,
  };

  return createPortal(
    <>
      {leftBehind}
      <div ref={ring} className="cc-field-ring" data-stage={speak.stage}>
        <span className="cc-field-ring-edge" aria-hidden="true" />
        {wash && (
          <span className="cc-field-ring-wash" aria-hidden="true">
            <i style={{ left: wash.left, top: wash.top, width: wash.width, height: wash.width }} />
          </span>
        )}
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
          style={{ width: SIZE, height: SIZE, right: INSET }}
        >
          <MicIcon className="cc-field-mic-glyph h-4 w-4" />
        </button>
      </div>
      {(speak.stage === "notice" || shownNote) && (
        <div className="cc-field-card-at" style={cardAt}>
          {speak.stage === "notice" ? (
            <div className="cc-field-card cc-rise" style={cardStyle}>
              <RecordingNotice onNotNow={speak.dismissNotice} onAccept={speak.acceptNotice} />
            </div>
          ) : (
            <p role={speak.error ? "alert" : "status"} className="cc-field-card cc-rise text-sm text-stone-800" style={cardStyle}>
              {shownNote}
            </p>
          )}
        </div>
      )}
      <span className="sr-only" role="status">
        {speak.stage === "listening" ? "Listening. Press Alt+M to stop." : speak.stage === "writing" ? "Writing down what you said." : ""}
      </span>
    </>,
    document.body,
  );
}

/**
 * Listening on a box without anything flying to it: the ring swells with
 * your voice (--cc-level, read by .cc-field-ring in globals.css).
 * useSpeakInto treats it like a perch, so it never starts a flight.
 */
function stillOn(ring: () => HTMLElement | null): Visit {
  const clear = () => ring()?.style.removeProperty("--cc-level");
  return {
    setLevel: (level) => ring()?.style.setProperty("--cc-level", level.toFixed(2)),
    think: (on) => {
      if (on) clear();
    },
    listen: (on) => {
      if (!on) clear();
    },
    home: clear,
  };
}
