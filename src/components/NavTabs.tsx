"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { ProjectSummary } from "@/lib/types";
import { ApprovedIcon, HomeIcon, PlusIcon } from "./icons";
import { BACK, FORWARD } from "./PageMotion";
import { isPublicPage } from "@/lib/publicPages";

/**
 * The app's main places, each in one spot: Home (with how many shoots are
 * waiting) and Approved. On a computer they sit in the top bar as icons
 * with names (MainNav). On a phone they sit in the bottom bar with New
 * shoot, either side of the companion (TabsLeft and TabsRight, placed by
 * the voice bar). Settings lives only in the account menu.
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

function Count({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <>
      <span className="cc-count" aria-hidden>
        {n}
      </span>
      <span className="sr-only">, {n} awaiting approval</span>
    </>
  );
}

/** Home and Approved in the top bar, on screens wider than a phone. */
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
      {item("/approved", "Approved", <ApprovedIcon className="h-[18px] w-[18px]" />, path !== null && isApproved(path), "nav-approved")}
    </nav>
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

/** The phone bar's left side: Home and Approved. */
export function TabsLeft() {
  const path = usePathname() ?? "";
  const waiting = useWaiting();
  return (
    <>
      <Tab href="/" label="Home" icon={<HomeIcon className="h-[22px] w-[22px]" />} here={isHome(path)} guide="nav-home" extra={waiting > 0 ? <><span className="cc-tab-dot" aria-hidden>{waiting}</span><span className="sr-only">, {waiting} awaiting approval</span></> : null} />
      <Tab href="/approved" label="Approved" icon={<ApprovedIcon className="h-[22px] w-[22px]" />} here={isApproved(path)} guide="nav-approved" />
    </>
  );
}

/** The phone bar's right side: New shoot. */
export function TabsRight() {
  const path = usePathname() ?? "";
  return <Tab href="/new" label="New shoot" icon={<PlusIcon className="h-[22px] w-[22px]" />} here={path === "/new"} guide="nav-new" />;
}
