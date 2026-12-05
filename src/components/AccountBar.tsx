"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { useHosted } from "@/lib/useHosted";
import { AccountIcon, BrandVoiceIcon, CompanionMark, FeedbackIcon, LearnIcon, PrivacyIcon, SignOutIcon, SpeakerIcon, TourIcon } from "./icons";
import { setTalkBack, useTalkBack } from "@/lib/talkBack";
import { FeedbackDialog } from "./FeedbackDialog";
import { HelpDialog } from "./HelpDialog";
import { Walkthrough } from "./Walkthrough";
import { Menu } from "./brand";
import { IdleSignOut } from "./IdleSignOut";
import { ThemeToggle } from "./ThemeToggle";
import { BACK } from "./PageMotion";
import { Welcome } from "./companion/Welcome";
import { MODE_LABEL, nextMode, setCompanionMode, useCompanionMode } from "@/lib/companion/store";
import { FREE_SPIRIT_LABEL, nextFreeSpirit, setFreeSpirit, useFreeSpirit } from "@/lib/companion/mood";

const NAV = [
  { href: "/", label: "Home", here: (path: string) => path === "/" },
  { href: "/review", label: "Review", here: (path: string) => path === "/review" || path.startsWith("/projects/") },
  { href: "/approved", label: "Approved", here: (path: string) => path === "/approved" },
];

/** The main links; the page you're on is marked once the path is known. */
function NavLinks({ path }: { path: string | null }) {
  return (
    <>
      {NAV.map((item) => {
        const here = path !== null && item.here(path);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={here ? "page" : undefined}
            className={`flex min-h-10 items-center rounded-[10px] px-2.5 text-[14.5px] font-medium sm:px-3 ${
              here ? "bg-stone-100 text-stone-900" : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </>
  );
}

function CurrentNavLinks() {
  return <NavLinks path={usePathname() ?? "/"} />;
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
  const companionMode = useCompanionMode();
  const freeSpirit = useFreeSpirit();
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
      <div className="mx-auto flex h-16 max-w-5xl items-center gap-1 px-3 text-sm sm:px-6">
        <Link href="/" transitionTypes={BACK} aria-label="Creative Companion, home" className="mr-1 shrink-0 rounded-lg p-1 sm:mr-3">
          <CompanionMark className="h-8 w-8" />
        </Link>
        <nav aria-label="Main" className={`flex min-w-0 items-center gap-0.5 ${hosted && !email ? "invisible" : ""}`}>
          <Suspense fallback={<NavLinks path={null} />}>
            <CurrentNavLinks />
          </Suspense>
        </nav>
        <div className="flex-1" />
        <div className="flex min-w-0 items-center gap-1">
          <ThemeToggle />
          {/* The welcome plays once a visit, once someone is signed in (or always, run locally). */}
          {known && (email || !hosted) && <WelcomeOnAppPages />}
          {email && <IdleSignOut />}
          {email && <Walkthrough />}
          {email && <FeedbackDialog open={feedback} onClose={closeFeedback} />}
          {email && <HelpDialog open={help} onClose={closeHelp} />}
          {email && (
            <button
              type="button"
              onClick={() => setFeedback(true)}
              aria-label="Send feedback"
              className="flex h-10 items-center gap-1.5 rounded-[10px] px-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              <FeedbackIcon className="h-4 w-4" />
              <span className="hidden min-[560px]:inline">Feedback</span>
            </button>
          )}
          {email && (
            <Menu
              label={`Your account (${email})`}
              trigger={
                <span className="grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-[var(--you)] font-display text-[15px] font-bold text-[var(--on-you)]">
                  {email.slice(0, 1).toUpperCase()}
                </span>
              }
              items={[
                { label: email, disabled: true },
                { label: "Approved posts", icon: <AccountIcon />, href: "/approved", separated: true },
                { label: "Brand voice", icon: <BrandVoiceIcon />, href: "/studio" },
                { label: "What it has learned", icon: <LearnIcon />, href: "/learning" },
                { label: "Privacy", icon: <PrivacyIcon />, href: "/privacy" },
                {
                  label: "Companion",
                  icon: <CompanionMark className="h-4 w-4" />,
                  hint: MODE_LABEL[companionMode],
                  separated: true,
                  onSelect: () => setCompanionMode(nextMode(companionMode)),
                },
                {
                  // He turns into anything he fancies, and his color follows his mood. Settings will explain it beside a preview.
                  label: "Free spirit",
                  icon: <CompanionMark className="h-4 w-4" />,
                  hint: FREE_SPIRIT_LABEL[freeSpirit],
                  onSelect: () => setFreeSpirit(nextFreeSpirit(freeSpirit)),
                },
                {
                  label: "Answer out loud",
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
