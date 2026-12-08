"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PLAN_REFUSED_EVENT } from "@/lib/client";
import { companionReact, companionSay } from "@/lib/companion/store";
import { goToCheckout, loadPlan, onUpgradeAsk, upgradeAskFor, type UpgradeAsk } from "@/lib/planClient";
import { PLANS, monthsFreeYearly, priceLabel, shownHighlights, type BillingInterval } from "@/lib/plans";
import { useFeatureSet } from "@/lib/useFeatures";
import { CompanionMark } from "./icons";
import { Button, Seg } from "./ui";
import { useDialogFocus } from "./useDialogFocus";
import { usePresence } from "./usePresence";

/**
 * The one answer to "your plan doesn't include that": a small sheet that
 * says what was asked, what the next plan adds, and one button to get it.
 * It opens by itself whenever the server refuses something for the plan
 * (lib/client.ts), or when a screen asks (askUpgrade in lib/planClient.ts),
 * so no screen ever shows a dead end. The companion owns up to it with a
 * little flag, never a sulk: limits don't change his mood.
 */
export function UpgradeSheet() {
  const [ask, setAsk] = useState<UpgradeAsk | null>(null);
  const [interval, setBilling] = useState<BillingInterval>("year");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [billingOn, setBillingOn] = useState(true);
  const open = ask !== null;
  const presence = usePresence(open, 280);
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(open && presence.mounted, box);
  // Kept while it closes, so the sheet doesn't empty out as it sinks.
  const [shown, setShown] = useState<UpgradeAsk | null>(null);
  if (ask && ask !== shown) setShown(ask);

  useEffect(() => {
    const show = (next: UpgradeAsk) => {
      // Never during the guided tour: the sample shoot is free and nothing on it asks for a plan.
      if (document.documentElement.hasAttribute("data-touring")) return;
      setAsk(next);
      setError(null);
      setBusy(false);
      companionReact("flag");
      companionSay(next.plan === "studio" ? "That one's a Studio thing." : "That one comes with Creator.", 2400);
    };
    const stopAsks = onUpgradeAsk(show);
    const onRefused = (event: Event) => {
      const { code, message } = (event as CustomEvent<{ code: string; message: string }>).detail;
      void loadPlan(true)
        .then((plan) => {
          setBillingOn(plan.billingOn);
          const next = upgradeAskFor(code, message, plan.plan);
          if (next) show(next);
        })
        .catch(() => {
          const next = upgradeAskFor(code, message, null);
          if (next) show(next);
        });
    };
    window.addEventListener(PLAN_REFUSED_EVENT, onRefused);
    return () => {
      stopAsks();
      window.removeEventListener(PLAN_REFUSED_EVENT, onRefused);
    };
  }, []);

  // Back from Stripe with the browser's Back button: the page comes back as it was left, so free the button.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadPlan()
      .then((plan) => setBillingOn(plan.billingOn))
      .catch(() => undefined);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAsk(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const on = useFeatureSet();

  if (!presence.mounted || !shown) return null;
  const plan = PLANS[shown.plan];
  const leaving = presence.leaving;
  const close = () => setAsk(null);

  async function buy() {
    if (!shown) return;
    setBusy(true);
    setError(null);
    try {
      await goToCheckout(shown.plan, interval);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <div
      className={`fixed inset-0 bottom-[var(--cc-below-screen)] z-[56] flex items-end justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:items-center ${leaving ? "pointer-events-none" : ""}`}
      role={leaving ? undefined : "dialog"}
      aria-modal={leaving ? undefined : true}
      aria-labelledby="upgrade-title"
    >
      <button type="button" aria-label="Close" className={`absolute inset-0 bg-black/30 ${leaving ? "cc-shade-out" : "cc-shade-in"}`} onClick={close} />
      <div
        ref={box}
        tabIndex={-1}
        data-companion-avoid=""
        className={`${leaving ? "cc-sink" : "cc-rise"} relative max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-surface p-4 shadow-[var(--shadow-float)] outline-none sm:p-5`}
      >
        <div className="flex items-center gap-3">
          <CompanionMark className="h-10 w-10 shrink-0" />
          <div className="min-w-0">
            <h2 id="upgrade-title" className="font-display fs-19 font-bold leading-tight text-[var(--ink)]">
              Unlock {plan.name}
            </h2>
            <p className="fs-13.5 text-[var(--ink-muted)]">{plan.tagline}</p>
          </div>
        </div>
        {shown.message && <p className="mt-3 fs-14.5 leading-snug text-stone-800">{shown.message}</p>}
        <ul className="mt-3 space-y-1.5">
          {shownHighlights(plan, on).slice(0, 4).map((line) => (
            <li key={line} className="flex gap-2 fs-14 leading-snug text-stone-700">
              <i aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-[2px] bg-[var(--you)]" />
              {line}
            </li>
          ))}
        </ul>
        {billingOn ? (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Seg<BillingInterval>
                label="Billing"
                small
                value={interval}
                onChange={setBilling}
                options={[
                  ["month", "Monthly"],
                  ["year", `Yearly, ${monthsFreeYearly(shown.plan)} months free`],
                ]}
              />
            </div>
            <p className="mt-2 fs-13.5 text-stone-600">{priceLabel(shown.plan, interval)}. Cancel any time.</p>
            {error && (
              <p className="cc-rise mt-2 text-sm text-red-700" role="alert">
                {error}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <Link href="/plan" onClick={close} className="mr-auto fs-13.5 text-stone-600 underline underline-offset-2">
                Compare plans
              </Link>
              <Button variant="quiet" onClick={close}>
                Not now
              </Button>
              <Button variant="primary" data-autofocus onClick={() => void buy()} disabled={busy}>
                {busy ? "Opening checkout…" : `Get ${plan.name}`}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-4 fs-13.5 text-stone-600">Paid plans open soon. Everything you made stays as it is.</p>
            <div className="mt-4 flex justify-end">
              <Button variant="primary" data-autofocus onClick={close}>
                OK
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
