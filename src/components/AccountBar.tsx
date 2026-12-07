"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { useHosted } from "@/lib/useHosted";
import { AccountIcon, CalendarIcon, CompanionMark, FeedbackIcon, PlusIcon, LearnIcon, RepliesIcon, SettingsIcon, SignOutIcon, TimelineIcon, TourIcon } from "./icons";
import { MainNav } from "./NavTabs";
import { FeedbackDialog } from "./FeedbackDialog";
import { OnPage } from "./OnPage";
import { HelpDialog } from "./HelpDialog";
import { Walkthrough } from "./Walkthrough";
import { Menu } from "./brand";
import { IdleSignOut } from "./IdleSignOut";
import { BACK, FORWARD } from "./PageMotion";
import { Welcome } from "./companion/Welcome";
import { useProfile } from "@/lib/companion/store";
import { isPublicPage } from "@/lib/publicPages";

/**
 * The top bar on every page: the mark (it goes home), Home and Approved as
 * icons (computers only: on phones they're in the bottom bar), New shoot,
 * Feedback, and the account menu. Also starts the welcome when the app
 * opens. Each place in the app is reached from one spot only: Settings,
 * Teach me and Help from the account menu.
 */

export { SHOOTS_CHANGED } from "./NavTabs";

/** The top bar. It keeps its height while loading, so the page does not jump. */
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
    // A <header>, so screen readers list the top bar as the page's banner.
    <header
      data-top-bar=""
      className="sticky top-0 z-20 border-b border-stone-200 bg-[color-mix(in_srgb,var(--ground)_92%,transparent)] backdrop-blur-md"
      style={{ viewTransitionName: "site-header" }}
    >
      {/* On wide screens the bar's contents stay near the page instead of drifting to the far edges. */}
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-1.5 px-[max(clamp(14px,3vw,28px),env(safe-area-inset-left,0px))] text-sm">
        <Link href="/" transitionTypes={BACK} aria-label="Creative Companion, home" className="mr-1.5 grid shrink-0 rounded-[10px]">
          <CompanionMark className="h-[30px] w-[30px]" />
        </Link>
        <div className={hosted && !email ? "invisible" : ""}>
          <Suspense fallback={null}>{known && (!hosted || !!email) && <MainNav />}</Suspense>
        </div>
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
            </OnPage>
          )}
          <OnPage>
            <HelpDialog open={help} onClose={closeHelp} />
          </OnPage>
          {known && (email || !hosted) && (
            <Link href="/new" transitionTypes={FORWARD} className="cc-tfb max-[760px]:!hidden" aria-label="New shoot">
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
          {known && (email || !hosted) && (
            <span data-guide="account" className="contents">
            <Menu
              label={email ? `Your account (${email})` : "Your account"}
              trigger={
                profile.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a small data URL from this browser
                  <img src={profile.photo} alt="" className="ml-1 h-[34px] w-[34px] rounded-[10px] object-cover" />
                ) : profile.name || email ? (
                  <span className="ml-1 grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-[var(--you)] font-display text-[15px] font-bold text-[var(--on-you)]">
                    {(profile.name || email || "").slice(0, 1).toUpperCase()}
                  </span>
                ) : (
                  <span className="ml-1 grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-[var(--you)] text-[var(--on-you)]">
                    <AccountIcon className="h-[18px] w-[18px]" />
                  </span>
                )
              }
              items={[
                ...(email ? [{ label: email, disabled: true }] : []),
                { label: "Settings", icon: <SettingsIcon />, href: "/settings", separated: !!email },
                { label: "Teach me", icon: <LearnIcon />, href: "/learning" },
                { label: "Calendar", icon: <CalendarIcon />, href: "/calendar" },
                { label: "Replies", icon: <RepliesIcon />, href: "/replies" },
                { label: "Monthly report", icon: <TimelineIcon />, href: "/report" },
                { label: "Help and tour", icon: <TourIcon />, onSelect: () => setHelp(true) },
                ...(email ? [{ label: "Sign out", icon: <SignOutIcon />, separated: true, onSelect: () => void signOut() }] : []),
              ]}
            />
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

/** The welcome, on the app's own pages (not sign-in, the phone post kit or the landing page). */
function WelcomeOnAppPages() {
  return (
    <Suspense fallback={null}>
      <WelcomeHere />
    </Suspense>
  );
}

function WelcomeHere() {
  const path = usePathname() ?? "/";
  if (isPublicPage(path)) return null;
  return <Welcome />;
}
