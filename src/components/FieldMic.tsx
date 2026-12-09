"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { prefersReducedMotion } from "@/lib/companion/store";
import { visitSpot, youAway, type Visit } from "@/lib/companion/visit";
import { speakableField, spliceWords } from "@/lib/fieldWords";
import { MicIcon } from "./icons";
import { RecordingNotice } from "./RecordingNotice";
import { useSpeakInto } from "./useSpeakInto";

/**
 * The bar comes to the box you're typing in.
 *
 * Tap or tab into any box you'd fill with words (a caption, a note, a name,
 * a search) and your square leaves the voice bar and perches on that box's
 * corner (lib/companion/visit.ts, perch). The box takes on the bar's edge.
 * Tap your square there, or press Alt+M, to say it instead: it listens
 * right on the box, the box's edge breathes while it does, and the words go
 * in where your cursor was. Leave the box and your square flies home.
 *
 * The box itself is never replaced: typing, pasting, autofill, spell check
 * and screen readers work exactly as before, and it's usable the moment you
 * tap it. The flight plays around it. With Less motion nothing flies: the
 * corner shows your square, still.
 *
 * Boxes for emails, passwords, codes and numbers are left alone (see
 * speakableField), as is anything inside [data-cc-plain].
 */

/** Your square on the box's corner, in px. */
const SIZE = 30;
/** How far in from the box's right edge it sits. */
const INSET = 12;

type Field = HTMLInputElement | HTMLTextAreaElement;

export function FieldMic() {
  const [field, setField] = useState<Field | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  /** Your square really flew here (false: Less motion, or no bar: the button draws it). */
  const [flown, setFlown] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const perch = useRef<Visit | null>(null);
  const fieldRef = useRef<Field | null>(null);
  const caret = useRef<{ start: number; end: number } | null>(null);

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
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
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

  // The box takes on the bar's edge, and breathes while it listens.
  useEffect(() => {
    if (!field) return;
    field.setAttribute("data-cc-box", busy ? "listening" : "");
  }, [field, busy]);
  useEffect(() => {
    if (!field) return;
    return () => field.removeAttribute("data-cc-box");
  }, [field]);

  // Keeps your square on the box's corner as the page scrolls or the box grows.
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
    const x = Math.round(Math.min(window.innerWidth - SIZE - 4, r.right - SIZE - INSET));
    const y = Math.round(Math.max(4, r.top - SIZE / 2));
    el.style.transform = `translate(${x}px, ${y}px)`;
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

  // Flies out when you arrive in a box, hops box to box, and home when you leave.
  const lastField = useRef<Field | null>(null);
  useLayoutEffect(() => {
    if (!field || !button.current) {
      if (!field && perch.current) {
        perch.current.home();
        perch.current = null;
        lastField.current = null;
      }
      return;
    }
    place();
    if (perch.current && lastField.current && lastField.current !== field) perch.current.hop();
    else if (!perch.current) {
      perch.current = visitSpot(button.current, { perch: true });
      setFlown(youAway() && !prefersReducedMotion());
    }
    lastField.current = field;
  }, [field, place]);
  useEffect(
    () => () => {
      perch.current?.home();
      perch.current = null;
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
        data-flown={flown ? "" : undefined}
        data-stage={speak.stage}
        aria-label={label}
        aria-keyshortcuts="Alt+M"
        title={`${label} (Alt+M)`}
        // Keeps the cursor in the box (and a phone's keyboard up) when you tap.
        onPointerDown={(event) => event.preventDefault()}
        onClick={tap}
        disabled={speak.stage === "writing"}
        style={{ width: SIZE, height: SIZE }}
      >
        <MicIcon className="cc-field-mic-glyph h-4 w-4" />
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
    document.body,
  );
}
