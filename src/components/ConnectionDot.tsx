"use client";

import { useConnections, type ConnectionState } from "@/lib/social/useConnections";

const DOT: Record<NonNullable<ConnectionState>, string> = {
  ok: "bg-[var(--signal-ok)]",
  attention: "bg-red-600",
  none: "bg-red-600",
};

/** A small status dot, ringed in the page color so it stands clear of what's behind it. */
export function StatusDot({ state, className = "" }: { state: NonNullable<ConnectionState>; className?: string }) {
  return <i aria-hidden className={`block h-2.5 w-2.5 rounded-full ring-2 ring-[var(--ground)] ${DOT[state]} ${className}`} />;
}

/** The red dot on the phone's You tab: only when a connected account needs connecting again. */
export function ConnectionDot({ className = "" }: { className?: string }) {
  const { state } = useConnections();
  if (state !== "attention") return null;
  return (
    <>
      <StatusDot state="attention" className={`cc-count-pop ${className}`} />
      <span className="sr-only">, an account needs connecting again</span>
    </>
  );
}
