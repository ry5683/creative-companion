"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Button } from "./ui";
import { usePresence } from "./usePresence";

/**
 * The walkthrough: a small card that guides a new photographer through their
 * first shoot on the real screens, from naming it to posting from their
 * phone. It points at one thing at a time and moves on by itself when that
 * step is done. It starts on the first visit, can be skipped at any point,
 * and replayed from Help.
 *
 * Where someone is in it is kept in this browser only (a convenience, not
 * account data): losing it just means the tour can show again.
 */

const STORAGE_KEY = "cc-walkthrough";
/** Fired by "Take the guided tour" in Help. */
export const WALKTHROUGH_EVENT = "cc-walkthrough-start";

type Step = {
  title: string;
  text: string;
  /** Which page the step belongs on. */
  page: "home" | "new" | "shoot" | "any";
  /** The data-guide name of what to point at. */
  target?: string;
  /** Moves on by itself once this returns true. */
  done?: () => boolean;
  /** The button that moves on by hand, when the step has nothing to wait for. */
  next?: string;
  /** When the target isn't on screen (Photos and notes is closed, say): what to say and point at instead. */
  missing?: { text: string; target: string };
};

const present = (name: string) => document.querySelector(`[data-guide="${name}"]`) !== null;

const STEPS: Step[] = [
  {
    title: "Welcome to Creative Companion",
    text: "I'll walk you through your first shoot, from photos to posting from your phone. It takes about five minutes, and you can skip it any time.",
    page: "any",
    next: "Show me",
  },
  {
    title: "1. Start a shoot",
    text: "Press New shoot.",
    page: "home",
    target: "new-shoot",
    done: () => window.location.pathname === "/new" || window.location.pathname.startsWith("/projects/"),
  },
  {
    title: "2. Add your photos",
    text: "Drop them here or tap to choose. 5 to 10 finished photos that cover the whole day. The first one is the cover.",
    page: "new",
    target: "new-photos",
    next: "Next",
    done: () => window.location.pathname.startsWith("/projects/"),
  },
  {
    title: "3. A line or two about the day",
    text: "Pick what to make, then type or say a few notes: who it was for, the venue, a moment you loved. Then press Write.",
    page: "new",
    target: "new-about",
    done: () => window.location.pathname.startsWith("/projects/"),
  },
  {
    title: "4. Your posts",
    text: "He writes your posts now. It takes about a minute. If he asks for a line about the shoot first, add one and press Write my posts.",
    page: "shoot",
    target: "write-posts",
    missing: {
      text: "Add at least one photo and a note first, in Photos and notes. Then Write my posts appears here.",
      target: "add-photos",
    },
    done: () => present("review"),
  },
  {
    title: "5. See how it will look",
    text: "This is your post as it will appear. To change any words, tap Edit the caption under it.",
    page: "shoot",
    target: "post-preview",
    next: "Next",
  },
  {
    title: "6. Happy with it?",
    text: "Press Approve (A), or Change (C) and say what. Skip for now (S) leaves it for later. You can also just say it out loud with the mic at the bottom.",
    page: "shoot",
    target: "review",
    done: () => present("post-kit"),
  },
  {
    title: "7. Post from your phone",
    text: "On a computer, show the QR code here and scan it with your phone. On your phone, one tap copies the caption and opens Instagram with the photos, cropped and in order. Paste, and post.",
    page: "shoot",
    target: "post-kit",
    next: "Next",
  },
  {
    title: "That's it",
    text: "Every note you give teaches it your style. Whenever you need a reminder, or want to connect Lightroom or Resolve, press Help at the top. To report something confusing or broken, choose Send feedback in the account menu.",
    page: "any",
    next: "Done",
  },
];

type Saved = { step: number; finished: boolean };

function load(): Saved | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function save(value: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private windows may refuse; the tour still works for this visit.
  }
}

function pageOf(path: string): Step["page"] | null {
  if (path === "/") return "home";
  if (path === "/new") return "new";
  if (path.startsWith("/projects/")) return "shoot";
  return null;
}

/** Waits for the page address on the client, so pages around it still render ahead of time. */
export function Walkthrough() {
  return (
    <Suspense fallback={null}>
      <Tour />
    </Suspense>
  );
}

/** How long to let a page finish loading before pointing at something on it. */
const SETTLE_MS = 800;

function Tour() {
  const router = useRouter();
  const path = usePathname();
  const [step, setStep] = useState<number | null>(null);
  /**
   * The card sits at the top when what it points at is low on screen, or
   * Photos and notes is open (clear of its Done button); otherwise at the bottom.
   */
  const [atTop, setAtTop] = useState(false);
  /** The step's target isn't on screen, so the card says how to get to it. */
  const [lost, setLost] = useState(false);

  // First visit: start. Afterwards, carry on where it was left, unless finished or skipped.
  useEffect(() => {
    const saved = load();
    const start = saved === null ? 0 : saved.finished ? null : saved.step;
    // Read once on arrival: localStorage is not available while rendering on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStep(start);
    const replay = () => {
      save({ step: 0, finished: false });
      setStep(0);
    };
    window.addEventListener(WALKTHROUGH_EVENT, replay);
    return () => window.removeEventListener(WALKTHROUGH_EVENT, replay);
  }, []);

  const goTo = useCallback((next: number | null) => {
    setStep(next);
    save(next === null || next >= STEPS.length ? { step: 0, finished: true } : { step: next, finished: false });
  }, []);

  const current = step !== null && step < STEPS.length ? STEPS[step] : null;
  const here = pageOf(path);
  const showing = current !== null && (current.page === "any" || current.page === here);

  // Point at the step's target, and move on once the step is done.
  useEffect(() => {
    // Checked even while the step's own page is not showing: making a shoot,
    // for one, finishes its step by leaving the home page.
    if (!current || step === null) return;
    let pointed: Element | null = null;
    let scrolled = false;
    const tick = () => {
      if (current.done?.()) {
        goTo(step + 1);
        return;
      }
      if (!showing) return;
      const missing = !!current.target && !present(current.target) && !!current.missing;
      setLost(missing);
      const name = missing ? current.missing?.target : current.target;
      const target = name ? document.querySelector(`[data-guide="${name}"]`) : null;
      if (target !== pointed) {
        pointed?.removeAttribute("data-guide-active");
        target?.setAttribute("data-guide-active", "");
        pointed = target;
        scrolled = false;
      }
      if (target && !scrolled) {
        scrolled = true;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      }
      const box = target?.getBoundingClientRect();
      setAtTop(present("sheet") || (!!box && box.top + box.height / 2 > window.innerHeight * 0.45));
    };
    // Not at once: the page may still be loading, and marking it then would confuse React.
    let timer: ReturnType<typeof setInterval> | undefined;
    const settle = setTimeout(() => {
      tick();
      timer = setInterval(tick, 400);
    }, SETTLE_MS);
    return () => {
      clearTimeout(settle);
      clearInterval(timer);
      pointed?.removeAttribute("data-guide-active");
    };
  }, [current, showing, step, goTo]);

  const card = usePresence(showing, 280);
  // The last step shown, kept while the card fades out.
  const [shown, setShown] = useState<Step | null>(null);
  if (current && showing && current !== shown) setShown(current);

  if (!card.mounted || !shown) return null;
  const index = STEPS.indexOf(shown);
  const numbered = index > 0 && index < STEPS.length - 1;

  const onNext = () => {
    // The tour starts on the home page, where a shoot is made.
    if (index === 0 && here !== "home") router.push("/");
    goTo(index + 1);
  };

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ${atTop ? "top-4 sm:top-16" : "bottom-24"}`}
    >
      <div
        role="dialog"
        aria-label="Walkthrough"
        aria-live="polite"
        className={`${card.leaving ? "cc-sink" : "cc-rise"} glass pointer-events-auto w-full max-w-sm rounded-2xl p-4 shadow-[var(--shadow-float)]`}
      >
        <div key={index} className="cc-rise">
          <p className="text-sm font-semibold text-stone-900">{shown.title}</p>
          <p className="mt-1 text-sm text-stone-600">{lost && shown.missing ? shown.missing.text : shown.text}</p>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-xs text-stone-500">{numbered ? `Step ${index} of ${STEPS.length - 2}` : ""}</span>
          <div className="flex gap-2">
            {index < STEPS.length - 1 && (
              <Button variant="quiet" onClick={() => goTo(null)}>
                Skip the tour
              </Button>
            )}
            {shown.next && (
              <Button variant="primary" onClick={onNext}>
                {shown.next}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
