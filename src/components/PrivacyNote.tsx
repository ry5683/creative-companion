"use client";

import type React from "react";
import { useHosted, whereStored } from "@/lib/useHosted";

/**
 * Small pieces for lines about where your data is kept, used by the
 * recording notice (RecordingNotice.tsx) and voice notes (VoiceNote.tsx).
 */

/** "on this computer" locally, "in your account" when hosted. */
export function StoredWhere() {
  return <>{whereStored(useHosted())}</>;
}

/** Shows its children only in the hosted version, or only in the local one. */
export function OnlyWhen({ hosted, children }: { hosted: boolean; children: React.ReactNode }) {
  return useHosted() === hosted ? <>{children}</> : null;
}
