"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { useHosted } from "@/lib/useHosted";
import type { ProjectSummary } from "@/lib/types";
import { AccountIcon, AdminIcon, CalendarIcon, CheckIcon, FeedbackIcon, HelpIcon, LearnIcon, PlanIcon, RepliesIcon, ResultsIcon, SettingsIcon, SignOutIcon, TimelineIcon, TourIcon } from "./icons";
import { openBoard } from "@/lib/companion/jobs";
import { HomeMark, MainNav, SHOOTS_CHANGED } from "./NavTabs";
import { FeedbackDialog } from "./FeedbackDialog";
import { useFeature } from "@/lib/useFeatures";
import { OnPage } from "./OnPage";
import { HelpDialog } from "./HelpDialog";
import { Walkthrough, WALKTHROUGH_EVENT } from "./Walkthrough";
import { TOUR_FEEDBACK_EVENT, TOUR_MENU_EVENT } from "@/lib/companion/tour";
import { Menu, type MenuItem } from "./brand";
import { IdleSignOut } from "./IdleSignOut";
import { FORWARD } from "./PageMotion";
import { Welcome } from "./companion/Welcome";
import { useProfile } from "@/lib/companion/store";
import { planHint, usePlan } from "@/lib/planClient";
import { isPublicPage } from "@/lib/publicPages";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";
import { useConnections, type ConnectionState } from "@/lib/social/useConnections";

/**
 * The top bar on every page: the mark (it goes home), Home and Approved as
 * icons (computers only: on phones they're in the bottom bar), Feedback,
 * and the account menu. Also starts the welcome when the app opens. Each
 * place in the app is reached from one spot only: Settings, Teach me, Help
 * and the tour from the account menu, and New shoot from Home. Feedback is
 * the one exception: also in the account menu and Help, so someone lost finds it.
 */

export { SHOOTS_CHANGED } from "./NavTabs";

/** The top bar. It keeps its height while loading, so the page does not jump. */
export function AccountBar() {
  const hosted = useHosted();
  const [email, setEmail] = useState<string | null>(null);
  /** Whether the menu shows Admin. The board itself checks on the server. */
  const [founder, setFounder] = useState(false);
  const [known, setKnown] = useState(false);
  const router = useRouter();
  const [feedback, setFeedback] = useState(false);
  /** The tour opened the box just to show it: nothing can be sent. */
  const [feedbackLook, setFeedbackLook] = useState(false);
  const closeFeedback = useCallback(() => setFeedback(false), []);
  const openFeedback = useCallback(() => {
    setFeedbackLook(false);
    setFeedback(true);
  }, []);
  useEffect(() => {
    const onTourFeedback = (event: Event) => {
      const open = !!(event as CustomEvent<boolean>).detail;
      if (open) setFeedbackLook(true);
      setFeedback(open);
    };
    addEventListener(TOUR_FEEDBACK_EVENT, onTourFeedback);
    return () => removeEventListener(TOUR_FEEDBACK_EVENT, onTourFeedback);
  }, []);
  const feedbackOn = useFeature("feedback");
  const [help, setHelp] = useState(false);
  const closeHelp = useCallback(() => setHelp(false), []);
  /** The tour's last stop holds the account menu open to show what's in it. */
  const [tourMenu, setTourMenu] = useState(false);
  useEffect(() => {
    const onTourMenu = (event: Event) => setTourMenu(!!(event as CustomEvent<boolean>).detail);
    addEventListener(TOUR_MENU_EVENT, onTourMenu);
    return () => removeEventListener(TOUR_MENU_EVENT, onTourMenu);
  }, []);
  const [sessions, setSessions] = useState<{ lightroom: boolean; resolve: boolean }>({ lightroom: false, resolve: false });

  useEffect(() => {
    api<{ hosted: boolean; email?: string | null; founder?: boolean }>("/api/auth/me")
      .then((me) => {
        setEmail(me.email ?? null);
        setFounder(me.founder === true);
      })
      .catch(() => setEmail(null))
      .finally(() => setKnown(true));
  }, []);

  const refreshSessions = useCallback(() => {
    const currentPath = typeof window !== "undefined" ? window.location.pathname : "/";
    if (!known || (hosted && !email) || isPublicPage(currentPath)) return;
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(({ projects }) => {
        setSessions({
          lightroom: projects.some((p) => p.connected && p.source === "lightroom"),
          resolve: projects.some((p) => p.connected && p.source === "resolve"),
        });
      })
      .catch(() => undefined);
  }, [known, hosted, email]);

  useEffect(() => {
    if (!known || (hosted && !email)) return;
    const timer = window.setInterval(refreshSessions, 25_000);
    window.addEventListener(SHOOTS_CHANGED, refreshSessions);
    return () => {
      clearInterval(timer);
      window.removeEventListener(SHOOTS_CHANGED, refreshSessions);
    };
  }, [known, hosted, email, refreshSessions]);

  const anyConnected = sessions.lightroom || sessions.resolve;
  const connectedLabel =
    sessions.lightroom && sessions.resolve
      ? "Lightroom Classic and DaVinci Resolve connected"
      : sessions.lightroom
        ? "Lightroom Classic connected"
        : sessions.resolve
          ? "DaVinci Resolve connected"
          : "No active editing session";

  async function signOut() {
    try {
      await api("/api/auth/sign-out", { method: "POST" });
    } finally {
      setEmail(null);
      setFounder(false);
      router.replace("/sign-in");
      router.refresh();
    }
  }

  return (
    // A <header>, so screen readers list the top bar as the page's banner.
    <header
      data-top-bar=""
      // Solid, and sealed above (.cc-topbar in globals.css): no page text shows through it or peeks over it.
      className="cc-topbar sticky top-0 z-20 border-b border-stone-200"
      style={{ viewTransitionName: "site-header" }}
    >
      {/* On wide screens the bar's contents stay near the page instead of drifting to the far edges. */}
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-1.5 px-[max(clamp(14px,3vw,28px),env(safe-area-inset-left,0px))] text-sm">
        {/* The logo always goes Home, on every page (the tour says so). */}
        <HomeMark />
        <div className={`flex min-w-0 items-center ${hosted && !email ? "invisible" : ""}`}>
          <Suspense fallback={null}>
            {known && (!hosted || !!email) && (
              <>
                <MainNav />
              </>
            )}
          </Suspense>
        </div>
        <div className="flex-1" />
        {/* The buttons never shrink: on a narrow phone the links give way, not your account menu. */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* The welcome plays once a visit, once someone is signed in (or always, run locally). */}
          {known && (email || !hosted) && (
            <>
              <WelcomeOnAppPages />
              <Suspense fallback={null}>
                <SessionWatcher onNavigate={refreshSessions} />
              </Suspense>
            </>
          )}
          {email && (
            <OnPage>
              <IdleSignOut />
              <Walkthrough />
              <FeedbackDialog open={feedback} onClose={closeFeedback} look={feedbackLook} />
            </OnPage>
          )}
          <OnPage>
            <HelpDialog open={help} onClose={closeHelp} onFeedback={email && feedbackOn ? openFeedback : undefined} />
          </OnPage>
          {email && <FeedbackButton onClick={openFeedback} />}
          {known && (email || !hosted) && (
            <span data-guide="account" className="contents">
              <AccountMenu
                email={email}
                founder={founder}
                showOpen={tourMenu}
                sessions={sessions}
                anyConnected={anyConnected}
                connectedLabel={connectedLabel}
                onHelp={() => setHelp(true)}
                onFeedback={email && feedbackOn ? openFeedback : undefined}
                onSignOut={() => void signOut()}
              />
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

const DOT: Record<NonNullable<ConnectionState>, string> = {
  ok: "bg-[var(--signal-ok)]",
  attention: "bg-red-600",
  none: "bg-red-600",
};

/** A small status dot, ringed in the page color so it stands clear of the photo behind it. */
/** Feedback in the top bar, once notes can reach the founder (lib/readiness.ts: email, or the admin board's inbox). */
function FeedbackButton({ onClick }: { onClick: () => void }) {
  const on = useFeature("feedback");
  if (!on) return null;
  return (
    <button type="button" onClick={onClick} aria-label="Send feedback" className="cc-tfb cc-appear" data-guide="feedback">
      <FeedbackIcon />
      <span>Feedback</span>
    </button>
  );
}

function StatusDot({ state, className = "" }: { state: NonNullable<ConnectionState>; className?: string }) {
  return <i aria-hidden className={`block h-2.5 w-2.5 rounded-full ring-2 ring-[var(--ground)] ${DOT[state]} ${className}`} />;
}

/**
 * Your photo (or initial) and the menu it opens. A green dot on the photo
 * means your social accounts are connected; red means one needs
 * connecting again, or none are connected yet. The menu lists each one.
 */
function AccountMenu({
  email,
  founder,
  showOpen,
  sessions,
  anyConnected,
  connectedLabel,
  onHelp,
  onFeedback,
  onSignOut,
}: {
  email: string | null;
  founder: boolean;
  showOpen: boolean;
  sessions: { lightroom: boolean; resolve: boolean };
  anyConnected: boolean;
  connectedLabel: string;
  onHelp: () => void;
  /** Left out until notes can reach the founder. */
  onFeedback?: () => void;
  onSignOut: () => void;
}) {
  const profile = useProfile();
  const { accounts, state, summary } = useConnections();
  // Plans exist only online, for someone signed in.
  const plan = usePlan(Boolean(email));
  const planningOn = useFeature("planReminders");
  const face = profile.photo ? (
    // eslint-disable-next-line @next/next/no-img-element -- a small data URL from this browser
    <img src={profile.photo} alt="" className="h-[34px] w-[34px] rounded-[10px] object-cover" />
  ) : profile.name || email ? (
    <span className="grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-[var(--you)] font-display fs-15 font-bold text-[var(--on-you)]">
      {(profile.name || email || "").slice(0, 1).toUpperCase()}
    </span>
  ) : (
    <span className="grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-[var(--you)] text-[var(--on-you)]">
      <AccountIcon className="h-[18px] w-[18px]" />
    </span>
  );
  const router = useRouter();
  const linked = (accounts ?? []).filter((a) => a.connected);
  // To Settings, Connected accounts, opened. Already on Settings, the list just opens (a link wouldn't tell it).
  const toAccounts = () => {
    if (window.location.pathname === "/settings") {
      window.history.replaceState(window.history.state, "", "#accounts");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    } else router.push("/settings#accounts", { transitionTypes: FORWARD });
  };
  const connections: MenuItem[] =
    state === "none"
      ? [{ label: "Connect your accounts", icon: <StatusDot state="none" className="mx-[3px]" />, onSelect: toAccounts, separated: true }]
      : state
        ? linked.map((a, i) => ({
            label: PLATFORM_NAMES[a.platform],
            hint: a.status === "reconnect" ? "Reconnect" : "Connected",
            icon: <StatusDot state={a.status === "reconnect" ? "attention" : "ok"} className="mx-[3px]" />,
            onSelect: toAccounts,
            separated: i === 0,
          }))
        : [];
  return (
    <Menu
      label={`Your account${email ? ` (${email})` : ""}${anyConnected ? `, ${connectedLabel}` : ""}${summary ? `. ${summary}` : ""}`}
      showOpen={showOpen}
      trigger={
        <span className="relative ml-1 block">
          {face}
          {anyConnected ? (
            <span
              title={connectedLabel}
              aria-label={connectedLabel}
              className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#d6453d] ring-2 ring-[var(--ground)]"
            />
          ) : (
            state && <StatusDot state={state} className="absolute -bottom-0.5 -right-0.5" />
          )}
        </span>
      }
      header={
        // The tour stops on the dots only while Lightroom or Resolve is linked.
        <div data-guide={anyConnected ? "menu-sessions" : undefined} className="mb-1 rounded-lg border border-stone-200/80 bg-stone-50/80 px-2.5 py-2">
          {email && <p className="mb-1.5 truncate text-xs font-medium text-stone-500">{email}</p>}
          <p className="mb-1 font-mono fs-10 font-semibold uppercase tracking-[0.07em] text-stone-400">
            Connected sessions
          </p>
          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-stone-800">
                <span aria-hidden className={`h-2 w-2 rounded-full ${sessions.lightroom ? "bg-[#d6453d]" : "bg-stone-300"}`} />
                Lightroom Classic
              </span>
              <span className={`font-mono fs-10 uppercase ${sessions.lightroom ? "font-semibold text-[#d6453d]" : "text-stone-400"}`}>
                {sessions.lightroom ? "Connected" : "Idle"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-stone-800">
                <span aria-hidden className={`h-2 w-2 rounded-full ${sessions.resolve ? "bg-[#d6453d]" : "bg-stone-300"}`} />
                DaVinci Resolve
              </span>
              <span className={`font-mono fs-10 uppercase ${sessions.resolve ? "font-semibold text-[#d6453d]" : "text-stone-400"}`}>
                {sessions.resolve ? "Connected" : "Idle"}
              </span>
            </div>
          </div>
        </div>
      }
      items={[
        ...connections,
        { label: "Settings", icon: <SettingsIcon />, href: "/settings", separated: true },
        ...(email ? [{ label: "Plan", icon: <PlanIcon />, href: "/plan", ...(plan ? { hint: planHint(plan) } : {}) }] : []),
        { label: "Teach me", icon: <LearnIcon />, href: "/learning" },
        // Waits until planning posts works end to end (lib/readiness.ts).
        ...(planningOn ? [{ label: "Calendar", icon: <CalendarIcon />, href: "/calendar" }] : []),
        // His jobs board: what he's doing and what he did today, with Undo.
        { label: "What I did", icon: <CheckIcon />, onSelect: openBoard },
        // Replies and Results read the connected accounts, so they wait for direct posting.
        ...(DIRECT_POSTING
          ? [
              { label: "Replies", icon: <RepliesIcon />, href: "/replies" },
              ...(SHOW_ANALYTICS ? [{ label: "Results", icon: <ResultsIcon />, href: "/results" }] : []),
            ]
          : []),
        // Analytics are hidden for now (lib/showAnalytics.ts).
        ...(SHOW_ANALYTICS ? [{ label: "Monthly report", icon: <TimelineIcon />, href: "/report" }] : []),
        // Only for the person running Creative Companion (lib/admin).
        ...(founder ? [{ label: "Admin", icon: <AdminIcon />, href: "/admin", separated: true }] : []),
        { label: "Take the tour", icon: <TourIcon />, accent: true, separated: true, onSelect: () => dispatchEvent(new Event(WALKTHROUGH_EVENT)) },
        { label: "Help", icon: <HelpIcon />, onSelect: onHelp },
        ...(onFeedback ? [{ label: "Feedback", icon: <FeedbackIcon />, onSelect: onFeedback }] : []),
        ...(email ? [{ label: "Sign out", icon: <SignOutIcon />, separated: true, onSelect: onSignOut }] : []),
      ]}
    />
  );
}

/** The welcome, on the app's own pages (not sign-in, the phone post kit or a client's review link). */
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

/** Triggers a session-status refresh on route changes inside a Suspense boundary (required by cacheComponents). */
function SessionWatcher({ onNavigate }: { onNavigate: () => void }) {
  const path = usePathname() ?? "/";
  useEffect(() => {
    if (!isPublicPage(path)) onNavigate();
  }, [path, onNavigate]);
  return null;
}
