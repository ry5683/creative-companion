"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { BarCompanion } from "@/components/companion/BarCompanion";
import { CompanionSay } from "@/components/companion/CompanionSay";
import { LivelyCompanion } from "@/components/companion/LivelyCompanion";
import { bubbleMs } from "@/lib/access";
import {
  companionSay,
  effectiveMode,
  prefersReducedMotion,
  readMode,
  setCompanionMode,
  shownMode,
  useCompanionMode,
  useShownMode,
} from "@/lib/companion/store";
import { closeTips, openTip, setTips, showTip, subscribeTips, tipState, type Tip } from "@/lib/companion/tips";

/**
 * The live companion on the landing page: the app's own Lively companion
 * (LivelyCompanion, lib/companion/lively.ts), with a small dock at the
 * bottom where your square waits and he goes home, the same way the
 * app's voice bar works.
 *
 * He guides you as you scroll: when a part marked data-stop="<id>" comes
 * into view, he flies beside it and says what it is (STOPS). Each part is
 * said once a visit. In Calm or Quiet (or with less motion asked for) he
 * stays in the dock and says the same lines in a bubble above it.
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

/** What he says at each part of the page. Plain words; page and button names in quotes. */
const STOPS: Record<string, Stop> = {
  hello: {
    title: "Hi, I'm the companion.",
    text: "I live in Creative Companion and help you turn each shoot into posts. Scroll down and I'll show you around.",
    action: { label: "Show me", run: () => scrollToId("how") },
  },
  "step-in": {
    title: "First, bring in your shoot.",
    text: "Export from Lightroom or Resolve, or tap “Add photos” on your phone. Videos are welcome too.",
  },
  "step-write": {
    title: "Then I write the drafts.",
    text: "In your voice, for each place you post. A quick note from you about the shoot helps a lot.",
  },
  "step-check": {
    title: "This is where we check them together.",
    text: "If I spot something, I fly right beside it and offer a fix. A bit like I'm doing now.",
  },
  "step-post": {
    title: "Nothing goes out until you say so.",
    text: "Tap “Approve”, then “Post to Instagram”, and your phone does the rest.",
  },
  companion: {
    title: "That's me.",
    text: "Try the buttons below. I can turn into a camera, and I do a mean barrel roll.",
  },
  voice: {
    title: "I learn from every edit you make.",
    text: "You can see what I've learned on the “Teach me” page, and change any of it.",
  },
  control: {
    title: "You're always in charge.",
    text: "I change the words, never the facts, and nothing posts without your OK.",
  },
  plans: {
    title: "Every plan gets all of me.",
    text: "Plans differ in how many shoots you make each month and the pro tools around me.",
  },
  early: {
    title: "Want in?",
    text: "Leave your email and press “Get early access”. You'll get an invitation as places open.",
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
    let calmLineUntil = 0;
    const stops = () => [...document.querySelectorAll<HTMLElement>("[data-stop]")].filter((el) => STOPS[el.dataset.stop ?? ""]);
    const ours = () => {
      const open = openTip(tipState());
      return open?.source === SOURCE ? open : null;
    };

    const look = () => {
      raf = 0;
      if (!ready) return;
      const all = stops();
      const top = (document.querySelector(".cc-lp-top")?.getBoundingClientRect().bottom ?? 64) + 30;
      // In the band where he can talk about it without the page having to scroll for it.
      const inView = all.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= Math.max(top, 92) && r.top <= innerHeight * 0.62 && r.bottom <= innerHeight - 130;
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
      if ((open || now < calmLineUntil) && now - openedAt.current < MIN_READ_MS) {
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
        const ms = bubbleMs(Math.min(9000, 2600 + (stop.title.length + stop.text.length) * 45));
        calmLineUntil = now + ms;
        companionSay(`${stop.title} ${stop.text}`, ms);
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
