"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { companionName, useLook } from "@/lib/look";
import { companionReact, companionSay, prefersReducedMotion, useShownMode } from "@/lib/companion/store";
import { findSpot as spotOf, setTips, showTip, spotlight, type Tip, type TipAction } from "@/lib/companion/tips";
import { TOUR, TOUR_MENU_EVENT, pathOf, pickShoot, placeGuide, scrollFor, type TourSpot } from "@/lib/companion/tour";
import { CompanionMark } from "./icons";
import type { ProjectSummary } from "@/lib/types";
import { isPublicPage } from "@/lib/publicPages";

/**
 * The guided tour, told by the companion. It walks you through the app by
 * itself: at each stop it opens the right page, scrolls what it's about
 * into the clear part of the screen, and he says a line or two about it.
 * In Lively he flies beside the spot (never on it) with his speech bubble;
 * in Calm and Quiet a small copy of him hovers beside the spot with the
 * bubble. A glowing outline marks the spot in every mode. You only press
 * Next, Back or End tour. The script is in lib/companion/tour.ts.
 *
 * Two ways it runs:
 * - Fully guided, the first time: everything but the spot is dimmed, and
 *   clicks on the dimmed part do nothing, so the eye goes straight to it.
 * - Semi-guided, every time after ("Take the tour" in the account menu or
 *   Help): no dimming, but the outline and his hovering still point the way.
 *
 * Going to the next stop's page yourself (clicking the spot) carries on;
 * going anywhere else ends the tour. Whether it was seen is kept in this
 * browser only (a convenience, not account data).
 */

const STORAGE_KEY = "cc-walkthrough";
/** Fired by "Take the tour" in the account menu and in Help. */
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

/** Shown and with a size: hidden copies (the phone's tab bar on a computer, say) don't count. */
function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

/**
 * The link you'd tap to get to `target` from here, the way a person would:
 * a tab in the bars first (they're on every page), then a button on the
 * page itself (New shoot on Home, a shoot in the list), then the account
 * menu once it's open. Null when there's none on screen.
 */
function linkTo(target: string, root: ParentNode = document): HTMLElement | null {
  const rank = (el: Element) => (el.closest('[data-guide^="nav-"]') ? 0 : el.closest("[data-top-bar], [data-voice-dock]") ? 1 : el.closest("[role=menu]") ? 3 : 2);
  const links = [...root.querySelectorAll<HTMLElement>(`a[href="${target}"]`)].filter(onScreen);
  return links.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** What a link is called, the way it reads on screen. */
function nameOf(el: HTMLElement): string {
  const words = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim();
  return words.length > 40 ? `${words.slice(0, 38)}…` : words || "this";
}

/** Marks what the tour is about to tap, so the spotlight and the dim's hole can find it. */
const TAP = "[data-cc-tour-tap]";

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
  /** The stop on screen or being opened, for "carry on when you click through". */
  const at = useRef(-1);
  /** Fully guided (dimmed) this run: only when the tour hasn't been seen. */
  const guidedRef = useRef(false);
  /** The dim is up from the first stop on screen until the tour ends (fully guided only). */
  const [dimmed, setDimmed] = useState(false);
  /** The spot the dim's hole follows; kept while moving so the hole glides on. */
  const [hole, setHole] = useState<string | null>(null);
  useEffect(() => {
    pathRef.current = path;
    shownRef.current = shown;
  }, [path, shown]);

  const finish = useCallback((said?: string) => {
    run.current++;
    moving.current = false;
    expected.current = null;
    at.current = -1;
    markSeen();
    document.documentElement.removeAttribute("data-touring");
    dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
    setShowing(null);
    setDimmed(false);
    setHole(null);
    if (said) companionSay(said, 3200);
  }, []);

  /** Points at `el`, says `line`, and waits a moment so you can see what's about to be tapped. */
  const showTap = useCallback(async (el: HTMLElement, line: string, mine: number) => {
    document.querySelectorAll(TAP).forEach((e) => e.removeAttribute("data-cc-tour-tap"));
    el.setAttribute("data-cc-tour-tap", "");
    if (!el.closest("[data-top-bar], [data-voice-dock], [role=menu]")) {
      el.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      await settled(1200);
    }
    if (run.current !== mine) return false;
    setHole(TAP);
    spotlight(TAP, 1600);
    companionSay(line, 1800);
    await wait(prefersReducedMotion() ? 700 : 1300);
    return run.current === mine;
  }, []);

  /**
   * Gets to `target` by tapping, as you would: a tab or button on screen, or
   * through the account menu when that's where it lives. False when there's
   * no way to tap there (the tour then just opens the page).
   */
  const tapThrough = useCallback(
    async (target: string, mine: number): Promise<boolean> => {
      let link = linkTo(target);
      if (!link) {
        const menuButton = document.querySelector<HTMLElement>('[data-guide="account"] button');
        if (!menuButton || !onScreen(menuButton)) return false;
        if (!(await showTap(menuButton, "This one lives in your account menu. Opening it…", mine))) return false;
        dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: true }));
        link = await until(() => {
          const menu = document.querySelector('[data-guide="account"] [role=menu]');
          return menu ? linkTo(target, menu) : null;
        }, 1500);
        if (!link) {
          dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
          return false;
        }
      }
      if (!(await showTap(link, `Tap ${nameOf(link)} to get there.`, mine))) return false;
      link.removeAttribute("data-cc-tour-tap");
      link.click();
      dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
      return true;
    },
    [showTap],
  );

  /** Opens stop `index`: its page, scrolled to its spot. `step` is the way to go when a stop has nothing to show. */
  const goTo = useCallback(
    async (index: number, step: 1 | -1 = 1) => {
      const mine = ++run.current;
      moving.current = true;
      // While touring, the page can scroll far enough to bring its last things up clear of his bubble.
      document.documentElement.setAttribute("data-touring", guidedRef.current ? "guided" : "semi");
      setShowing(null);
      for (let i = index; i >= 0 && i < TOUR.length; i += step) {
        const stop = TOUR[i];
        at.current = i;
        // Only the stop that shows the account menu holds it open.
        dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: !!stop.menu }));
        const target = pathOf(stop.page, shoot.current, pathRef.current);
        if (!target) continue;
        expected.current = target;
        // He taps through the app to get there, the way you would, so you learn the path.
        if (pathRef.current !== target && !(await tapThrough(target, mine))) {
          if (run.current !== mine) return;
          router.push(target);
        }
        if (run.current !== mine) return;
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
            // Calm and Quiet put the bubble under the spot when they can, so its height stays clear below.
            const room = shownRef.current === "lively" ? 96 : 230;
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
        setHole(found.spot.at ?? null);
        if (guidedRef.current) setDimmed(true);
        return;
      }
      if (run.current === mine) finish();
    },
    [finish, router, tapThrough],
  );

  const start = useCallback(async () => {
    // The first time is fully guided; a replay is semi-guided.
    guidedRef.current = !seen();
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

  // Going to the next stop's page yourself (clicking the spot) carries on; anywhere else ends the tour.
  useEffect(() => {
    if (!expected.current || moving.current || path === expected.current) return;
    const next = TOUR[at.current + 1];
    if (next && pathOf(next.page, shoot.current, path) === path) {
      void goTo(at.current + 1);
      return;
    }
    if (at.current === TOUR.length - 1) finish();
    else finish("I'll stop the tour here. Take the tour, in your account menu, plays the tour again any time.");
  }, [path, finish, goTo]);

  // What he says at the stop on screen, with its buttons (they answer through `answer`, below).
  const stop = useMemo(() => {
    if (!showing) return null;
    const { index, spot } = showing;
    const last = index === TOUR.length - 1;
    const say = (move: Answer) => () => answer(move);
    // The way forward is always last, so it sits on the right; End tour sits apart on the left.
    const actions: TipAction[] =
      index === 0
        ? [
            { label: "Not now", run: say("later") },
            { label: "Show me", primary: true, run: say("next") },
          ]
        : [
            ...(last ? [] : [{ label: "End tour", quiet: true, run: say("end") }]),
            { label: "Back", run: say("back") },
            { label: last ? "Done" : "Next", primary: true, run: say(last ? "done" : "next") },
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
      else if (move === "later") finish("Any time. Take the tour is in your account menu.");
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

  // Each stop puts the keyboard on its way forward, so Enter moves on and Tab
  // reaches Back and End tour (Lively's bubble opens once he lands, so it waits).
  useEffect(() => {
    if (!showing) return;
    let stopped = false;
    // This stop's own button: its bubble has this stop's title and is open (not the last stop's, fading out).
    const title = showing.spot.title;
    const forward = () =>
      [...document.querySelectorAll<HTMLElement>("[data-tour-bubble] [data-primary], .cc-bubble-acts[data-tour] [data-primary]")].find((button) => {
        const card = button.closest(".cc-bubble-card");
        const bubble = button.closest(".cc-bubble");
        return (
          button.getBoundingClientRect().width > 0 &&
          card?.querySelector(".cc-bubble-title")?.textContent === title &&
          (!bubble || bubble.hasAttribute("data-on"))
        );
      }) ?? null;
    void until(forward, 6000).then((button) => {
      const typing = document.activeElement?.matches("input, textarea, [contenteditable=true]");
      if (!stopped && button && !typing) button.focus({ preventScroll: true });
    });
    return () => {
      stopped = true;
    };
  }, [showing]);

  return (
    <>
      {dimmed && <TourDim at={hole} />}
      {stop && shown !== null && shown !== "lively" && <SpotGuide who={who} tip={stop.tip} lead={stop.lead} quiet={shown === "quiet"} />}
    </>
  );
}

/** How far the dim's hole reaches past the spot, so his outline around it stays lit. */
const HOLE_PAD = 18;

/**
 * The first, fully guided tour: the whole screen dims except a rounded hole
 * over the spot, and the dimmed part takes the clicks, so only the spot
 * (and his bubble, above the dim) can be used. Between stops the hole
 * glides to the next spot; a stop that only talks closes it.
 */
function TourDim({ at }: { at: string | null }) {
  const veil = useRef<HTMLDivElement>(null);
  const target = useRef(at);
  useEffect(() => {
    target.current = at;
  }, [at]);
  useEffect(() => {
    const still = prefersReducedMotion();
    /** The hole as drawn, in screen coordinates. */
    let now: { x: number; y: number; w: number; h: number } | null = null;
    let last: Element | null = null;
    let drawn = "";
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const el = spotOf(target.current);
      const r = el?.getBoundingClientRect();
      const goal = r && r.width > 0 ? { x: r.left - HOLE_PAD, y: r.top - HOLE_PAD, w: r.width + HOLE_PAD * 2, h: r.height + HOLE_PAD * 2 } : null;
      if (goal && (!now || still || el === last)) {
        // The same spot (scrolling, layout moving): the hole stays right on it.
        now = goal;
      } else if (goal && now) {
        // A new spot: it glides over.
        const k = 0.2;
        now = { x: now.x + (goal.x - now.x) * k, y: now.y + (goal.y - now.y) * k, w: now.w + (goal.w - now.w) * k, h: now.h + (goal.h - now.h) * k };
        if (Math.abs(now.x - goal.x) + Math.abs(now.y - goal.y) + Math.abs(now.w - goal.w) + Math.abs(now.h - goal.h) < 2) now = goal;
      } else if (now) {
        // Nothing to show: it closes toward its middle.
        const w = still ? 0 : now.w * 0.75;
        const h = still ? 0 : now.h * 0.75;
        now = w < 2 ? null : { x: now.x + (now.w - w) / 2, y: now.y + (now.h - h) / 2, w, h };
      }
      if (now === goal) last = el ?? null;
      const W = innerWidth;
      const H = innerHeight;
      let path = `M0 0H${W}V${H}H0Z`;
      if (now) {
        const { x, y, w, h } = now;
        const rad = Math.min(20, w / 2, h / 2);
        const f = (n: number) => n.toFixed(1);
        path += `M${f(x + rad)} ${f(y)}H${f(x + w - rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x + w)} ${f(y + rad)}V${f(y + h - rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x + w - rad)} ${f(y + h)}H${f(x + rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x)} ${f(y + h - rad)}V${f(y + rad)}A${f(rad)} ${f(rad)} 0 0 1 ${f(x + rad)} ${f(y)}Z`;
      }
      if (path !== drawn && veil.current) {
        drawn = path;
        veil.current.style.clipPath = `path(evenodd, "${path}")`;
      }
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, []);
  return createPortal(<div ref={veil} aria-hidden className="cc-tour-dim" />, document.body);
}

/** The size of his small copy that hovers beside the spot in Calm and Quiet. */
const GUIDE_MARK = 44;

/**
 * Calm and Quiet: a small copy of him hovers right beside the spot, leaning
 * toward the spot, with his tour bubble just past him. It follows the spot as
 * the page scrolls, and sits in the middle for a stop that only talks.
 */
function SpotGuide({ who, tip, lead, quiet }: { who: string; tip: Tip; lead?: string; quiet: boolean }) {
  const mark = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const place = () => {
      raf = requestAnimationFrame(place);
      const m = mark.current;
      const c = card.current;
      if (!m || !c) return;
      const el = spotOf(tip.at);
      const r = el?.getBoundingClientRect();
      const free = clearArea();
      const area = { left: 12, right: innerWidth - 12, top: free.top + 8, bottom: free.bottom - 8 };
      const spot = r && r.width > 0 ? { left: r.left - 8, top: r.top - 8, right: r.right + 8, bottom: r.bottom + 8 } : null;
      const size = { width: c.offsetWidth, height: c.offsetHeight };
      const where = placeGuide(spot, size, area, GUIDE_MARK);
      // Whatever happens, the bubble stays readable on screen.
      const cx = Math.min(Math.max(where.card.x, 8), innerWidth - size.width - 8);
      const cy = Math.min(Math.max(where.card.y, 8), innerHeight - size.height - 8);
      m.style.transform = `translate(${where.mark.x.toFixed(1)}px,${where.mark.y.toFixed(1)}px)`;
      c.style.transform = `translate(${cx.toFixed(1)}px,${cy.toFixed(1)}px)`;
      if (m.dataset.side !== where.side) m.dataset.side = where.side;
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [tip.at]);
  return createPortal(
    <div className="cc-tour-guide">
      <div ref={mark} className="cc-tour-mark" data-quiet={quiet ? "" : undefined} aria-hidden>
        <CompanionMark className="h-full w-full" />
      </div>
      <div ref={card} className="cc-tour-card">
        <div key={tip.id} className="cc-bubble-card" role="dialog" aria-label={`${who}'s tour`} aria-live="polite" data-tour-bubble="">
          {lead && <span className="cc-bubble-lead">{lead}</span>}
          <b className="cc-bubble-title">{tip.title}</b>
          {tip.text && <p className="cc-bubble-text">{tip.text}</p>}
          <div className="cc-bubble-acts" data-tour="">
            {tip.actions.map((action) => (
              <button
                key={action.label}
                type="button"
                className="cc-bubble-btn"
                data-primary={action.primary ? "" : undefined}
                data-link={action.quiet ? "" : undefined}
                onClick={action.run}
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
