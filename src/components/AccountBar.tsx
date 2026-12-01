"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { AccountIcon, BrandVoiceIcon, CompanionMark, FeedbackIcon, LearnIcon, PrivacyIcon, SignOutIcon, SpeakerIcon, TourIcon } from "./icons";
import { setTalkBack, useTalkBack } from "@/lib/talkBack";
import { FeedbackDialog } from "./FeedbackDialog";
import { HelpDialog } from "./HelpDialog";
import { Walkthrough } from "./Walkthrough";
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
  const [help, setHelp] = useState(false);
  const closeHelp = useCallback(() => setHelp(false), []);
  const talkBack = useTalkBack();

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
    <div className="sticky top-0 z-20 bg-[color-mix(in_srgb,var(--ground)_72%,transparent)] backdrop-blur-md" style={{ viewTransitionName: "site-header" }}>
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4 text-sm lg:max-w-2xl">
        <Link href="/" transitionTypes={BACK} className="flex shrink-0 items-center gap-2 font-medium text-stone-900">
          <CompanionMark className="h-7 w-7" />
          Creative Companion
        </Link>
        <div className="flex min-w-0 items-center gap-1">
          <ThemeToggle />
          {email && <IdleSignOut />}
          {email && <Walkthrough />}
          {email && <FeedbackDialog open={feedback} onClose={closeFeedback} />}
          {email && <HelpDialog open={help} onClose={closeHelp} />}
          {email && (
            <button
              type="button"
              onClick={() => setHelp(true)}
              className="flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              <TourIcon className="h-4 w-4" />
              Help
            </button>
          )}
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
                  label: "Answer out loud",
                  icon: <SpeakerIcon muted={!talkBack} />,
                  hint: talkBack ? "On" : "Off",
                  separated: true,
                  onSelect: () => setTalkBack(!talkBack),
                },
                { label: "Send feedback", icon: <FeedbackIcon />, separated: true, onSelect: () => setFeedback(true) },
                { label: "Sign out", icon: <SignOutIcon />, separated: true, onSelect: () => void signOut() },
              ]}
            />
          )}
        </div>
      </div>
    </div>
  );
}
