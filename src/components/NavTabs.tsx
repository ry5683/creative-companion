"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { ProjectSummary } from "@/lib/types";
import { AccountIcon, ChevronLeftIcon, CompanionMark, HomeIcon, PhotoStackIcon } from "./icons";
import { BACK, FORWARD } from "./PageMotion";
import { isPublicPage } from "@/lib/publicPages";

/**
 * The app's three places, each in one spot, with the same names on a phone
 * and a computer: Home (with how many shoots are waiting for your review),
 * Shoots (every shoot, your approved posts and the calendar, see
 * components/ShootsView.tsx) and You (Teach me, Settings, your plan, help).
 * On a computer Home and Shoots sit in the top bar as icons with names
 * (MainNav), and You is your photo's menu at the top right. On a phone
 * Home and Shoots sit in the bottom bar left of your square (TabsLeft,
 * placed by the voice bar), with Type and You on its right (YouTab).
 */

/** Sent when a shoot's posts are approved or unapproved, so the waiting count catches up without a page change. */
export const SHOOTS_CHANGED = "cc-shoots-changed";

/** Home is also where you review: a shoot page counts as being on Home. */
const isHome = (path: string) => path === "/" || path.startsWith("/projects/");
/** Shoots holds Your shoots, Approved and the calendar (the old /approved and /calendar addresses lead here). */
const isShoots = (path: string) => path === "/shoots" || path === "/approved" || path === "/calendar";
/** Everything about you: the You page and the pages it opens. */
const YOU_PAGES = ["/you", "/settings", "/learning", "/plan", "/replies", "/results", "/report", "/admin"];
const isYou = (path: string) => YOU_PAGES.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * How many shoots have posts waiting. One request per page and change is
 * shared by everything that shows it (the Home count, your square's glow).
 */
let asked: { key: string; count: Promise<number> } | null = null;
function waitingNow(key: string): Promise<number> {
  if (asked?.key !== key) {
    const count = api<{ projects: ProjectSummary[] }>("/api/projects").then(
      ({ projects }) => projects.filter((p) => p.stage === "drafts").length,
    );
    // A failed check is asked again next time, not remembered.
    count.catch(() => {
      if (asked?.count === count) asked = null;
    });
    asked = { key, count };
  }
  return asked.count;
}

/** Bumped by SHOOTS_CHANGED, so a fresh count is asked for. */
let changes = 0;
if (typeof window !== "undefined") window.addEventListener(SHOOTS_CHANGED, () => changes++);

/** How many shoots have posts waiting, and whether that's known yet. Checked again on each page and when a shoot changes. */
export function useWaitingState(): { n: number; loaded: boolean } {
  const path = usePathname() ?? "/";
  const [state, setState] = useState({ n: 0, loaded: false });
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const bump = () => setChanged((n) => n + 1);
    window.addEventListener(SHOOTS_CHANGED, bump);
    return () => window.removeEventListener(SHOOTS_CHANGED, bump);
  }, []);
  useEffect(() => {
    if (isPublicPage(path)) return;
    let live = true;
    waitingNow(`${path}|${changes}`)
      .then((n) => live && setState({ n, loaded: true }))
      // Signed out (hosted) the list is refused: no count.
      .catch(() => live && setState({ n: 0, loaded: false }));
    return () => {
      live = false;
    };
  }, [path, changed]);
  return state;
}

/** How many shoots have posts waiting (0 until known). */
function useWaiting(): number {
  return useWaitingState().n;
}

/**
 * What the number beside Home means, in words: "1 shoot to review".
 * Screen readers hear it, and it's the tooltip on the Home button.
 */
export function toReviewLabel(n: number): string {
  return `${n} ${n === 1 ? "shoot" : "shoots"} to review`;
}

/**
 * The count beside Home in the top bar. A bare "1" didn't say what it
 * counted, so it reads "1 to review". It's keyed by the number, so it
 * pops in again whenever the count changes (still under Less motion).
 */
function Count({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <>
      <span key={n} className="cc-count cc-count-pop" aria-hidden>
        {n} to review
      </span>
      <span className="sr-only">, {toReviewLabel(n)}</span>
    </>
  );
}

/** Home and Shoots in the top bar, on screens wider than a phone. */
export function MainNav() {
  const path = usePathname();
  const waiting = useWaiting();
  const item = (href: string, label: string, icon: React.ReactNode, here: boolean, guide: string, extra?: React.ReactNode) => (
    <Link
      key={href}
      href={href}
      transitionTypes={href === "/" ? BACK : FORWARD}
      aria-current={here ? "page" : undefined}
      data-guide={guide}
      title={href === "/" && waiting > 0 ? `Home: ${toReviewLabel(waiting)}` : undefined}
      className="cc-nav"
    >
      {icon}
      {label}
      {extra}
    </Link>
  );
  return (
    <nav aria-label="Main" className="hidden min-w-0 items-center gap-0.5 min-[761px]:flex">
      {item("/", "Home", <HomeIcon className="h-[18px] w-[18px]" />, path !== null && isHome(path), "nav-home", <Count n={waiting} />)}
      {item("/shoots", "Shoots", <PhotoStackIcon className="h-[18px] w-[18px]" />, path !== null && isShoots(path), "nav-shoots")}
    </nav>
  );
}

/**
 * The logo, top left on every page: it always goes Home (the tour says so).
 * On a phone, off Home, a small arrow slides out beside it, so it reads as
 * the way back without a separate button: the bottom bar's Home tab is
 * the main way, and this one stays on screen while you type (the bottom
 * bar steps aside then). Computers have Home in the top bar (MainNav).
 */
export function HomeMark() {
  // The address is only known in the browser: until then it's the plain logo.
  return (
    <Suspense fallback={<HomeMarkLink away={false} />}>
      <HomeMarkHere />
    </Suspense>
  );
}

function HomeMarkHere() {
  const path = usePathname();
  return <HomeMarkLink away={!!path && path !== "/" && !isPublicPage(path)} />;
}

function HomeMarkLink({ away }: { away: boolean }) {
  return (
    <Link
      href="/"
      transitionTypes={BACK}
      aria-label={away ? "Back to Home" : "Creative Companion, go to Home"}
      title="Go to Home"
      data-guide="logo-home"
      data-away={away ? "" : undefined}
      className="cc-home-mark"
    >
      <ChevronLeftIcon className="cc-home-mark-arrow" />
      <CompanionMark className="h-[30px] w-[30px]" />
    </Link>
  );
}

/** One tab of the phone's bottom bar: an icon over a short name. */
function Tab({ href, label, icon, here, guide, extra }: { href: string; label: string; icon: React.ReactNode; here: boolean; guide: string; extra?: React.ReactNode }) {
  return (
    <Link
      href={href}
      transitionTypes={href === "/" ? BACK : FORWARD}
      aria-current={here ? "page" : undefined}
      data-guide={guide}
      className="cc-tab"
    >
      <span className="relative">
        {icon}
        {extra}
      </span>
      <span className="cc-tab-name">{label}</span>
    </Link>
  );
}

/**
 * The count on the phone's Home tab. The tab is too narrow for words, so it
 * stays a number; screen readers hear "1 shoot to review", and Home's
 * "Waiting for your review" list says what the number means.
 */
function TabCount({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <>
      <span key={n} className="cc-tab-dot cc-count-pop" aria-hidden>
        {n}
      </span>
      <span className="sr-only">, {toReviewLabel(n)}</span>
    </>
  );
}

/** The phone bar's left side: Home and Shoots. */
export function TabsLeft() {
  const path = usePathname() ?? "";
  const waiting = useWaiting();
  return (
    <>
      <Tab href="/" label="Home" icon={<HomeIcon className="h-[22px] w-[22px]" />} here={isHome(path)} guide="nav-home" extra={<TabCount n={waiting} />} />
      <Tab href="/shoots" label="Shoots" icon={<PhotoStackIcon className="h-[22px] w-[22px]" />} here={isShoots(path)} guide="nav-shoots" />
    </>
  );
}


/** The phone bar's last tab: You (Teach me, Settings, your plan, help: everything the computer's account menu holds). */
export function YouTab({ extra }: { extra?: React.ReactNode }) {
  const path = usePathname() ?? "";
  return <Tab href="/you" label="You" icon={<AccountIcon className="h-[22px] w-[22px]" />} here={isYou(path)} guide="nav-you" extra={extra} />;
}
