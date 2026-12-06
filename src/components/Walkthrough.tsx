"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { companionName, useLook } from "@/lib/look";
import { companionReact, companionSay, prefersReducedMotion, useShownMode } from "@/lib/companion/store";
import { setTips, showTip, type Tip, type TipAction } from "@/lib/companion/tips";
import { TOUR, pathOf, pickShoot, scrollFor, type TourSpot } from "@/lib/companion/tour";
import type { ProjectSummary } from "@/lib/types";
import { isPublicPage } from "@/lib/publicPages";

/**
 * The guided tour, told by the companion. It walks you through the app by
 * itself: at each stop it opens the right page, scrolls what it's about
 * into the clear part of the screen, and he says a line or two about it.
 * In Lively he flies beside it (never on it) with his speech bubble; in Calm
 * and Quiet he speaks from the bar, and a glowing outline marks the spot.
 * You only press Next, Back or End tour. The script is in lib/companion/tour.ts.
 *
 * It starts on the first visit (after the welcome), and Help replays it.
 * Leaving the page yourself ends it. Whether it was seen is kept in this
 * browser only (a convenience, not account data).
 */

const STORAGE_KEY = "cc-walkthrough";
/** Fired by "Take the guided tour" in Help. */
export const WALKTHROUGH_EVENT = "cc-walkthrough-start";
/** The tips source his tour bubble uses in Lively. */
const SOURCE = "tour";

/** Seen once: it doesn't start by itself again. */
function seen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ finished: true }));
  } catch {
    // Private windows may refuse; it may just show again next visit.
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits up to `ms` for `check` to return something. */
async function until<T>(check: () => T | null, ms: number): Promise<T | null> {
  const end = Date.now() + ms;
  for (;;) {
    const found = check();
    if (found !== null || Date.now() > end) return found;
    await wait(120);
  }
}

/** The first spot of a stop that's on the page and has a size, with its element (none for a spot that only talks). */
function findSpot(spots: TourSpot[]): { spot: TourSpot; el: Element | null } | null {
  for (const spot of spots) {
    if (!spot.at) return { spot, el: null };
    // The first one that's showing: the same control can be in the top bar on a computer and the bottom bar on a phone.
    const el = [...document.querySelectorAll(spot.at)].find((e) => e.getBoundingClientRect().height > 0);
    if (el) return { spot, el };
  }
  return null;
}

/** The part of the screen nothing is fixed over: under the top bar and above the voice bar. */
function clearArea(): { top: number; bottom: number } {
  const bar = document.querySelector("[data-top-bar]")?.getBoundingClientRect();
  const dock = document.querySelector("[data-voice-dock]")?.getBoundingClientRect();
  return { top: bar ? Math.max(0, bar.bottom) : 0, bottom: dock && dock.height > 0 ? dock.top : innerHeight };
}

/** Waits up to `ms` for the page to stop scrolling. */
async function settled(ms: number): Promise<void> {
  let last = -1;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await wait(90);
    if (Math.abs(scrollY - last) < 1) return;
    last = scrollY;
  }
}

/** Waits for the page address on the client, so pages around it still render ahead of time. */
export function Walkthrough() {
  return (
    <Suspense fallback={null}>
      <Tour />
    </Suspense>
  );
}

type Showing = { index: number; spot: TourSpot };

/** What a button in his tour bubble asks for. */
type Answer = "next" | "back" | "end" | "done" | "later";
const ANSWER_EVENT = "cc-tour-answer";
/** Passes a button press to the running tour. */
function answer(move: Answer): void {
  dispatchEvent(new CustomEvent(ANSWER_EVENT, { detail: move }));
}

function Tour() {
  const router = useRouter();
  const path = usePathname();
  const shown = useShownMode();
  const who = companionName(useLook());
  /** The stop on screen, once its page is open and scrolled. */
  const [showing, setShowing] = useState<Showing | null>(null);
  /** Counts up each move, so a slower, older move gives up. */
  const run = useRef(0);
  /** The page the tour opened; leaving it yourself ends the tour. */
  const expected = useRef<string | null>(null);
  const moving = useRef(false);
  const shoot = useRef<string | null>(null);
  const pathRef = useRef(path);
  const shownRef = useRef(shown);
  useEffect(() => {
    pathRef.current = path;
    shownRef.current = shown;
  }, [path, shown]);

  const finish = useCallback((said?: string) => {
    run.current++;
    moving.current = false;
    expected.current = null;
    markSeen();
    document.documentElement.removeAttribute("data-touring");
    setShowing(null);
    if (said) companionSay(said, 3200);
  }, []);

  /** Opens stop `index`: its page, scrolled to its spot. `step` is the way to go when a stop has nothing to show. */
  const goTo = useCallback(
    async (index: number, step: 1 | -1 = 1) => {
      const mine = ++run.current;
      moving.current = true;
      // While touring, the page can scroll far enough to bring its last things up clear of his bubble.
      document.documentElement.setAttribute("data-touring", "");
      setShowing(null);
      for (let i = index; i >= 0 && i < TOUR.length; i += step) {
        const stop = TOUR[i];
        const target = pathOf(stop.page, shoot.current, pathRef.current);
        if (!target) continue;
        expected.current = target;
        if (pathRef.current !== target) router.push(target);
        const arrived = await until(() => (pathRef.current === target ? true : null), 8000);
        if (run.current !== mine) return;
        if (!arrived) continue;
        // The welcome plays first, and the page needs a moment to load what he points at.
        await until(() => (document.querySelector(".cc-hello") ? null : true), 20000);
        const found = await until(() => findSpot(stop.spots), 5000);
        if (run.current !== mine) return;
        if (!found) continue;
        // Something in the top or bottom bar is always on screen: no scrolling for it.
        if (found.el && !found.el.closest("[data-top-bar], [data-voice-dock]")) {
          // Twice at most: something may open above it while it scrolls (a card he noticed), moving it.
          for (let tries = 0; tries < 2 && run.current === mine; tries++) {
            const area = clearArea();
            const r = found.el.getBoundingClientRect();
            // Calm and Quiet speak from the bar, so the bubble's height stays clear at the bottom.
            const room = shownRef.current === "lively" ? 96 : 210;
            const top = scrollFor(
              { top: r.top, height: r.height },
              { scrollY, top: area.top, bottom: area.bottom, maxScroll: document.documentElement.scrollHeight - innerHeight },
              room,
            );
            if (Math.abs(top - scrollY) <= 24) break;
            window.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
            await settled(1400);
            await wait(250);
          }
        }
        if (run.current !== mine) return;
        moving.current = false;
        setShowing({ index: i, spot: found.spot });
        return;
      }
      if (run.current === mine) finish();
    },
    [finish, router],
  );

  const start = useCallback(async () => {
    try {
      const { projects } = await api<{ projects: ProjectSummary[] }>("/api/projects");
      shoot.current = pickShoot(projects);
    } catch {
      shoot.current = null;
    }
    void goTo(0);
  }, [goTo]);

  // First visit: start (after the welcome), but never on the public pages. Help starts it again any time.
  useEffect(() => {
    const replay = () => void start();
    window.addEventListener(WALKTHROUGH_EVENT, replay);
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!seen() && !isPublicPage(pathRef.current)) timer = setTimeout(replay, 1200);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(WALKTHROUGH_EVENT, replay);
    };
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaving the tour's page yourself ends it.
  useEffect(() => {
    if (!expected.current || moving.current || path === expected.current) return;
    finish("I'll stop the tour here. Help plays it again any time.");
  }, [path, finish]);

  // What he says at the stop on screen, with its buttons (they answer through `answer`, below).
  const stop = useMemo(() => {
    if (!showing) return null;
    const { index, spot } = showing;
    const last = index === TOUR.length - 1;
    const say = (move: Answer) => () => answer(move);
    const actions: TipAction[] =
      index === 0
        ? [
            { label: "Show me", primary: true, run: say("next") },
            { label: "Not now", run: say("later") },
          ]
        : [
            { label: last ? "Done" : "Next", primary: true, run: say(last ? "done" : "next") },
            { label: "Back", run: say("back") },
            ...(last ? [] : [{ label: "End tour", run: say("end") }]),
          ];
    const tip: Tip = { id: TOUR[index].id, title: spot.title, text: spot.text, at: spot.at, actions, only: true, stay: true };
    return { tip, lead: index === 0 ? undefined : `Tour · ${index} of ${TOUR.length - 1}` };
  }, [showing]);

  // A button in his bubble was pressed.
  useEffect(() => {
    if (!showing) return;
    const index = showing.index;
    const onAnswer = (event: Event) => {
      const move = (event as CustomEvent<Answer>).detail;
      if (move === "next") void goTo(index + 1);
      else if (move === "back") void goTo(index - 1, -1);
      else if (move === "later") finish("Any time. It's under Help.");
      else {
        if (move === "done") companionReact("joy");
        finish();
      }
    };
    addEventListener(ANSWER_EVENT, onAnswer);
    return () => removeEventListener(ANSWER_EVENT, onAnswer);
  }, [showing, goTo, finish]);

  // The stop is the open tip in every mode, so nothing else he noticed
  // pops up over it, and the spotlight sits on its spot. Lively says it in
  // his speech bubble beside him; in Calm and Quiet the bar's bubble below does.
  useEffect(() => {
    if (stop) showTip(SOURCE, stop.tip, stop.lead);
    else setTips(SOURCE, []);
  }, [stop]);

  useEffect(() => () => document.documentElement.removeAttribute("data-touring"), []);

  // Escape ends it; it's gone with the page too.
  useEffect(() => {
    if (!showing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("[aria-modal=true]")) finish();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [showing, finish]);
  useEffect(() => () => setTips(SOURCE, []), []);

  if (!stop || shown === null || shown === "lively") return null;
  return <BarBubble who={who} tip={stop.tip} lead={stop.lead} />;
}

/**
 * Calm and Quiet: his tour bubble, just above the voice bar, its tail
 * pointing down at him in the bar. Same look as Lively's bubble.
 */
function BarBubble({ who, tip, lead }: { who: string; tip: Tip; lead?: string }) {
  const card = useRef<HTMLDivElement>(null);
  /** Where his middle is in the bar, and where the card starts so its tail reaches him. */
  const [at, setAt] = useState<{ tail: number; left: number } | null>(null);
  useEffect(() => {
    const place = () => {
      const home = document.querySelector("[data-voice-dock] [data-companion-home]")?.getBoundingClientRect();
      const width = card.current?.offsetWidth ?? 276;
      if (!home || home.width === 0) return setAt(null);
      const tail = home.left + home.width / 2;
      setAt({ tail, left: Math.min(Math.max(12, tail - 34), innerWidth - width - 12) });
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, []);
  return createPortal(
    <div className="cc-bubble cc-tour-bar" data-on="" data-big="">
      <div
        ref={card}
        key={tip.id}
        className="cc-bubble-card"
        style={at ? { left: at.left } : undefined}
        role="dialog"
        aria-label={`${who}'s tour`}
        aria-live="polite"
      >
        {lead && <span className="cc-bubble-lead">{lead}</span>}
        <b className="cc-bubble-title">{tip.title}</b>
        {tip.text && <p className="cc-bubble-text">{tip.text}</p>}
        <div className="cc-bubble-acts">
          {tip.actions.map((action) => (
            <button key={action.label} type="button" className="cc-bubble-btn" data-primary={action.primary ? "" : undefined} onClick={action.run}>
              {action.label}
            </button>
          ))}
        </div>
      </div>
      {at && (
        <svg className="cc-tour-tail" style={{ left: at.tail - 7 }} viewBox="0 0 22 14" aria-hidden>
          <path className="cc-say-fill" d="M1 0Q8 6 4 14Q13 7 21 0Z" />
          <path className="cc-say-edge" d="M1 0Q8 6 4 14Q13 7 21 0" />
        </svg>
      )}
    </div>,
    document.body,
  );
}
