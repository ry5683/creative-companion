"use client";

import Link from "next/link";
import type React from "react";
import { useHosted, whereStored } from "@/lib/useHosted";

const box = "mt-3 rounded-xl border border-surface/70 bg-surface/50 px-3 py-2 text-sm text-stone-600 backdrop-blur";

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
      <Link href="/privacy" className="font-medium underline">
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
