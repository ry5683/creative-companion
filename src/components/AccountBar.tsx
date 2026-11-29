"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { AccountIcon, BrandVoiceIcon, CompanionMark, FeedbackIcon, LearnIcon, PrivacyIcon, SignOutIcon, TourIcon } from "./icons";
import { FeedbackDialog } from "./FeedbackDialog";
import { WALKTHROUGH_EVENT, Walkthrough } from "./Walkthrough";
import { Menu } from "./brand";
import { IdleSignOut } from "./IdleSignOut";
import { ThemeToggle } from "./ThemeToggle";
import { BACK } from "./PageMotion";

/**
 * The bar at the top of the hosted version: the app's name, who is signed in
 * and a way out. It keeps its height while loading, so the page does not jump.
 */
export function AccountBar() {
  const [email, setEmail] = useState<string | null>(null);
  const router = useRouter();
  const [feedback, setFeedback] = useState(false);
  const closeFeedback = useCallback(() => setFeedback(false), []);

  useEffect(() => {
    api<{ hosted: boolean; email?: string | null }>("/api/auth/me")
      .then((me) => setEmail(me.email ?? null))
      .catch(() => setEmail(null));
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
    <div className="sticky top-0 z-20 border-b border-stone-200 bg-surface" style={{ viewTransitionName: "site-header" }}>
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4 text-sm">
        <Link href="/" transitionTypes={BACK} className="flex shrink-0 items-center gap-2 font-medium text-stone-900">
          <CompanionMark className="h-7 w-7" />
          Creative Companion
        </Link>
        <div className="flex min-w-0 items-center gap-1">
          <ThemeToggle />
          {email && <IdleSignOut />}
          {email && <Walkthrough />}
          {email && <FeedbackDialog open={feedback} onClose={closeFeedback} />}
          {email && (
            <Menu
              label={`Your account (${email})`}
              trigger={<AccountIcon className="h-5 w-5" />}
              items={[
                { label: email, disabled: true },
                { label: "Brand voice", icon: <BrandVoiceIcon />, href: "/studio", separated: true },
                { label: "What it has learned", icon: <LearnIcon />, href: "/learning" },
                { label: "Privacy", icon: <PrivacyIcon />, href: "/privacy" },
                {
                  label: "Show me around",
                  icon: <TourIcon />,
                  separated: true,
                  onSelect: () => window.dispatchEvent(new Event(WALKTHROUGH_EVENT)),
                },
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
