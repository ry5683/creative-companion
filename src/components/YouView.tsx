"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { openBoard } from "@/lib/companion/jobs";
import { useProfile } from "@/lib/companion/store";
import { planHint, usePlan } from "@/lib/planClient";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";
import { PLATFORM_NAMES } from "@/lib/social/accounts";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { useConnections } from "@/lib/social/useConnections";
import { StatusDot } from "./ConnectionDot";
import type { ProjectSummary } from "@/lib/types";
import { useFeature } from "@/lib/useFeatures";
import type { MenuItem } from "./brand";
import { AccountIcon, AdminIcon, CheckIcon, ChevronRightIcon, FeedbackIcon, HelpIcon, LearnIcon, PlanIcon, RepliesIcon, ResultsIcon, SettingsIcon, SignOutIcon, TimelineIcon } from "./icons";
import { FORWARD } from "./PageMotion";

/**
 * You: everything about you and the app in one list, the same on a phone
 * and a computer. On a computer it's the menu under your photo, top right
 * (AccountBar). On a phone it's this page, the bottom bar's last tab, so
 * the top bar holds only the logo and Feedback. Both read their lines from
 * useYouItems below, so the two never drift apart.
 *
 * Help and Feedback open the dialogs that live in the top bar (AccountBar
 * listens for these events), so there's only ever one of each.
 */
export const OPEN_HELP_EVENT = "cc-open-help";
export const OPEN_FEEDBACK_EVENT = "cc-open-feedback";

/** Signs out and goes to the sign-in page. */
export async function signOutNow(router: ReturnType<typeof useRouter>): Promise<void> {
  try {
    await api("/api/auth/sign-out", { method: "POST" });
  } finally {
    router.replace("/sign-in");
    router.refresh();
  }
}

/** Who's signed in: the email, and whether this is the founder (Admin). Null until known. */
export function useMe(): { email: string | null; founder: boolean } | null {
  const [me, setMe] = useState<{ email: string | null; founder: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    api<{ email?: string | null; founder?: boolean }>("/api/auth/me")
      .then((r) => live && setMe({ email: r.email ?? null, founder: r.founder === true }))
      .catch(() => live && setMe({ email: null, founder: false }));
    return () => {
      live = false;
    };
  }, []);
  return me;
}

/**
 * The lines of You, in order: your connected accounts (when any), then
 * Teach me, Settings, What I did, Plan, the pages that wait on direct
 * posting, Admin, the tour, Help, Feedback and Sign out.
 */
export function useYouItems({
  email,
  founder,
  onHelp,
  onFeedback,
  onSignOut,
  onAccounts,
}: {
  email: string | null;
  founder: boolean;
  onHelp: () => void;
  /** Left out until notes can reach the founder. */
  onFeedback?: () => void;
  onSignOut: () => void;
  onAccounts: () => void;
}): MenuItem[] {
  const { accounts, state } = useConnections();
  // Plans exist only online, for someone signed in.
  const plan = usePlan(Boolean(email));
  const linked = (accounts ?? []).filter((a) => a.connected);
  const connections: MenuItem[] =
    state === "none"
      ? [{ label: "Connect your accounts", icon: <StatusDot state="none" className="mx-[3px]" />, onSelect: onAccounts, separated: true }]
      : state
        ? linked.map((a, i) => ({
            label: PLATFORM_NAMES[a.platform],
            hint: a.status === "reconnect" ? "Reconnect" : "Connected",
            icon: <StatusDot state={a.status === "reconnect" ? "attention" : "ok"} className="mx-[3px]" />,
            onSelect: onAccounts,
            separated: i === 0,
          }))
        : [];
  return [
    ...connections,
    { label: "Teach me", icon: <LearnIcon />, href: "/learning", separated: true, about: "Your samples, voice and habits" },
    { label: "Settings", icon: <SettingsIcon />, href: "/settings", about: "Companion, look, accessibility, connections" },
    // His jobs board: what he's doing and what he did today, with Undo.
    { label: "What I did today", icon: <CheckIcon />, onSelect: openBoard },
    ...(email ? [{ label: "Your plan", icon: <PlanIcon />, href: "/plan", ...(plan ? { hint: planHint(plan) } : {}) }] : []),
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
    // Help opens with the tour as its first, biggest tile (HelpDialog).
    { label: "Help and the tour", icon: <HelpIcon />, separated: true, onSelect: onHelp },
    ...(onFeedback ? [{ label: "Send feedback", icon: <FeedbackIcon />, onSelect: onFeedback }] : []),
    ...(email ? [{ label: "Sign out", icon: <SignOutIcon />, onSelect: onSignOut }] : []),
  ];
}

/** Your photo, or your initial, or a plain head: the same face as the top bar's account button. */
export function YourFace({ email, size = 34 }: { email: string | null; size?: number }) {
  const profile = useProfile();
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.3) };
  if (profile.photo) {
    // eslint-disable-next-line @next/next/no-img-element -- a small data URL from this browser
    return <img src={profile.photo} alt="" style={box} className="object-cover" />;
  }
  return (
    <span style={{ ...box, fontSize: Math.round(size * 0.44) }} className="grid place-items-center bg-[var(--you)] font-display font-bold text-[var(--on-you)]">
      {profile.name || email ? (profile.name || email || "").slice(0, 1).toUpperCase() : <AccountIcon className="h-[55%] w-[55%]" />}
    </span>
  );
}

/** Lightroom Classic and DaVinci Resolve: linked now, or idle. */
function useSessions(): { lightroom: boolean; resolve: boolean } {
  const [sessions, setSessions] = useState({ lightroom: false, resolve: false });
  useEffect(() => {
    let live = true;
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(({ projects }) =>
        live &&
        setSessions({
          lightroom: projects.some((p) => p.connected && p.source === "lightroom"),
          resolve: projects.some((p) => p.connected && p.source === "resolve"),
        }),
      )
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return sessions;
}

/** The You page (the phone's last tab): you at the top, then every line of You as a row. */
export function YouView() {
  const router = useRouter();
  const me = useMe();
  const profile = useProfile();
  const sessions = useSessions();
  const feedbackOn = useFeature("feedback");
  const email = me?.email ?? null;
  const plan = usePlan(Boolean(email));
  const items = useYouItems({
    email,
    founder: me?.founder ?? false,
    onHelp: () => dispatchEvent(new Event(OPEN_HELP_EVENT)),
    onFeedback: email && feedbackOn ? () => dispatchEvent(new Event(OPEN_FEEDBACK_EVENT)) : undefined,
    onSignOut: () => void signOutNow(router),
    onAccounts: () => router.push("/settings#accounts", { transitionTypes: FORWARD }),
  });
  // Rows in cards: a new card wherever the list has a separator.
  const groups: MenuItem[][] = [];
  for (const item of items) {
    if (item.separated || groups.length === 0) groups.push([]);
    groups[groups.length - 1].push(item);
  }
  const about = [
    plan ? `${planHint(plan)} plan` : null,
    sessions.lightroom ? "Lightroom linked" : "Lightroom idle",
    sessions.resolve ? "Resolve linked" : "Resolve idle",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="grid max-w-xl gap-4">
      <h1 className="sr-only">You</h1>
      <section data-guide="you-card" className="cc-panel cc-rise flex items-center gap-3.5 rounded-[18px] p-4">
        <YourFace email={email} size={56} />
        <div className="min-w-0">
          <p className="font-display text-xl font-bold leading-tight text-stone-900">{profile.name || "Your studio"}</p>
          {email && <p className="truncate fs-13 text-[var(--ink-muted)]">{email}</p>}
          <p className="fs-13 text-[var(--ink-muted)]">{about}</p>
        </div>
      </section>
      {me &&
        groups.map((group, g) => (
          <ul key={g} className="cc-panel cc-rise cc-you-list" data-guide={g === groups.findIndex((x) => x.some((i) => i.label === "Teach me")) ? "you-list" : undefined}>
            {group.map((item) => (
              <li key={item.label} data-menu-item={item.label}>
                {item.href ? (
                  <Link href={item.href} transitionTypes={FORWARD} className="cc-you-row" data-accent={item.accent ? "" : undefined}>
                    <YouRow item={item} />
                  </Link>
                ) : (
                  <button type="button" onClick={item.onSelect} className="cc-you-row" data-accent={item.accent ? "" : undefined}>
                    <YouRow item={item} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function YouRow({ item }: { item: MenuItem }) {
  return (
    <>
      <span className="cc-you-ico" aria-hidden>
        {item.icon}
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="truncate">{item.label}</span>
        {(item.about || item.hint) && <span className="fs-13 font-normal text-[var(--ink-muted)]">{item.about ?? item.hint}</span>}
      </span>
      {item.label !== "Sign out" && <ChevronRightIcon className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />}
    </>
  );
}
