"use client";

import Link from "next/link";
import type React from "react";
import { useHosted, whereStored } from "@/lib/useHosted";

const box = "mt-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-600";

export function PrivacyNote() {
  const hosted = useHosted();
  if (hosted === null) return <p className={box}>&nbsp;</p>;
  if (!hosted) {
    return (
      <p className={box}>
        Your projects are stored on this computer. To write drafts, the photos, details and notes you add to a
        project are sent to Anthropic&apos;s Claude. Where voice notes are transcribed is shown below.
      </p>
    );
  }
  return (
    <p className={box}>
      Your projects are stored in your account, and only you can open them. To write drafts, a project&apos;s photos,
      details and notes are sent to Anthropic&apos;s Claude; voice recordings are sent to ElevenLabs to be transcribed.{" "}
      <Link href="/privacy" className="underline">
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
  const value = useHosted();
  return value === hosted ? <>{children}</> : null;
}
