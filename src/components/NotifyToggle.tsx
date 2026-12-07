"use client";

import { useEffect, useState } from "react";
import { pushState, turnPushOff, turnPushOn, type PushState } from "@/lib/pushClient";
import { BellIcon } from "./icons";
import { Button } from "./ui";

/**
 * "Notify me on this device": when a planned post's time comes, a
 * notification with a preview opens it, ready to post. Every device is
 * turned on by itself (phone, computer). The email goes out either way.
 */
export function NotifyToggle({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void pushState().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, []);

  if (state === null || state === "unavailable") return null;

  const flip = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setState(await (on ? turnPushOn() : turnPushOff()));
    } catch (cause) {
      setError((cause as Error).message || "Notifications couldn't be turned on here.");
    } finally {
      setBusy(false);
    }
  };

  const words: Record<Exclude<PushState, "unavailable">, string> = {
    on: "This device gets a notification when a post is ready for you.",
    off: "Get a notification on this device when a planned post is ready, with a preview. You also get an email.",
    blocked: "Notifications are blocked for this site. Allow them in your browser's settings for this site, then come back.",
    "needs-install": "On iPhone and iPad, notifications work in the app on your Home Screen: in Safari, tap Share, then Add to Home Screen, and open it from there.",
  };

  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${compact ? "" : "rounded-[14px] border border-[var(--line)] p-3"}`}>
      <BellIcon className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
      <p className="m-0 min-w-0 flex-1 basis-56 text-[13.5px] leading-snug text-stone-700">{words[state]}</p>
      {state === "off" && (
        <Button variant="primary" disabled={busy} onClick={() => void flip(true)}>
          {busy ? "Turning on…" : "Notify me here"}
        </Button>
      )}
      {state === "on" && (
        <Button variant="quiet" disabled={busy} onClick={() => void flip(false)}>
          Turn off here
        </Button>
      )}
      {error && (
        <p role="alert" className="m-0 basis-full text-[13px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
