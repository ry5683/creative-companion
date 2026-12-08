"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { goToBilling, planNudge, usePlan } from "@/lib/planClient";
import { useHosted } from "@/lib/useHosted";
import { FORWARD } from "./PageMotion";
import { Button, buttonClass } from "./ui";

/** Nudges put away with Not now, by key, so the same one doesn't come back. */
const DISMISSED_KEY = "cc-plan-nudges-dismissed";

function readDismissed(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Home's one quiet line about the plan, when there's something worth
 * knowing: the last shoot of the month, the trial's last days, or a
 * payment that didn't go through. One tap goes to the Plan page (or, for
 * a failed payment, straight to Stripe's billing page). Never while
 * billing is off, for testers or gifts, or during the tour.
 */
export function PlanNudge() {
  const hosted = useHosted();
  const plan = usePlan(hosted);
  const [dismissed, setDismissed] = useState<string[] | null>(null);
  const [touring, setTouring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // This browser's own list, only readable once mounted.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDismissed(readDismissed());
    // The tour shows Home as a new photographer sees it.
    const root = document.documentElement;
    const read = () => setTouring(root.hasAttribute("data-touring"));
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: ["data-touring"] });
    // Back from Stripe with the browser's Back button: free the button.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      watch.disconnect();
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  if (!plan || !dismissed || touring) return null;
  const nudge = planNudge(plan);
  if (!nudge || dismissed.includes(nudge.key)) return null;

  const dismiss = () => {
    const next = [...readDismissed().slice(-20), nudge.key];
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch {
      // Private windows: it just shows again next time.
    }
    setDismissed(next);
  };

  return (
    <section className="cc-card cc-rise mb-6" aria-label="Your plan" data-companion-avoid="">
      <p className={`m-0 fs-15 leading-snug ${nudge.urgent ? "text-red-700" : "text-[var(--ink)]"}`}>{nudge.text}</p>
      {error && (
        <p className="m-0 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="cc-actions">
        {!nudge.urgent && (
          <Button variant="quiet" onClick={dismiss}>
            Not now
          </Button>
        )}
        {nudge.urgent && plan.hasBilling ? (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              goToBilling().catch((cause: Error) => {
                setError(cause.message);
                setBusy(false);
              });
            }}
          >
            {busy ? "Opening…" : nudge.action}
          </Button>
        ) : (
          <Link href="/plan" transitionTypes={FORWARD} className={buttonClass("primary")}>
            {nudge.action}
          </Link>
        )}
      </div>
    </section>
  );
}
