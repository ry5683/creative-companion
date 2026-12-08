"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { ProjectSummary } from "@/lib/types";
import { ApprovedIcon, ChevronLeftIcon, HomeIcon, SettingsIcon } from "./icons";
import { BACK, FORWARD } from "./PageMotion";
import { isPublicPage } from "@/lib/publicPages";

/**
 * The app's main places, each in one spot: Home (with how many shoots are
 * waiting for your review) and Approved. On a computer they sit in the top bar as icons
 * with names (MainNav). On a phone they sit in the bottom bar, left of
 * the companion (TabsLeft, placed by the voice bar), with Type and
 * Settings on his right (SettingsTab). Calendar lives in the account menu. New shoot has one home:
 * the button on Home, where the shoots it makes show up.
 */

/** Sent when a shoot's posts are approved or unapproved, so the waiting count catches up without a page change. */
export const SHOOTS_CHANGED = "cc-shoots-changed";

/** Home is also where you review: a shoot page counts as being on Home. */
const isHome = (path: string) => path === "/" || path.startsWith("/projects/");
const isApproved = (path: string) => path === "/approved";

/** How many shoots have posts waiting, checked again on each page and when a shoot changes. */
function useWaiting(): number {
  const path = usePathname() ?? "/";
  const [waiting, setWaiting] = useState(0);
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const bump = () => setChanged((n) => n + 1);
    window.addEventListener(SHOOTS_CHANGED, bump);
    return () => window.removeEventListener(SHOOTS_CHANGED, bump);
  }, []);
  useEffect(() => {
    if (isPublicPage(path)) return;
    let live = true;
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(({ projects }) => {
        if (live) setWaiting(projects.filter((p) => p.stage === "drafts").length);
      })
      // Signed out (hosted) the list is refused: no count.
      .catch(() => live && setWaiting(0));
    return () => {
      live = false;
    };
  }, [path, changed]);
  return waiting;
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

/** Home and Approved in the top bar, on screens wider than a phone. */
export function MainNav() {
  const path = usePathname();
  const waiting = useWaiting();
  // Off Home, the Home button turns into a clear way back: outlined, with an arrow.
  const away = path !== null && path !== "/";
  const item = (href: string, label: string, icon: React.ReactNode, here: boolean, guide: string, extra?: React.ReactNode) => (
    <Link
      key={href}
      href={href}
      transitionTypes={href === "/" ? BACK : FORWARD}
      aria-current={here ? "page" : undefined}
      data-guide={guide}
      title={href === "/" && waiting > 0 ? `Home: ${toReviewLabel(waiting)}` : undefined}
      className={href === "/" && away ? "cc-nav cc-nav-back" : "cc-nav"}
    >
      {href === "/" && away && <ChevronLeftIcon className="-mr-1 h-4 w-4" />}
      {icon}
      {label}
      {extra}
    </Link>
  );
  return (
    <nav aria-label="Main" className="hidden min-w-0 items-center gap-0.5 min-[761px]:flex">
      {item("/", "Home", <HomeIcon className="h-[18px] w-[18px]" />, path !== null && isHome(path), "nav-home", <Count n={waiting} />)}
      {item("/approved", "Approved", <ApprovedIcon className="h-[18px] w-[18px]" />, path !== null && isApproved(path), "nav-approved")}
    </nav>
  );
}

/**
 * On a phone, every page but Home shows "‹ Home" in the top bar, beside the
 * logo. The top bar never scrolls away or hides while you type (the bottom
 * bar does), so the way home is always on screen. Computers have Home in
 * the top bar already (MainNav), so this is phones only.
 */
export function BackHome() {
  const path = usePathname();
  if (!path || path === "/" || isPublicPage(path)) return null;
  return (
    <Link href="/" transitionTypes={BACK} data-guide="back-home" className="cc-tback min-[761px]:hidden">
      <ChevronLeftIcon className="h-4 w-4" />
      Home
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

/** The phone bar's left side: Home and Approved. */
export function TabsLeft() {
  const path = usePathname() ?? "";
  const waiting = useWaiting();
  return (
    <>
      <Tab href="/" label="Home" icon={<HomeIcon className="h-[22px] w-[22px]" />} here={isHome(path)} guide="nav-home" extra={<TabCount n={waiting} />} />
      <Tab href="/approved" label="Approved" icon={<ApprovedIcon className="h-[22px] w-[22px]" />} here={isApproved(path)} guide="nav-approved" />
    </>
  );
}


/** The phone bar's last tab: Settings (Calendar is in the account menu). */
export function SettingsTab() {
  const path = usePathname() ?? "";
  return <Tab href="/settings" label="Settings" icon={<SettingsIcon className="h-[22px] w-[22px]" />} here={path === "/settings"} guide="nav-settings" />;
}
