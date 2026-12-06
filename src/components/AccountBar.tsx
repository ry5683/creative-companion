"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { useHosted } from "@/lib/useHosted";
import { AccountIcon, BrandVoiceIcon, CompanionMark, FeedbackIcon, PlusIcon, LearnIcon, PrivacyIcon, SettingsIcon, SignOutIcon, SpeakerIcon, TourIcon } from "./icons";
import { setTalkBack, useTalkBack } from "@/lib/talkBack";
import { FeedbackDialog } from "./FeedbackDialog";
import { OnPage } from "./OnPage";
import { HelpDialog } from "./HelpDialog";
import { Walkthrough } from "./Walkthrough";
import { Menu } from "./brand";
import { IdleSignOut } from "./IdleSignOut";
import { BACK, FORWARD } from "./PageMotion";
import { Welcome } from "./companion/Welcome";
import { useProfile } from "@/lib/companion/store";
import type { ProjectSummary } from "@/lib/types";

/**
 * The top bar on every page: the mark, the main links (with how many shoots are
 * waiting in Review), Feedback, and the account menu. Also starts the welcome
 * when the app opens.
 */

const NAV = [
  { href: "/", label: "Home", here: (path: string) => path === "/" },
  { href: "/review", label: "Review", here: (path: string) => path === "/review" || path.startsWith("/projects/") },
  { href: "/approved", label: "Approved", here: (path: string) => path === "/approved" },
  { href: "/settings", label: "Settings", here: (path: string) => path === "/settings" },
];

/**
 * The main links; the page you're on is marked once the path is known. Review
 * carries how many shoots are waiting. Home is the mark on phones. When the
 * account menu is there (signed in), Settings (and on the smallest phones,
 * Approved) are reached from it instead, so the bar isn't crowded: the links
 * would otherwise run under the buttons.
 */
function NavLinks({ path, waiting, menu }: { path: string | null; waiting: number; menu: boolean }) {
  return (
    <>
      {NAV.map((item) => {
        const here = path !== null && item.here(path);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={here ? "page" : undefined}
            className={`min-h-10 shrink-0 items-center gap-2 rounded-[10px] px-[9px] text-[14.5px] font-medium min-[561px]:px-3 ${
              item.href === "/"
                ? "hidden min-[561px]:inline-flex"
                : item.href === "/settings" && menu
                  ? "hidden min-[481px]:inline-flex"
                  : item.href === "/approved" && menu
                    ? "hidden min-[361px]:inline-flex"
                    : "inline-flex"
            } ${here ? "bg-stone-100 text-stone-900" : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"}`}
          >
            {item.label}
            {item.href === "/review" && waiting > 0 && (
              <>
                <span className="cc-count" aria-hidden>
                  {waiting}
                </span>
                <span className="sr-only">, {waiting} waiting</span>
              </>
            )}
          </Link>
        );
      })}
    </>
  );
}

function CurrentNavLinks({ ready, menu }: { ready: boolean; menu: boolean }) {
  const path = usePathname() ?? "/";
  return <NavLinks path={path} waiting={useWaiting(ready, path)} menu={menu} />;
}

/** Sent when a shoot's posts are approved or unapproved, so the Review count catches up without a page change. */
export const SHOOTS_CHANGED = "cc-shoots-changed";

/** How many shoots have posts waiting, checked again on each page and when a shoot changes. */
function useWaiting(ready: boolean, path: string): number {
  const [waiting, setWaiting] = useState(0);
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const bump = () => setChanged((n) => n + 1);
    window.addEventListener(SHOOTS_CHANGED, bump);
    return () => window.removeEventListener(SHOOTS_CHANGED, bump);
  }, []);
  useEffect(() => {
    if (!ready || path.startsWith("/sign-in") || path.startsWith("/kit")) return;
    let live = true;
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(({ projects }) => {
        if (live) setWaiting(projects.filter((p) => p.stage === "drafts").length);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ready, path, changed]);
  return waiting;
}

/**
 * The bar at the top of every page: the mark (it goes home), Home, Review
 * and Approved, and once someone is signed in, Feedback (always in view) and
 * their account menu. It keeps its height while loading, so the page does
 * not jump.
 */
export function AccountBar() {
  const hosted = useHosted();
  const [email, setEmail] = useState<string | null>(null);
  const [known, setKnown] = useState(false);
  const profile = useProfile();
  const router = useRouter();
  const [feedback, setFeedback] = useState(false);
  const closeFeedback = useCallback(() => setFeedback(false), []);
  const [help, setHelp] = useState(false);
  const closeHelp = useCallback(() => setHelp(false), []);
  const talkBack = useTalkBack();

  useEffect(() => {
    api<{ hosted: boolean; email?: string | null }>("/api/auth/me")
      .then((me) => setEmail(me.email ?? null))
      .catch(() => setEmail(null))
      .finally(() => setKnown(true));
  }, []);

  async function signOut() {
    try {
      await api("/api/auth/sign-out", { method: "POST" });
    } finally {
      setEmail(null);
      router.replace("/sign-in");
      router.refresh();
    }
  }

  return (
    <div
      data-top-bar=""
      className="sticky top-0 z-20 border-b border-stone-200 bg-[color-mix(in_srgb,var(--ground)_92%,transparent)] backdrop-blur-md"
      style={{ viewTransitionName: "site-header" }}
    >
      <div className="flex h-16 items-center gap-1.5 px-[max(clamp(14px,3vw,28px),env(safe-area-inset-left,0px))] text-sm">
        <Link href="/" transitionTypes={BACK} aria-label="Creative Companion, home" className="mr-1.5 grid shrink-0 rounded-[10px]">
          <CompanionMark className="h-[30px] w-[30px]" />
        </Link>
        <nav
          aria-label="Main"
          className={`flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] ${hosted && !email ? "invisible" : ""}`}
        >
          <Suspense fallback={<NavLinks path={null} waiting={0} menu={!!email} />}>
            <CurrentNavLinks ready={known && (!hosted || !!email)} menu={!!email} />
          </Suspense>
        </nav>
        <div className="flex-1" />
        {/* The buttons never shrink: on a narrow phone the links give way, not your account menu. */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* The welcome plays once a visit, once someone is signed in (or always, run locally). */}
          {known && (email || !hosted) && <WelcomeOnAppPages />}
          {email && (
            <OnPage>
              <IdleSignOut />
              <Walkthrough />
              <FeedbackDialog open={feedback} onClose={closeFeedback} />
              <HelpDialog open={help} onClose={closeHelp} />
            </OnPage>
          )}
          {known && (email || !hosted) && (
            <Link href="/new" transitionTypes={FORWARD} className="cc-tfb" aria-label="New shoot">
              <PlusIcon />
              <span>New shoot</span>
            </Link>
          )}
          {email && (
            <button type="button" onClick={() => setFeedback(true)} aria-label="Send feedback" className="cc-tfb">
              <FeedbackIcon />
              <span>Feedback</span>
            </button>
          )}
          {email && (
            <Menu
              label={`Your account (${email})`}
              trigger={
                profile.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a small data URL from this browser
                  <img src={profile.photo} alt="" className="ml-1 h-[34px] w-[34px] rounded-[10px] object-cover" />
                ) : (
                  <span className="ml-1 grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-[var(--you)] font-display text-[15px] font-bold text-[var(--on-you)]">
                    {(profile.name || email).slice(0, 1).toUpperCase()}
                  </span>
                )
              }
              items={[
                { label: email, disabled: true },
                { label: "Settings", icon: <SettingsIcon />, href: "/settings", separated: true },
                { label: "Approved posts", icon: <AccountIcon />, href: "/approved" },
                { label: "Brand voice", icon: <BrandVoiceIcon />, href: "/studio" },
                { label: "What I've learned", icon: <LearnIcon />, href: "/learning" },
                { label: "Privacy", icon: <PrivacyIcon />, href: "/privacy" },
                {
                  label: "Answer out loud",
                  separated: true,
                  icon: <SpeakerIcon muted={!talkBack} />,
                  hint: talkBack ? "On" : "Off",
                  onSelect: () => setTalkBack(!talkBack),
                },
                { label: "Help and tour", icon: <TourIcon />, separated: true, onSelect: () => setHelp(true) },
                { label: "Send feedback", icon: <FeedbackIcon />, onSelect: () => setFeedback(true) },
                { label: "Sign out", icon: <SignOutIcon />, separated: true, onSelect: () => void signOut() },
              ]}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** The welcome, on the app's own pages (not sign-in or the phone post kit). */
function WelcomeOnAppPages() {
  return (
    <Suspense fallback={null}>
      <WelcomeHere />
    </Suspense>
  );
}

function WelcomeHere() {
  const path = usePathname() ?? "/";
  if (path.startsWith("/sign-in") || path.startsWith("/kit")) return null;
  return <Welcome />;
}
