"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { reduceMotion } from "@/lib/access";
import { pageScrollY, scrollPageTo } from "@/lib/pageScroll";
import { glideStripTo, useOneSwipe } from "./sideSwipe";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";

/**
 * A page split into sections that sit side by side, so you move sideways
 * between short sections instead of scrolling one long page (Settings uses
 * it). Three ways to move, all doing the same thing:
 *
 * - the tabs along the top (they stay in view as you scroll down), with
 *   arrow buttons for the section before and after;
 * - the keyboard, the standard tabs way: on a tab, Left and Right move
 *   between sections, Home and End go to the first and last;
 * - a sideways swipe on a phone or a trackpad: the section follows your
 *   finger, and one swipe moves exactly one section, however hard you
 *   flick (useOneSwipe below). It always lands lined up with the edges.
 *
 * Only the section showing can be reached with Tab or a screen reader: the
 * others are `inert` until you move to them. The strip is as tall as the
 * section showing (while you swipe, its height blends between the two), so
 * a short section never leaves an empty page below it.
 *
 * The section showing is kept in the address (#accessibility), so a link
 * or a reload opens the right one. The guided tour finds a spot in a hidden
 * section through [data-section-panel] and taps its tab, like you would.
 */

export interface SideSection {
  /** Used in the address (#id) and the element ids. Lowercase, no spaces. */
  id: string;
  title: string;
  content: ReactNode;
  /** Set to name the tab for the tour (data-guide). */
  guide?: string;
  /** A count shown after the title, in his color (To review 3). */
  count?: number;
}

const tabId = (id: string) => `section-tab-${id}`;
const panelId = (id: string) => `section-${id}`;

/** The section the address asks for (#accessibility, or the id of something inside a section), or the first. */
function fromHash(sections: SideSection[]): number {
  if (typeof location === "undefined") return 0;
  const want = decodeURIComponent(location.hash.slice(1));
  if (!want) return 0;
  let at = sections.findIndex((s) => s.id === want);
  if (at < 0) {
    const inside = document.getElementById(want)?.closest("[data-section-panel]")?.getAttribute("data-section-panel");
    at = sections.findIndex((s) => s.id === inside);
  }
  return at < 0 ? 0 : at;
}

export function SideSections({
  label,
  sections,
  look = "tabs",
}: {
  label: string;
  sections: SideSection[];
  /** "seg": one segmented switch with no arrows (Shoots, as in the Dec 9 preview). "tabs": pills between arrows (Settings). */
  look?: "tabs" | "seg";
}) {
  // The server can't see the address's #section, so the first render is always the first section (the
  // same on both, or hydration fails); the one in the address is chosen before the first paint, below.
  const [active, setActive] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const tabsBar = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeRef = useRef(active);
  /** Where a tab press or key is taking the strip; swipes don't set it. */
  const heading = useRef<number | null>(null);
  const [stickTop, setStickTop] = useState(64);
  const count = sections.length;

  /** Makes the strip as tall as what's showing, blending between two sections mid-swipe. */
  const fitHeight = useCallback(() => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    const panels = [...el.children] as HTMLElement[];
    const pos = Math.min(Math.max(el.scrollLeft / el.clientWidth, 0), panels.length - 1);
    const left = Math.floor(pos);
    const right = Math.min(left + 1, panels.length - 1);
    const share = pos - left;
    const h = (panels[left]?.offsetHeight ?? 0) * (1 - share) + (panels[right]?.offsetHeight ?? 0) * share;
    el.style.height = `${Math.ceil(h)}px`;
  }, []);

  /** Shows section `i`: the tab, the address, and the strip (slid there, or jumped with less motion). */
  const show = useCallback(
    (i: number, how: "slide" | "jump" = "slide") => {
      const el = track.current;
      const next = Math.min(Math.max(i, 0), count - 1);
      activeRef.current = next;
      setActive(next);
      if (!el) return;
      heading.current = next;
      glideStripTo(el, next, how === "jump" || reduceMotion());
      // Scrolled down the page? Come back up to the top of the section.
      const bar = tabsBar.current;
      if (bar) {
        const top = el.getBoundingClientRect().top - bar.offsetHeight - stickTop;
        if (top < 0) scrollPageTo({ top: pageScrollY() + top, behavior: reduceMotion() ? "auto" : "smooth" });
      }
    },
    [count, stickTop],
  );

  // The address keeps the section showing, without adding to the back button's history.
  useEffect(() => {
    const id = sections[active]?.id;
    if (!id || location.hash === `#${id}` || fromHash(sections) === active) return;
    history.replaceState(history.state, "", `#${id}`);
  }, [active, sections]);

  // Opens the section in the address on arrival, and when a link changes the address while here.
  useLayoutEffect(() => {
    // The section in the address, chosen before anything paints, with the strip put straight there.
    const first = fromHash(sections);
    activeRef.current = first;
    // Deliberate: only the browser knows the address, and this runs once, before the first paint.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (first !== 0) setActive(first);
    const el = track.current;
    if (el) el.scrollLeft = activeRef.current * el.clientWidth;
    fitHeight();
    const onHash = () => {
      show(fromHash(sections));
      // A link to a setting inside a section (#companion-voice): once the strip has glided over, bring that setting into view.
      const want = decodeURIComponent(location.hash.slice(1));
      if (!want || sections.some((s) => s.id === want)) return;
      setTimeout(() => document.getElementById(want)?.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" }), reduceMotion() ? 0 : 450);
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
    // Once: the sections are the same for the page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One swipe or trackpad flick moves one section, back or forward.
  useOneSwipe(track, activeRef, show);

  // Swiping: the height follows along, and once the strip comes to rest that section is the one showing.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      // A finger on the strip, or a slide still running: it isn't at rest yet.
      if (el.dataset.moving) return;
      const at = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
      // A tab press slides past the sections in between: they don't count.
      if (heading.current !== null && heading.current !== at) return;
      heading.current = null;
      // Something else nudged the strip (find in page, say): line it back up on the nearest section.
      if (Math.abs(el.scrollLeft - at * el.clientWidth) > 1) glideStripTo(el, at, reduceMotion());
      if (at !== activeRef.current) {
        activeRef.current = at;
        setActive(at);
      }
    };
    const onScroll = () => {
      fitHeight();
      clearTimeout(rest);
      rest = setTimeout(settle, 140);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", settle);
    return () => {
      clearTimeout(rest);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", settle);
    };
  }, [fitHeight]);

  // Anything in a section growing or shrinking (a row opening, the window resizing) refits the strip.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let width = el.clientWidth;
    const fit = new ResizeObserver(() => {
      // A new width (not the height changing mid-swipe) moves the snap points: stay on the section showing.
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        el.scrollLeft = activeRef.current * width;
      }
      fitHeight();
    });
    fit.observe(el);
    for (const panel of el.children) fit.observe(panel);
    return () => fit.disconnect();
  }, [fitHeight, count]);

  // The tabs stick just under the top bar, whatever its height.
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>("[data-top-bar]");
    if (!bar) return;
    const measure = () => setStickTop(bar.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(bar);
    return () => watch.disconnect();
  }, []);

  // The tab showing stays in view in the row of tabs (phones can't fit them all).
  useEffect(() => {
    const row = strip.current;
    const tab = tabs.current[active];
    if (!row || !tab) return;
    const left = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    row.scrollTo({ left: Math.max(0, left), behavior: reduceMotion() ? "auto" : "smooth" });
  }, [active]);

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const to =
      e.key === "ArrowRight" ? active + 1 : e.key === "ArrowLeft" ? active - 1 : e.key === "Home" ? 0 : e.key === "End" ? count - 1 : null;
    if (to === null || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const next = (to + count) % count;
    show(next);
    tabs.current[next]?.focus();
  };

  const prev = sections[active - 1];
  const next = sections[active + 1];
  const arrow =
    "grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[var(--line)] bg-[var(--surface-color)] text-[var(--ink)] transition-opacity hover:border-[var(--ink-muted)] disabled:pointer-events-none disabled:opacity-35";

  return (
    <div className="cc-sections">
      <div
        ref={tabsBar}
        data-companion-avoid=""
        className="sticky z-[4] -mx-2 flex items-center gap-1.5 bg-[var(--ground)] px-2 py-2"
        style={{ top: stickTop }}
      >
        {look === "tabs" && (
          <button type="button" className={arrow} disabled={!prev} aria-label={prev ? `Back to ${prev.title}` : "No section before this one"} onClick={() => show(active - 1)}>
            <ChevronLeftIcon className="h-[18px] w-[18px]" />
          </button>
        )}
        <div
          ref={strip}
          role="tablist"
          aria-label={label}
          className={look === "seg" ? "cc-prog !max-w-none min-w-0 flex-1 min-[900px]:flex-none min-[900px]:w-[30rem]" : "cc-sections-tabs flex min-w-0 flex-1 gap-1 overflow-x-auto"}
        >
          {sections.map((s, i) => (
            <button
              key={s.id}
              ref={(b) => {
                tabs.current[i] = b;
              }}
              id={tabId(s.id)}
              type="button"
              role="tab"
              data-guide={s.guide}
              aria-selected={i === active}
              aria-controls={panelId(s.id)}
              tabIndex={i === active ? 0 : -1}
              onClick={() => show(i)}
              onKeyDown={onTabKey}
              className={look === "seg" ? undefined : "cc-section-tab"}
            >
              {s.title}
              {s.count ? <b className="font-semibold text-[var(--peri)]">{s.count}</b> : null}
            </button>
          ))}
        </div>
        {look === "tabs" && (
          <button type="button" className={arrow} disabled={!next} aria-label={next ? `On to ${next.title}` : "No section after this one"} onClick={() => show(active + 1)}>
            <ChevronRightIcon className="h-[18px] w-[18px]" />
          </button>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {`${sections[active]?.title}, section ${active + 1} of ${count}`}
      </p>

      <div ref={track} className="cc-sections-track">
        {sections.map((s, i) => (
          <div
            key={s.id}
            id={panelId(s.id)}
            role="tabpanel"
            aria-labelledby={tabId(s.id)}
            data-section-panel={s.id}
            inert={i !== active}
            className="cc-section-panel"
          >
            {s.content}
          </div>
        ))}
      </div>
    </div>
  );
}
