"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { BarCompanion } from "@/components/companion/BarCompanion";
import { CompanionSay } from "@/components/companion/CompanionSay";
import { LivelyCompanion } from "@/components/companion/LivelyCompanion";
import {
  effectiveMode,
  prefersReducedMotion,
  readMode,
  setCompanionMode,
  shownMode,
  useCompanionMode,
  useShownMode,
} from "@/lib/companion/store";
import { holdFreeSpirit } from "@/lib/companion/mood";
import { closeTips, openTip, setTips, showTip, subscribeTips, tipState, type Tip } from "@/lib/companion/tips";
import { LINE_EVENT, type PerchLine } from "./Perch";

/**
 * The live companion on the landing page: the app's own Lively companion
 * (LivelyCompanion, lib/companion/lively.ts), with a small dock at the
 * bottom where your square waits and he goes home, the same way the
 * app's voice bar works.
 *
 * He guides you as you scroll: when a part's band (Perch, its spot marked
 * data-stop="<id>") comes into view, he flies into the band and adds
 * something about that part (STOPS). Each part is said once a visit. In
 * Calm or Quiet (or with less motion asked for) he stays in the dock and
 * the line shows in the band itself, so it never covers the page either.
 *
 * "Keep still" switches him to Calm, as the account menu does in the app
 * (remembered in this browser).
 */

type Stop = { title: string; text: string; action?: { label: string; run: () => void } };

const SOURCE = "landing";
const subscribeNothing = () => () => {};

const scrollToId = (id: string) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
};

/**
 * What he says at each part of the page. Each line adds something the page
 * itself doesn't say (Ryan: never repeat it). Plain words; page and button
 * names in quotes. Every claim matches the app (docs/lightroom-plugin.md,
 * lib/companion/checks.ts, /privacy, the Plan page).
 */
const STOPS: Record<string, Stop> = {
  hello: {
    title: "Hi, I'm the companion.",
    text: "As you scroll, I'll add a few things this page doesn't mention.",
    action: { label: "Show me", run: () => scrollToId("how") },
  },
  "step-in": {
    title: "A tip from me.",
    text: "From Lightroom, only photos you pick or rate 4 or 5 stars come over, up to 12 a shoot, with location and face data taken out.",
  },
  "step-write": {
    title: "Your note can be messy.",
    text: "Say it the way you'd tell a friend. I pick out names, places and details, and ask before I use them.",
  },
  "step-check": {
    title: "I read along as you edit.",
    text: "Typos, doubled words, a hashtag used twice, more than five hashtags: I point them out, and “Fix all” sorts them in one go.",
  },
  "step-post": {
    title: "Not ready to post yet?",
    text: "Approved posts wait on the “Approved” page until you are.",
  },
  companion: {
    title: "Go ahead, poke me.",
    text: "Tap me, or drag me somewhere else. I'll find a quiet spot again.",
  },
  voice: {
    title: "Want me to sound like you from day one?",
    text: "The quick start takes a few minutes: paste a few captions you wrote, and every draft starts in your voice.",
  },
  control: {
    title: "You can take it all back.",
    text: "Delete a shoot and its photos, drafts and notes go with it, straight away.",
  },
  plans: {
    title: "No pressure.",
    text: "You can switch plans or cancel any time from the “Plan” page in the app.",
  },
  early: {
    title: "One more thing.",
    text: "The first time you sign in, I'll walk you through a sample shoot, start to finish.",
    action: { label: "Type my email", run: () => document.getElementById("early-email")?.focus() },
  },
};

/** A line stays up at least this long before the next part can take over, so it can be read. */
const MIN_READ_MS = 3200;

export function LandingCompanion() {
  const chosen = useCompanionMode();
  const shown = useShownMode();
  const said = useRef(new Set<string>());
  const openedAt = useRef(0);

  // The guide: watches the page as you scroll and says each part once.
  useEffect(() => {
    let raf = 0;
    let wait: ReturnType<typeof setTimeout> | undefined;
    let ready = false;
    // His own colors only here: a visitor's Free spirit whims would cover the mixes to try (MeetHim).
    holdFreeSpirit(true);
    const stops = () => [...document.querySelectorAll<HTMLElement>("[data-stop]")].filter((el) => STOPS[el.dataset.stop ?? ""]);
    const ours = () => {
      const open = openTip(tipState());
      return open?.source === SOURCE ? open : null;
    };

    const look = () => {
      raf = 0;
      if (!ready) return;
      const all = stops();
      const top = document.querySelector(".cc-lp-top")?.getBoundingClientRect().bottom ?? 64;
      const bottom = document.querySelector(".cc-lp-dock")?.getBoundingClientRect().top ?? innerHeight;
      // A part's whole band is on screen, in the upper part, so he and the bubble fit in it without the page scrolling.
      const inView = all.filter((el) => {
        const band = (el.parentElement ?? el).getBoundingClientRect();
        return band.top >= top + 8 && band.top <= innerHeight * 0.6 && band.bottom <= bottom - 8;
      });
      const next = inView.filter((el) => !said.current.has(el.dataset.stop!)).at(-1);
      const open = ours();
      if (!next) {
        // What he's talking about scrolled away and nothing new is here: the bubble goes.
        if (open) {
          const spot = document.querySelector(`[data-stop="${open.tip.id}"]`)?.getBoundingClientRect();
          if (!spot || spot.bottom < 0 || spot.top > innerHeight) closeTips();
        }
        return;
      }
      const now = performance.now();
      if (open && now - openedAt.current < MIN_READ_MS) {
        clearTimeout(wait);
        wait = setTimeout(soon, MIN_READ_MS - (now - openedAt.current));
        return;
      }
      // Parts you scrolled straight past are skipped, not said late.
      const at = all.indexOf(next);
      all.slice(0, at + 1).forEach((el) => said.current.add(el.dataset.stop!));
      const id = next.dataset.stop!;
      const stop = STOPS[id];
      openedAt.current = now;
      if (shownMode() === "lively") {
        const tip: Tip = {
          id,
          title: stop.title,
          text: stop.text,
          at: `[data-stop="${id}"]`,
          only: true,
          actions: stop.action
            ? [
                {
                  label: stop.action.label,
                  primary: true,
                  notFix: true,
                  run: stop.action.run,
                },
              ]
            : [],
        };
        showTip(SOURCE, tip);
      } else {
        // Not flying: the line shows in that part's own band (Perch) and stays, so it never covers the page.
        const detail: PerchLine = { id, title: stop.title, text: stop.text };
        dispatchEvent(new CustomEvent(LINE_EVENT, { detail }));
      }
    };
    const soon = () => {
      if (!raf) raf = requestAnimationFrame(look);
    };

    // He says hello once he's out and about.
    const start = window.setTimeout(() => {
      ready = true;
      soon();
    }, 1800);
    // Captured on the document: on phones the page scrolls inside <body> (globals.css), whose scrolls don't reach the window.
    document.addEventListener("scroll", soon, { capture: true, passive: true });
    addEventListener("resize", soon);
    // Answered or closed: his badge has nothing waiting (each part is said once).
    const offTips = subscribeTips(() => {
      const s = tipState();
      if (s.lists[SOURCE] && s.open?.source !== SOURCE) setTips(SOURCE, []);
    });
    return () => {
      clearTimeout(start);
      cancelAnimationFrame(raf);
      clearTimeout(wait);
      document.removeEventListener("scroll", soon, { capture: true });
      removeEventListener("resize", soon);
      offTips();
      setTips(SOURCE, []);
      holdFreeSpirit(false);
    };
  }, []);

  // Less motion asked for (the device, or the app's setting): he can't fly, so there's no switch. Known only in the browser.
  const still = useSyncExternalStore(subscribeNothing, prefersReducedMotion, () => false);
  const flying = chosen === "lively";

  return (
    <section aria-label="Your guide" className="cc-lp-dock">
      <div data-voice-dock="" className="cc-lp-dock-in">
        <CompanionSay />
        <BarCompanion className="cc-lp-nest" noMic />
        <span className="cc-lp-dock-words">
          <b>Your guide</b>
          <span>{shown === "lively" ? "I'll point things out as you scroll." : "I'll tell you about each part as you scroll."}</span>
        </span>
        {!still && (
          <button
            type="button"
            className="cc-b cc-b-sm cc-b-ghost cc-lp-dock-btn"
            aria-pressed={!flying}
            onClick={() => setCompanionMode(effectiveMode(readMode()) === "lively" ? "calm" : "lively")}
          >
            Keep still
          </button>
        )}
        <LivelyCompanion />
      </div>
    </section>
  );
}
