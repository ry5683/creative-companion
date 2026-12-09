"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { SETUP_PATH, setupDone } from "@/lib/setup";
import { companionName, useLook } from "@/lib/look";
import { companionReact, companionSay, prefersReducedMotion, useShownMode } from "@/lib/companion/store";
import { findSpot as spotOf, setTips, showTip, type Tip, type TipAction } from "@/lib/companion/tips";
import { TAP_PRESS_S, TAP_S, companionTap, noteTapContact, onCompanionTap, tapContact, tapPoint, tapReach, tapSquash, tapVector } from "@/lib/companion/tap";
import { TOUR_FEEDBACK_EVENT, TOUR_MENU_EVENT, tourFor, type TourDevice, type TourPage, type TourStop, goLine, inMenuLine, menuFirstLine, pathOf, sectionLine, placeName, placeGuide, scrollFor, type TourAct, type TourSpot } from "@/lib/companion/tour";
import { useHosted } from "@/lib/useHosted";
import { SAMPLE_KEY, SAMPLE_MADE_EVENT, readingMs, sampleStep } from "@/lib/companion/tourSample";
import { FIRST_SHOOT_KEY } from "@/lib/companion/firstShoot";
import { CompanionMark } from "./icons";
import { playUploadDemo } from "./companion/uploadDemo";
import { playPostDemo } from "./companion/postDemo";
import { TipLegend } from "./companion/TipBody";
import { RESET_KEY, playResetReveal, playSampleReset } from "./companion/resetDemo";
import { canShareFiles, isTouchDevice } from "@/lib/shareToApp";
import { dimPath } from "@/lib/companion/dim";
import { isPublicPage } from "@/lib/publicPages";
import { pageMaxScroll, pageScrollY, scrollPageTo } from "@/lib/pageScroll";

/**
 * The guided tour, told by the companion. It walks you through the app by
 * itself: at each stop it opens the right page, scrolls what it's about
 * into the clear part of the screen, and he says a line or two about it.
 * In Lively he flies beside the spot (never on it) with his speech bubble;
 * in Calm and Quiet a small copy of him hovers beside the spot with the
 * bubble. A glowing outline marks the spot in every mode. You only press
 * Next, Back or End tour. The script is in lib/companion/tour.ts.
 *
 * When getting to a page takes a tap, he does it the way you would, in four
 * beats you can follow: he floats over beside the button, it lights up (he
 * says what he'll tap), he reaches over and presses it (a ripple shows the
 * press), and only then does the page or menu open.
 *
 * The first half is one sample shoot from start to finish (lib/sampleShoot.ts):
 * on New shoot he shows how adding photos looks (uploadDemo.ts) while the
 * sample photos land, fills in the name and note, taps Write, then approves
 * the sample's post. The sample is never counted, never asks the AI, and is
 * deleted when the tour ends (or, if the tab was closed, on the next visit).
 * Whenever he's said something, he leaves time to read it (readingMs)
 * before he taps anything.
 *
 * Two ways it runs:
 * - Fully guided, the first time: everything but the spot is dimmed, and
 *   clicks on the dimmed part do nothing, so the eye goes straight to it.
 * - Semi-guided, every time after ("Take the tour" in the account menu or
 *   Help): no dimming, but the outline and his hovering still point the way.
 *
 * Someone new goes through the setup (/setup) first; finishing or skipping
 * it starts the tour.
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
export function seen(): boolean {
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
    // A screen that's still arriving (invisible until its data is in, see PageMotion) doesn't count yet.
    const el = [...document.querySelectorAll(spot.at)].find((e) => e.getBoundingClientRect().height > 0 && !e.closest(".cc-page[data-waiting]"));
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
    const y = pageScrollY();
    if (Math.abs(y - last) < 1) return;
    last = y;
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

/** Posting goes through the phone's share sheet here (as PostToApp decides), not a QR code. */
function postsFromPhone(): boolean {
  return isTouchDevice() && canShareFiles();
}

/** Pages the account menu (You, under your photo on a computer) links to. */
const MENU_PAGES = new Set(["/learning", "/settings", "/plan", "/replies", "/results", "/report"]);

/** The page stop `i` shows on: its own, or for "here" the page of the stops before it. */
function pageAt(tour: TourStop[], i: number): TourPage {
  for (let j = i; j >= 0; j--) if (tour[j].page !== "here") return tour[j].page;
  return "here";
}

/** Which tour to give: the phone's when the app shows its phone layout (the bottom bar with tabs). */
function deviceNow(): TourDevice {
  return window.matchMedia("(min-width: 761px)").matches ? "computer" : "phone";
}

/**
 * What he says at a spot: the phone tour's own words where it has them.
 * Posting goes by how this browser really posts (share menu or QR code), so
 * the words match what he shows.
 */
function textOf(stop: TourStop, spot: TourSpot, device: TourDevice): string {
  const phone = stop.act === "post" ? postsFromPhone() : device === "phone";
  return phone && spot.phoneText ? spot.phoneText : spot.text;
}

/** The buttons he explains at a spot: the phone tour's own where it has them. */
function legendOf(spot: TourSpot, device: TourDevice): TourSpot["legend"] {
  return device === "phone" && spot.phoneLegend ? spot.phoneLegend : spot.legend;
}

/** The Feedback box the tour opened to show (look only) is on screen. */
const feedbackBoxOpen = () => !!document.querySelector('[data-guide="feedback-box"]');

/** Opens (true) or closes (false) the Feedback box as a look only. */
function showFeedbackBox(open: boolean): void {
  dispatchEvent(new CustomEvent(TOUR_FEEDBACK_EVENT, { detail: open }));
}

/** Set with FIRST_SHOOT_KEY when the page reloads after clearing the sample: go to New shoot once it's back. */
const GO_NEW_KEY = "cc-first-shoot-go";

/** What he calls the link he taps: the page's own name when the link reads as that (a tab with a count, say "Home 2"). */
function tapName(link: HTMLElement, target: string): string {
  const name = nameOf(link);
  const place = placeName(target, false);
  return name.toLowerCase().includes(place.toLowerCase()) ? place : name;
}

/** Marks what the tour is about to tap, so the spotlight and the dim's hole can find it. */
const TAP = "[data-cc-tour-tap]";

/** He has floated over beside the spot and his bubble with `title` is showing (Lively's bubble, or the Calm and Quiet guide). */
function landed(title: string): true | null {
  for (const el of document.querySelectorAll(".cc-bubble-title")) {
    if (el.textContent !== title) continue;
    if (el.closest(".cc-bubble[data-on]") || el.closest(".cc-tour-guide[data-landed]")) return true;
  }
  return null;
}

/**
 * A ripple where he pressed (where his head met the button, tap.ts), and
 * the button pressing in under him, so the tap reads even at a glance.
 */
function pressMark(el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  const hit = tapContact();
  const dot = document.createElement("div");
  dot.className = "cc-tap-ripple";
  dot.setAttribute("aria-hidden", "true");
  dot.style.left = `${(hit?.x ?? r.left + r.width / 2).toFixed(1)}px`;
  dot.style.top = `${(hit?.y ?? r.top + r.height / 2).toFixed(1)}px`;
  document.body.append(dot);
  setTimeout(() => dot.remove(), 900);
  el.setAttribute("data-cc-tour-pressed", "");
  setTimeout(() => el.removeAttribute("data-cc-tour-pressed"), 260);
}

/** Where the Calm and Quiet guide was last, so it floats on from there to the next spot (it starts at the bar). */
let guideAt: { x: number; y: number; cx: number; cy: number } | null = null;

/** Waits for the page address on the client, so pages around it still render ahead of time. */
export function Walkthrough() {
  return (
    <Suspense fallback={null}>
      <Tour />
    </Suspense>
  );
}

/**
 * The stop on screen, with what the bubble needs from the tour being given
 * (kept here so drawing it never reads the tour's ref).
 */
type Showing = { index: number; spot: TourSpot; id: string; text: string; legend: TourSpot["legend"]; of: number; taps: boolean };

/** What a button in his tour bubble asks for. */
type Answer = "next" | "back" | "end" | "done" | "later" | "first";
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
  /** The tour being given: the phone\'s or the computer\'s, picked when the tour starts. */
  const device = useRef<TourDevice>("computer");
  // Online stops (your plan) are left out of the tour on your own computer.
  const hosted = useHosted();
  const tourRef = useRef<TourStop[]>(tourFor("computer"));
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
  /** What he says beside a button he's about to tap, on the way to a stop. */
  const [tapping, setTapping] = useState<Tip | null>(null);
  const taps = useRef(0);
  useEffect(() => {
    pathRef.current = path;
    shownRef.current = shown;
  }, [path, shown]);

  /** Deletes the sample shoot (leaving its page first, so the page doesn't break under you). */
  const tidySample = useCallback(
    (done = false) => {
      let left: string | null = null;
      try {
        left = localStorage.getItem(SAMPLE_KEY);
      } catch {
        // Private windows: the tour still knows its own sample.
      }
      const id = shoot.current ?? left;
      shoot.current = null;
      if (!id) return;
      const forget = () => {
        try {
          if (localStorage.getItem(SAMPLE_KEY) === id) localStorage.removeItem(SAMPLE_KEY);
        } catch {
          // Nothing to tidy then.
        }
      };
      const remove = api(`/api/projects/sample?id=${encodeURIComponent(id)}`, { method: "DELETE" }).then(forget);
      // On the sample's own page there's nothing to show going: back Home, and it goes quietly.
      if (pathRef.current === `/projects/${id}`) {
        router.push("/");
        void remove.catch(() => undefined);
        return;
      }
      // Anything on screen still showing the sample (Home's review button, Approved's rows)
      // visibly breaks apart, and the page reloads fresh, so the sample is really gone from view.
      const showing = [...document.querySelectorAll(`a[href="/projects/${id}"]`)].some(onScreen);
      if (!done && !showing) {
        void remove.catch(() => undefined);
        return;
      }
      if (done) companionSay("Poof! Clearing the sample away…", 2200);
      void Promise.all([remove.catch(() => undefined), playSampleReset(id, prefersReducedMotion())]).then(() => {
        try {
          sessionStorage.setItem(RESET_KEY, done ? "done" : "end");
        } catch {
          // The page still reloads fresh; he just won't say so.
        }
        location.replace(pathRef.current);
      });
    },
    [router],
  );

  const finish = useCallback((said?: string, done = false) => {
    run.current++;
    moving.current = false;
    expected.current = null;
    at.current = -1;
    markSeen();
    // New shoot puts back what the tour filled in, and the sample shoot goes.
    sampleStep({ step: "clear" });
    tidySample(done);
    document.documentElement.removeAttribute("data-touring");
    dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
    if (feedbackBoxOpen()) showFeedbackBox(false);
    setShowing(null);
    setTapping(null);
    setDimmed(false);
    setHole(null);
    guideAt = null;
    document.querySelectorAll(TAP).forEach((e) => e.removeAttribute("data-cc-tour-tap"));
    if (said) companionSay(said, 3200);
  }, [tidySample]);

  /**
   * Shows what he's about to tap: the button lights up, he floats over
   * beside it and says `line`, and it waits a moment so you can read it.
   * False when the tour moved on meanwhile.
   */
  const showTap = useCallback(async (el: HTMLElement, line: string, mine: number) => {
    document.querySelectorAll(TAP).forEach((e) => e.removeAttribute("data-cc-tour-tap"));
    el.setAttribute("data-cc-tour-tap", "");
    if (!el.closest("[data-top-bar], [data-voice-dock], [role=menu]")) {
      el.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      await settled(1200);
    }
    if (run.current !== mine) return false;
    setHole(TAP);
    // A tip about the button: it lights up in every mode, and he floats over beside it.
    setTapping({ id: `tour-tap-${++taps.current}`, title: line, at: TAP, actions: [], only: true, stay: true });
    await until(() => landed(line), 3500);
    if (run.current !== mine) return false;
    // Time to read what he said before he presses.
    await wait(readingMs(line));
    return run.current === mine;
  }, []);

  /** He says `line` with nothing to tap (where he's taking you), and leaves time to read it. False when the tour moved on. */
  const announce = useCallback(async (line: string, mine: number) => {
    setTapping({ id: `tour-say-${++taps.current}`, title: line, actions: [], only: true, stay: true });
    await until(() => landed(line), 3500);
    if (run.current !== mine) return false;
    await wait(readingMs(line));
    return run.current === mine;
  }, []);

  /** He presses `el` (tap.ts): the ripple at the moment he touches it, then `then` opens what it opens. */
  const press = useCallback(async (el: HTMLElement, mine: number, then: () => void) => {
    companionTap(TAP);
    await wait(TAP_PRESS_S * 1000);
    if (run.current !== mine) return false;
    pressMark(el);
    // He's back where he hovered, and then it opens: the press comes first, so you see why it opened.
    await wait((TAP_S - TAP_PRESS_S) * 1000);
    if (run.current !== mine) return false;
    el.removeAttribute("data-cc-tour-tap");
    setTapping(null);
    then();
    return true;
  }, []);

  /**
   * Gets to `target` by tapping, as you would: a tab or button on screen, or
   * through the account menu when that's where it lives. False when there's
   * no way to tap there (the tour then just opens the page).
   */
  const tapThrough = useCallback(
    async (target: string, mine: number): Promise<boolean> => {
      let link = linkTo(target);
      let line = link ? goLine(target, tapName(link, target)) : "";
      // Only pages that live in the account menu are worth opening the menu for.
      if (!link && !MENU_PAGES.has(target)) return false;
      if (!link) {
        const menuButton = document.querySelector<HTMLElement>('[data-guide="account"] button');
        if (!menuButton || !onScreen(menuButton)) return false;
        if (!(await showTap(menuButton, menuFirstLine(target), mine))) return false;
        if (!(await press(menuButton, mine, () => dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: true }))))) return false;
        link = await until(() => {
          const menu = document.querySelector('[data-guide="account"] [role=menu]');
          return menu ? linkTo(target, menu) : null;
        }, 1500);
        if (!link) {
          dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
          return false;
        }
        line = inMenuLine(target, tapName(link, target));
      }
      if (!(await showTap(link, line, mine))) return false;
      const chosen = link;
      return press(chosen, mine, () => {
        chosen.click();
        dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
      });
    },
    [showTap, press],
  );

  /** The account menu is open on screen. */
  const menuOpen = () => !!document.querySelector('[data-guide="account"] [role=menu]');

  /** He taps the account button, so you see where the menu lives, and the menu opens. False when he couldn't. */
  const openMenu = useCallback(
    async (mine: number) => {
      const button = document.querySelector<HTMLElement>('[data-guide="account"] button');
      if (!button || !onScreen(button)) return false;
      if (!(await showTap(button, "I'll tap your account button, up here, to open your account menu.", mine))) return false;
      return press(button, mine, () => dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: true })));
    },
    [showTap, press],
  );

  /**
   * The sample's post, once approved: Instagram picked in the preview, and
   * how posting goes. On a computer he taps Post to Instagram so the real
   * QR code shows, then a phone scans the code and posts (postDemo.ts). On a
   * phone the demo starts from the Post button itself, which he doesn't
   * really press (that would open the real share sheet).
   */
  const showPosting = useCallback(
    async (spot: Element | null, said: string, mine: number) => {
      if (!(spot instanceof HTMLElement)) return;
      const insta = [...document.querySelectorAll<HTMLElement>('[data-guide="post-preview"] [aria-label="Platforms"] button')].find(
        (b) => b.textContent?.trim() === "Instagram",
      );
      if (insta && insta.getAttribute("aria-pressed") !== "true") insta.click();
      await wait(readingMs(said));
      if (run.current !== mine) return;
      const button = await until(() => spot.querySelector<HTMLElement>('[data-post-button="instagram:post"]:not(:disabled)'), 6000);
      if (!button || run.current !== mine) return;
      const caption = button.dataset.caption ?? "";
      const reduced = prefersReducedMotion();
      if (postsFromPhone()) {
        if (!reduced) await playPostDemo(null, { alive: () => run.current === mine, phone: true, caption });
        return;
      }
      let qr = spot.querySelector<HTMLElement>("[data-post-qr] [data-qr]");
      if (!qr) {
        button.setAttribute("data-cc-tour-tap", "");
        if (!(await press(button, mine, () => button.click()))) return;
        qr = await until(() => spot.querySelector<HTMLElement>("[data-post-qr] [data-qr]"), 5000);
      }
      if (!qr || run.current !== mine) return;
      qr.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      await settled(1200);
      if (run.current !== mine || reduced) return;
      await playPostDemo(qr, { alive: () => run.current === mine, phone: false, caption });
    },
    [press],
  );

  /**
   * The account menu stop: each line of the menu lights up in turn, about
   * as fast as he names them, so your eye follows down the menu once.
   */
  const sweepMenu = useCallback(async (said: string, mine: number) => {
    const items = [...document.querySelectorAll<HTMLElement>('[data-guide="account"] [role=menu] [data-menu-item]')].filter(onScreen);
    if (!items.length) return;
    const each = Math.min(1100, Math.max(500, readingMs(said) / items.length));
    for (const item of items) {
      if (run.current !== mine) break;
      item.setAttribute("data-cc-tour-lit", "");
      await wait(each);
      item.removeAttribute("data-cc-tour-lit");
    }
  }, []);

  /** What he does on New shoot once a stop shows: plays the upload, or fills in a field of the sample. */
  const act = useCallback(async (what: TourAct, el: Element | null, said: string, mine: number) => {
    // His bubble lands first, so your eyes are on the spot when he starts filling it in.
    await wait(prefersReducedMotion() ? 0 : 900);
    // Moved on before the photos went in (Next pressed early): they go in all the same, while the tour runs.
    const addAnyway = () => {
      if (at.current >= 0 && !document.querySelector("[data-photo-key]")) sampleStep({ step: "photos" });
    };
    if (run.current !== mine) return what === "upload" ? addAnyway() : undefined;
    if (what === "post") return void (await showPosting(el, said, mine));
    if (what === "menu") return void (await sweepMenu(said, mine));
    if (what !== "upload") return sampleStep({ step: what });
    // The upload taps and drags, over where his words are: time to read them first.
    await wait(readingMs(said));
    // Already there (Back to this stop): nothing to show again.
    if (run.current !== mine || document.querySelector("[data-photo-key]") || !(el instanceof HTMLElement)) return addAnyway();
    await playUploadDemo(el, {
      alive: () => run.current === mine,
      reduced: prefersReducedMotion(),
      onOver: (on) => sampleStep({ step: "over", on }),
      onDrop: () => sampleStep({ step: "photos" }),
    });
    // Cut short (Next pressed mid-way): the photos go in all the same.
    if (run.current !== mine) addAnyway();
  }, [showPosting, sweepMenu]);

  /**
   * Going Back to stop `i` on `target`: the sample is put back the way it was
   * at that stop. On New shoot the form empties and what came before the stop
   * is filled in again (the stop's own step then plays as it did); on the
   * sample's page, back before Approve, the approval is undone.
   */
  const rewind = useCallback(async (i: number, target: string) => {
    const tour = tourRef.current;
    if (target === "/new") {
      sampleStep({ step: "clear" });
      await wait(350);
      const before = tour.slice(0, i).filter((s) => pageAt(tour, tour.indexOf(s)) === "/new" && s.act && s.act !== "post");
      for (const s of before) sampleStep({ step: s.act === "upload" ? "photos" : (s.act as "name" | "make" | "note") });
      if (before.some((s) => s.act === "upload")) await until(() => (document.querySelectorAll("[data-photo-key]").length >= 4 ? true : null), 4000);
      await wait(before.length ? 700 : 0);
      return;
    }
    const approve = tour.findIndex((s) => s.id === "shoot-review");
    if (target.startsWith("/projects/") && approve >= 0 && i <= approve) {
      const undo = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Undo approval" && onScreen(b));
      if (undo) {
        undo.click();
        await until(() => (document.querySelector('[data-guide="review"] [data-approve]') ? true : null), 3000);
      }
    }
  }, []);

  /** Opens stop `index`: its page, scrolled to its spot. `step` is the way to go when a stop has nothing to show. */
  const goTo = useCallback(
    async (index: number, step: 1 | -1 = 1) => {
      const mine = ++run.current;
      moving.current = true;
      // While touring, the page can scroll far enough to bring its last things up clear of his bubble.
      document.documentElement.setAttribute("data-touring", guidedRef.current ? "guided" : "semi");
      setShowing(null);
      setTapping(null);
      for (let i = index; i >= 0 && i < tourRef.current.length; i += step) {
        const stop = tourRef.current[i];
        at.current = i;
        // "here" means the page of the stops before it, so going Back lands where the stop first showed.
        const target = pathOf(pageAt(tourRef.current, i), shoot.current, pathRef.current);
        if (!target) continue;
        expected.current = target;
        if (!stop.menu && pathRef.current === target) dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
        // The Feedback box is only up for its own stop (Back or Next away puts the box down).
        if (!stop.feedbackBox && feedbackBoxOpen()) {
          showFeedbackBox(false);
          await wait(prefersReducedMotion() ? 160 : 300);
          if (run.current !== mine) return;
        }
        // He taps through the app to get there, the way you would, so you learn the path
        // (from an open menu, straight to the item in the menu).
        if (pathRef.current !== target && !(await tapThrough(target, mine))) {
          if (run.current !== mine) return;
          dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: false }));
          // Nothing to tap there: he still says where he's taking you before you go.
          if (!(await announce(goLine(target), mine))) return;
          setTapping(null);
          router.push(target);
        }
        if (run.current !== mine) return;
        const arrived = await until(() => (pathRef.current === target ? true : null), 8000);
        if (run.current !== mine) return;
        if (!arrived) continue;
        // The welcome plays first, and the page needs a moment to load what he points at.
        await until(() => (document.querySelector(".cc-hello") ? null : true), 20000);
        // Going Back: the page goes back to how it was at this stop, so you see it done again.
        if (step === -1) await rewind(i, target);
        if (run.current !== mine) return;
        if (stop.menu && !menuOpen()) {
          // The menu stops hold the account menu open; he taps the menu open the first time.
          if (!(await openMenu(mine))) {
            if (run.current !== mine) return;
            dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: true }));
          }
          await until(() => (menuOpen() ? true : null), 1500);
        }
        // Back to the Feedback box's stop: the box opens again, just as it was.
        if (stop.feedbackBox && !feedbackBoxOpen()) {
          // No Feedback button (not set up yet, see FeedbackButton): no box to show either.
          if (!document.querySelector('[data-guide="feedback"]')) continue;
          showFeedbackBox(true);
        }
        if (run.current !== mine) return;
        const found = await until(() => findSpot(stop.spots), 5000);
        if (run.current !== mine) return;
        if (!found) continue;
        // The spot is in a section of the page that isn't showing (Settings' side-by-side sections): he taps its tab first.
        const panel = found.el?.closest<HTMLElement>("[data-section-panel]");
        if (panel?.inert) {
          const tab = document.getElementById(panel.getAttribute("aria-labelledby") ?? "");
          if (tab && onScreen(tab)) {
            if (!(await showTap(tab, sectionLine(tab.textContent?.trim() || "this part"), mine))) return;
            if (!(await press(tab, mine, () => tab.click()))) return;
            await until(() => (panel.inert ? null : true), 2500);
            // The section slides in sideways: let it land before he points.
            await wait(prefersReducedMotion() ? 50 : 500);
            if (run.current !== mine) return;
          }
        }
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
              { scrollY: pageScrollY(), top: area.top, bottom: area.bottom, maxScroll: pageMaxScroll() },
              room,
            );
            if (Math.abs(top - pageScrollY()) <= 24) break;
            scrollPageTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
            await settled(1400);
            await wait(250);
          }
        }
        if (run.current !== mine) return;
        moving.current = false;
        const tour = tourRef.current;
        setShowing({
          index: i,
          spot: found.spot,
          id: stop.id,
          text: textOf(stop, found.spot, device.current),
          legend: legendOf(found.spot, device.current),
          of: tour.length - 1,
          taps: !!stop.tap,
        });
        setHole(found.spot.at ?? null);
        if (guidedRef.current) setDimmed(true);
        if (stop.act) void act(stop.act, found.el, textOf(stop, found.spot, device.current), mine);
        return;
      }
      if (run.current === mine) finish();
    },
    [finish, router, tapThrough, openMenu, act, announce, rewind, showTap, press],
  );

  /**
   * Next on a stop that taps something (Write, Approve): he says what he'll
   * tap, leaves time to read it, taps, and waits for what it opens before
   * the next stop.
   */
  const tapAndGo = useCallback(
    async (index: number) => {
      const stop = tourRef.current[index];
      const mine = ++run.current;
      moving.current = true;
      setShowing(null);
      const el = stop.tap ? [...document.querySelectorAll<HTMLElement>(stop.tap.at)].find(onScreen) : undefined;
      if (stop.tap && el) {
        if (!(await showTap(el, stop.tap.line, mine))) return;
        // Feedback: the box opens as a look only, so nothing can be sent from the tour.
        if (!(await press(el, mine, () => (stop.id === "feedback" ? showFeedbackBox(true) : el.click())))) return;
        if (stop.id === "new-write") {
          // The sample shoot is made and opens; the next stop is on its page.
          await until(() => (shoot.current && pathRef.current === `/projects/${shoot.current}` ? true : null), 10000);
        } else {
          // A moment for what the tap did (the approval, the post button) to show.
          await wait(1200);
        }
        if (run.current !== mine) return;
      }
      void goTo(index + 1);
    },
    [goTo, showTap, press],
  );

  const start = useCallback(async () => {
    // The first time is fully guided; a replay is semi-guided.
    guidedRef.current = !seen();
    device.current = deviceNow();
    tourRef.current = tourFor(device.current, hosted);
    // A fresh sample each run: New shoot makes the sample, replacing any left over.
    shoot.current = null;
    void goTo(0);
  }, [goTo, hosted]);

  // New shoot made the sample shoot: its page is where the shoot stops happen.
  useEffect(() => {
    const onMade = (event: Event) => {
      const made = (event as CustomEvent<string>).detail;
      // Back past Write and Write again makes a fresh sample: the old one goes.
      const old = shoot.current;
      if (old && old !== made) void api(`/api/projects/sample?id=${encodeURIComponent(old)}`, { method: "DELETE" }).catch(() => undefined);
      shoot.current = made;
    };
    addEventListener(SAMPLE_MADE_EVENT, onMade);
    return () => removeEventListener(SAMPLE_MADE_EVENT, onMade);
  }, []);

  // First visit: start (after the welcome), but never on the public pages. Help starts it again any time.
  useEffect(() => {
    // Back from the reset that cleared the sample: the cover shrinks away from the fresh page.
    let reset: string | null = null;
    try {
      reset = sessionStorage.getItem(RESET_KEY);
      sessionStorage.removeItem(RESET_KEY);
    } catch {
      // Nothing to reveal.
    }
    let goNew = false;
    try {
      goNew = sessionStorage.getItem(GO_NEW_KEY) === "1";
      sessionStorage.removeItem(GO_NEW_KEY);
    } catch {
      // Stays Home.
    }
    if (reset && goNew) {
      const reveal = playResetReveal(prefersReducedMotion());
      document.documentElement.removeAttribute("data-cc-reset");
      void reveal.then(() => router.push("/new"));
    } else if (reset) {
      const reveal = playResetReveal(prefersReducedMotion());
      document.documentElement.removeAttribute("data-cc-reset");
      void reveal.then(() =>
        companionSay(
          reset === "done"
            ? "All clean! The sample's gone. Ready for a real one? Tap \u201cNew shoot\u201d."
            : "The sample's gone. \u201cTake the tour\u201d, in your account menu, plays the tour again any time.",
          4200,
        ),
      );
    }
    const replay = () => void start();
    window.addEventListener(WALKTHROUGH_EVENT, replay);
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!seen() && !isPublicPage(pathRef.current))
      timer = setTimeout(() => {
        // Someone new sets the app up first (/setup); finishing it starts the tour.
        if (!setupDone()) {
          if (pathRef.current !== SETUP_PATH) router.replace(SETUP_PATH);
        } else if (pathRef.current !== SETUP_PATH) replay();
      }, 1200);
    // A sample shoot left behind (the tab closed mid-tour) is tidied away on the next visit.
    else if (!isPublicPage(pathRef.current)) tidySample();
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
    const next = tourRef.current[at.current + 1];
    if (next && pathOf(next.page, shoot.current, path) === path) {
      void goTo(at.current + 1);
      return;
    }
    if (at.current === tourRef.current.length - 1) finish();
    else finish("I'll stop the tour here. \u201cTake the tour\u201d, in your account menu, plays the tour again any time.");
  }, [path, finish, goTo]);

  // What he says at the stop on screen, with its buttons (they answer through `answer`, below).
  const stop = useMemo(() => {
    if (!showing) return null;
    const { index, spot, of } = showing;
    const last = index === of;
    const say = (move: Answer) => () => answer(move);
    // The way forward is always last, so it sits on the right; End tour sits apart on the left.
    const actions: TipAction[] =
      index === 0
        ? [
            { label: "Not now", run: say("later") },
            { label: "Show me", primary: true, run: say("next") },
          ]
        : last
          ? [
              { label: "Back", run: say("back") },
              { label: "I'll look around", run: say("done") },
              // Straight into a real shoot, with a hint at each step (FirstShootHints).
              { label: "Make my first shoot", primary: true, run: say("first") },
            ]
          : [
              { label: "End tour", quiet: true, run: say("end") },
              // Back always works: going back past a tap (Write, Approve) puts the sample back as it was.
              { label: "Back", run: say("back") },
              { label: "Next", primary: true, run: say("next") },
            ];
    const tip: Tip = { id: showing.id, title: spot.title, text: showing.text, legend: showing.legend, at: spot.at, actions, only: true, stay: true };
    return { tip, lead: index === 0 ? undefined : `Tour · ${index} of ${of}` };
  }, [showing]);

  // A button in his bubble was pressed.
  useEffect(() => {
    if (!showing) return;
    const { index, taps } = showing;
    const onAnswer = (event: Event) => {
      const move = (event as CustomEvent<Answer>).detail;
      if (move === "next") void (taps ? tapAndGo(index) : goTo(index + 1));
      else if (move === "back") void goTo(index - 1, -1);
      else if (move === "later") finish("Any time. \u201cTake the tour\u201d is in your account menu.");
      else if (move === "first") {
        companionReact("joy");
        let sample: string | null = shoot.current;
        try {
          localStorage.setItem(FIRST_SHOOT_KEY, "on");
          sample ??= localStorage.getItem(SAMPLE_KEY);
          // Clearing the sample reloads the page; New shoot opens once the page is back.
          if (sample) sessionStorage.setItem(GO_NEW_KEY, "1");
        } catch {
          // Private windows: New shoot still opens, just without the hints.
        }
        finish(undefined, true);
        if (!sample) router.push("/new");
      } else {
        if (move === "done") companionReact("joy");
        finish(undefined, move === "done");
      }
    };
    addEventListener(ANSWER_EVENT, onAnswer);
    return () => removeEventListener(ANSWER_EVENT, onAnswer);
  }, [showing, goTo, finish, tapAndGo, router]);

  // The stop is the open tip in every mode, so nothing else he noticed
  // pops up over it, and the spotlight sits on its spot. Lively says it in
  // his speech bubble beside him; in Calm and Quiet the bar's bubble below does.
  // On the way to a stop, the button he's about to tap is the open tip instead.
  const said = useMemo(() => stop ?? (tapping ? { tip: tapping, lead: undefined } : null), [stop, tapping]);
  useEffect(() => {
    if (said) showTip(SOURCE, said.tip, said.lead);
    else setTips(SOURCE, []);
  }, [said]);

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
          (!bubble || bubble.hasAttribute("data-on")) &&
          !button.closest(".cc-tour-guide:not([data-landed])")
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
      {said && shown !== null && shown !== "lively" && <SpotGuide who={who} tip={said.tip} lead={said.lead} quiet={shown === "quiet"} />}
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
      const path = dimPath(innerWidth, innerHeight, now);
      if (path !== drawn && veil.current) {
        drawn = path;
        veil.current.style.clipPath = path;
      }
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, []);
  return createPortal(<div ref={veil} aria-hidden className="cc-tour-dim" />, document.body);
}

/** The size of his small copy that hovers beside the spot in Calm and Quiet. */
const GUIDE_MARK = 44;

/** Where his small copy starts the first time: on his mark in the bar, so he visibly floats out from home. */
function barMark(): { x: number; y: number } | null {
  const home = [...document.querySelectorAll("[data-companion-home]")].find(onScreen);
  const r = home?.getBoundingClientRect();
  return r ? { x: r.left + r.width / 2 - GUIDE_MARK / 2, y: r.top + r.height / 2 - GUIDE_MARK / 2 } : null;
}

/**
 * Calm and Quiet: a small copy of him floats over and hovers right beside
 * the spot, leaning toward the spot, with his tour bubble just past him
 * (the bubble shows once he's there). It follows the spot as the page
 * scrolls, and sits in the middle for a stop that only talks. When the tour
 * taps something, he reaches over and presses it (tap.ts).
 */
function SpotGuide({ who, tip, lead, quiet }: { who: string; tip: Tip; lead?: string; quiet: boolean }) {
  const guide = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  /** When his tap started (performance.now() ms), while he's tapping. */
  const tapAt = useRef<number | null>(null);
  useEffect(() => onCompanionTap(() => void (tapAt.current = performance.now())), []);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const still = prefersReducedMotion();
    guide.current?.removeAttribute("data-landed");
    let steady = 0;
    const place = () => {
      raf = requestAnimationFrame(place);
      const g = guide.current;
      const m = mark.current;
      const c = card.current;
      if (!g || !m || !c) return;
      const t = performance.now();
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const el = spotOf(tip.at);
      const r = el?.getBoundingClientRect();
      const free = clearArea();
      const area = { left: 12, right: innerWidth - 12, top: free.top + 8, bottom: free.bottom - 8 };
      const spot = r && r.width > 0 ? { left: r.left - 8, top: r.top - 8, right: r.right + 8, bottom: r.bottom + 8 } : null;
      const size = { width: c.offsetWidth, height: c.offsetHeight };
      const where = placeGuide(spot, size, area, GUIDE_MARK);
      // Whatever happens, the bubble stays readable on screen.
      const goal = {
        x: where.mark.x,
        y: where.mark.y,
        cx: Math.min(Math.max(where.card.x, 8), innerWidth - size.width - 8),
        cy: Math.min(Math.max(where.card.y, 8), innerHeight - size.height - 8),
      };
      // He floats over from where he was (his mark in the bar, the first time); with less motion asked for, he's just there.
      if (!guideAt) {
        const home = still ? null : barMark();
        guideAt = home ? { x: home.x, y: home.y, cx: goal.cx, cy: goal.cy } : { ...goal };
      }
      const now = guideAt;
      const k = still ? 1 : 1 - Math.exp(-dt * 7);
      now.x += (goal.x - now.x) * k;
      now.y += (goal.y - now.y) * k;
      now.cx += (goal.cx - now.cx) * k;
      now.cy += (goal.cy - now.cy) * k;
      // Landed once he has been right there for a few frames (the bubble's size can settle a frame late, moving his spot).
      steady = Math.hypot(goal.x - now.x, goal.y - now.y) < 3 ? steady + 1 : 0;
      if (steady >= 6 && !g.hasAttribute("data-landed")) {
        now.cx = goal.cx;
        now.cy = goal.cy;
        g.setAttribute("data-landed", "");
      }
      // His tap: he reaches over to the spot, presses into it, and comes back.
      let tx = 0;
      let ty = 0;
      let squash = 1;
      const e = tapAt.current === null ? -1 : (t - tapAt.current) / 1000;
      if (e >= 0 && e < TAP_S && r && r.width > 0 && !still) {
        const v = tapVector(now.x + GUIDE_MARK / 2, now.y + GUIDE_MARK / 2, GUIDE_MARK / 2, r);
        // Where his head meets the button: the press ripple shows there.
        const hit = tapPoint(now.x + GUIDE_MARK / 2, now.y + GUIDE_MARK / 2, r);
        noteTapContact(hit.x, hit.y);
        tx = v.dx * tapReach(e);
        ty = v.dy * tapReach(e);
        squash = tapSquash(e);
      } else if (e >= TAP_S) tapAt.current = null;
      m.style.transform = `translate(${(now.x + tx).toFixed(1)}px,${(now.y + ty).toFixed(1)}px) scale(${(2 - squash).toFixed(3)},${squash.toFixed(3)})`;
      c.style.transform = `translate(${now.cx.toFixed(1)}px,${now.cy.toFixed(1)}px)`;
      m.toggleAttribute("data-tapping", e >= 0 && e < TAP_S);
      if (m.dataset.side !== where.side) m.dataset.side = where.side;
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [tip.at, tip.id]);
  return createPortal(
    <div ref={guide} className="cc-tour-guide">
      <div ref={mark} className="cc-tour-mark" data-quiet={quiet ? "" : undefined} aria-hidden>
        <CompanionMark className="h-full w-full" />
      </div>
      <div ref={card} className="cc-tour-card">
        <div key={tip.id} className="cc-bubble-card" role="dialog" aria-label={`${who}'s tour`} aria-live="polite" data-tour-bubble="">
          {lead && <span className="cc-bubble-lead">{lead}</span>}
          <b className="cc-bubble-title">{tip.title}</b>
          {tip.text && <p className="cc-bubble-text">{tip.text}</p>}
          <TipLegend legend={tip.legend} />
          {tip.actions.length > 0 && (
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
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
