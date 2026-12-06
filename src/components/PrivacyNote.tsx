"use client";

import Link from "next/link";
import type React from "react";
import { useHosted, whereStored } from "@/lib/useHosted";
import { FORWARD } from "./PageMotion";

/**
 * A short line on where your data is kept ("on this computer" locally,
 * "in your account" when hosted), with a link to the privacy page.
 */

const box = "mt-2 max-w-[48em] text-[13px] text-stone-500 ";

export function PrivacyNote() {
  if (!useHosted()) {
    return (
      <p className={box}>
        Your projects are stored on this computer. To write drafts, the photos, details and notes you add to a
        project are sent to Anthropic&apos;s Claude. Where voice notes are transcribed is shown below.
      </p>
    );
  }
  return (
    <p className={box}>
      Only you can open your projects. To write drafts, a project&apos;s photos, details and notes are sent to
      Anthropic&apos;s Claude, and voice notes to ElevenLabs.{" "}
      <Link href="/privacy" transitionTypes={FORWARD} className="font-medium underline">
        How your data is handled
      </Link>
    </p>
  );
}

/** "on this computer" locally, "in your account" when hosted. */
export function StoredWhere() {
  return <>{whereStored(useHosted())}</>;
}

/** Shows its children only in the hosted version, or only in the local one. */
export function OnlyWhen({ hosted, children }: { hosted: boolean; children: React.ReactNode }) {
  return useHosted() === hosted ? <>{children}</> : null;
}
