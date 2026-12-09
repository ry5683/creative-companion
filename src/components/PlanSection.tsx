"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { companionReact, companionSay } from "@/lib/companion/store";
import { goToBilling, goToCheckout, planStatusLine, shortDate, syncPlan, usePlan } from "@/lib/planClient";
import { useFeatureSet } from "@/lib/useFeatures";
import { PLAN_IDS, PLANS, TRIAL_DAYS, atLeast, monthsFreeYearly, shownHighlights, type BillingInterval, type MyPlan, type PlanId } from "@/lib/plans";
import { useHosted } from "@/lib/useHosted";
import { FORWARD } from "./PageMotion";
import { TesterAsk } from "./TesterAsk";
import { Button, buttonClass, Seg } from "./ui";

/** Where Stripe sent the person back to, from the address (?plan=): paid, came back from billing, or left checkout. */
type Return = "welcome" | "back" | "not-now" | null;

function readReturn(): Return {
  const value = new URLSearchParams(window.location.search).get("plan");
  return value === "welcome" || value === "back" || value === "not-now" ? value : null;
}

/**
 * The Plan page (/plan): which plan you're on, how much of it you've used,
 * and the three plans side by side with one button to change. Paying and
 * managing billing happen on Stripe's own pages, which send you back here.
 * Opened from the account menu, Settings, Home's plan line and the upgrade
 * sheet. The local app has no plans, so it says so instead.
 */
export function PlanView() {
  const hosted = useHosted();
  return (
    <div className="cc-rise grid gap-4">
      <header className="grid gap-1">
        <p className="cc-mono m-0">Plans and billing</p>
        <h1 className="cc-h !m-0">Your plan</h1>
      </header>
      {hosted ? (
        <>
          <PlanSection />
          <TesterAsk />
          <GoodToKnow />
        </>
      ) : (
        <section className="cc-card">
          <p className="fs-15 text-[var(--ink)]">
            The app on your own computer has everything in Studio, with nothing to pay and nothing counted.
          </p>
        </section>
      )}
    </div>
  );
}

/** Plain answers to what people wonder before they pay. */
function GoodToKnow() {
  const lines = [
    "Cancel any time, right here. You keep your plan until the end of what you paid for, then you're on Free.",
    "Everything you made stays yours on every plan, even after you cancel.",
    "The companion is the same on every plan: every mode, mood, shape and color. His mood never changes how well he helps.",
    "The sample shoot from the tour never counts toward your shoots.",
    `Picking a plan during your ${TRIAL_DAYS}-day free trial keeps the free days. Your first payment comes when they run out.`,
    "Payments go through Stripe. Your card goes straight to Stripe and never touches this app.",
  ];
  return (
    <section className="cc-card" aria-labelledby="plan-good-to-know">
      <h2 id="plan-good-to-know">Good to know</h2>
      <ul className="mt-1 space-y-1.5">
        {lines.map((line) => (
          <li key={line} className="flex gap-2 fs-14 leading-snug text-stone-700">
            <i aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-[2px] bg-[var(--you)]" />
            {line}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Settings, Plan: a short line on your plan and the way to the Plan page,
 * where the plans and billing live.
 */
export function PlanSummary() {
  const plan = usePlan();
  const router = useRouter();
  // Checkouts started before the Plan page existed still come back to Settings: send them on.
  useEffect(() => {
    const came = readReturn();
    if (came) router.replace(`/plan?plan=${came}`);
  }, [router]);
  const paying = plan?.source === "paid";
  return (
    <section id="plan" aria-labelledby="plan-title" className="glass scroll-mt-36 rounded-[20px] px-[18px] pb-4 pt-1">
      <h2 id="plan-title" className="font-display mb-0.5 mt-3.5 fs-19 font-bold leading-[1.1] text-[var(--ink)]">
        Plan
      </h2>
      {plan ? <Current plan={plan} /> : <p className="py-2 fs-14 text-stone-600">Reading your plan…</p>}
      <div className="cc-actions mt-3">
        <Link href="/plan" transitionTypes={FORWARD} className={buttonClass(paying || !plan?.billingOn ? "secondary" : "primary")}>
          {paying ? "Change or cancel" : plan?.billingOn ? "See plans" : "About plans"}
        </Link>
      </div>
    </section>
  );
}

/** Your plan, your usage, and the plans side by side. */
function PlanSection() {
  const plan = usePlan();
  const [interval, setBilling] = useState<BillingInterval>("year");
  const [busy, setBusy] = useState<PlanId | "billing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState<Return>(null);
  // Paid, but the plan hasn't caught up yet (the payment is still being confirmed).
  const [waiting, setWaiting] = useState(false);

  // Back from Stripe: read the plan fresh from Stripe (not waiting on the webhook), then tidy the address.
  useEffect(() => {
    const came = readReturn();
    if (!came) return;
    // Read once after the page mounts: the address is only known in the browser, and is tidied right after.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBack(came);
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (came === "not-now") {
      companionSay("No problem. Nothing was charged.", 2400);
      return;
    }
    let alive = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const check = (tries: number) =>
      syncPlan()
        .then((now) => {
          if (!alive || came !== "welcome") return;
          if (now.source === "paid") {
            setWaiting(false);
            companionReact("joy", "stage");
            companionSay("Thank you. Let's make something good.", 2600);
          } else if (tries > 0) {
            setWaiting(true);
            again = setTimeout(() => void check(tries - 1), 2500);
          }
        })
        .catch(() => {
          if (alive && came === "welcome" && tries > 0) again = setTimeout(() => void check(tries - 1), 2500);
        });
    void check(came === "welcome" ? 4 : 0);
    return () => {
      alive = false;
      clearTimeout(again);
    };
  }, []);

  // Back from Stripe with the browser's Back button: the page comes back as it was left, so free the buttons.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  async function run(what: PlanId | "billing", action: () => Promise<void>) {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(null);
    }
  }

  return (
    <section aria-label="Your plan and the plans you can pick" className="cc-card !gap-0">
      {!plan ? (
        <p className="py-3 fs-14 text-stone-600" aria-busy="true">
          Reading your plan…
        </p>
      ) : (
        <>
          <div role="status">
            {back === "welcome" && plan.source === "paid" && (
              <p className="cc-rise mb-2 rounded-[12px] bg-[var(--peri-tint)] px-3 py-2 fs-14 text-[var(--ink)]">
                Welcome to {PLANS[plan.paidPlan].name}. Thank you for backing Creative Companion.
              </p>
            )}
            {back === "welcome" && plan.source !== "paid" && waiting && (
              <p className="cc-rise mb-2 rounded-[12px] bg-[var(--peri-tint)] px-3 py-2 fs-14 text-[var(--ink)]">
                Thanks! Stripe is still confirming your payment. Your plan updates here in a moment.
              </p>
            )}
            {back === "not-now" && (
              <p className="cc-rise mb-2 fs-14 text-stone-600">You left checkout, so nothing was charged. Pick a plan whenever you like.</p>
            )}
          </div>
          <Current plan={plan} />
          <Usage plan={plan} />
          {plan.billingOn ? (
            <>
              <div className="cc-actions mt-4">
                <Seg<BillingInterval>
                  label="Billing"
                  small
                  value={interval}
                  onChange={setBilling}
                  options={[
                    ["month", "Monthly"],
                    ["year", `Yearly, ${monthsFreeYearly("creator")} months free`],
                  ]}
                />
                {plan.hasBilling && (
                  <Button disabled={busy !== null} onClick={() => void run("billing", goToBilling)}>
                    {busy === "billing" ? "Opening…" : "Manage billing"}
                  </Button>
                )}
              </div>
              {error && (
                <p className="cc-rise mt-2 text-sm text-red-700" role="alert">
                  {error}
                </p>
              )}
              <div className="mt-3 grid gap-2.5 min-[720px]:grid-cols-3" data-guide="plan-cards">
                {PLAN_IDS.map((id) => (
                  <PlanCard
                    key={id}
                    id={id}
                    mine={plan}
                    interval={interval}
                    busy={busy === id}
                    disabled={busy !== null}
                    onPick={() => void run(id, () => (id === "free" || plan.paidPlan !== "free" ? goToBilling() : goToCheckout(id, interval)))}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="mt-3 fs-13.5 text-stone-600" data-guide="plan-cards">
              Paid plans open soon. Everything you make now stays yours.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** The plan in force, and one line on where it stands. */
function Current({ plan }: { plan: MyPlan }) {
  return (
    <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <b className="font-display fs-17 text-[var(--ink)]">{PLANS[plan.plan].name}</b>
      {(plan.source === "trial" || plan.source === "tester") && (
        <span className="rounded-full bg-[var(--peri-tint)] px-2 py-0.5 fs-12 font-semibold text-[var(--ink)]">
          {plan.source === "trial" ? "Trial" : "Tester"}
        </span>
      )}
      <p className={`w-full fs-13.5 leading-snug ${plan.status === "past_due" ? "text-red-700" : "text-stone-600"}`}>{planStatusLine(plan)}</p>
    </div>
  );
}

/** Shoots this month and AI requests today, as small bars. */
function Usage({ plan }: { plan: MyPlan }) {
  const studio = plan.plan === "studio";
  return (
    <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
      <Meter
        label={studio ? "Shoots in the last 30 days" : "Shoots this month"}
        used={plan.shootsUsed}
        limit={studio ? null : plan.shootsLimit}
        note={
          !studio && plan.shootsUsed >= plan.shootsLimit && plan.nextShootFreesAt ? `Next one frees up ${shortDate(plan.nextShootFreesAt)}.` : undefined
        }
      />
      <Meter label="AI requests today" used={plan.aiUsedToday} limit={plan.aiLimit} />
    </div>
  );
}

function Meter({ label, used, limit, note }: { label: string; used: number; limit: number | null; note?: string }) {
  const share = limit ? Math.min(1, used / limit) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 fs-13.5">
        <span className="text-stone-700">{label}</span>
        <span className="tabular-nums text-[var(--ink)]">{limit === null ? used : `${used} of ${limit}`}</span>
      </div>
      {limit !== null && (
        <div
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--line)]"
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
        >
          <div className={`h-full rounded-full ${share >= 1 ? "bg-[var(--signal-miss)]" : "bg-[var(--you)]"}`} style={{ width: `${share * 100}%` }} />
        </div>
      )}
      {note && <p className="mt-1 fs-12.5 text-stone-600">{note}</p>}
    </div>
  );
}

/** The monthly price to show: the yearly price spread over 12 months, rounded. */
function monthly(id: PlanId, interval: BillingInterval): number {
  const { month, year } = PLANS[id].price;
  return interval === "year" ? Math.round(year / 12) : month;
}

/** One plan, with its price for the chosen interval and what it includes. */
function PlanCard({
  id,
  mine,
  interval,
  busy,
  disabled,
  onPick,
}: {
  id: PlanId;
  mine: MyPlan;
  interval: BillingInterval;
  busy: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const plan = PLANS[id];
  const on = useFeatureSet();
  // During the trial no card is "yours" yet; Studio says it's being tried.
  const current = mine.source !== "trial" && id === mine.plan;
  const trying = mine.source === "trial" && id === "studio";
  // What they pay for decides the buttons: buying starts at checkout, changing a paid plan happens in billing.
  const paying = mine.paidPlan;
  const up = !atLeast(paying, id);
  let action: string | null = null;
  if (current || (id === paying && paying !== "free")) action = null;
  else if (id === "free") action = paying !== "free" ? "Cancel in billing" : null;
  else if (paying === "free") action = `Get ${plan.name}`;
  else action = `Switch to ${plan.name}`;
  return (
    <div className={`flex flex-col rounded-[16px] border p-3.5 ${current || trying ? "border-[var(--ink)]" : "border-[var(--line)]"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <b className="font-display fs-16 text-[var(--ink)]">{plan.name}</b>
        {current && <span className="fs-12 font-semibold text-[var(--ink-muted)]">Your plan</span>}
        {trying && <span className="fs-12 font-semibold text-[var(--ink-muted)]">Trying now</span>}
      </div>
      <p className="fs-13 text-[var(--ink-muted)]">{plan.tagline}</p>
      <p className="mt-2 tabular-nums text-[var(--ink)]">
        <b className="font-display fs-22">${monthly(id, interval)}</b>
        <span className="fs-13 text-stone-600">{id === "free" ? " forever" : "/mo"}</span>
      </p>
      <p className="min-h-[1.2em] fs-12 text-stone-600">
        {id === "free" ? "" : interval === "year" ? `Billed $${PLANS[id].price.year} yearly, ${monthsFreeYearly(id)} months free` : "Billed monthly"}
      </p>
      <ul className="mt-2 flex-1 space-y-1">
        {shownHighlights(plan, on).map((line) => (
          <li key={line} className="flex gap-2 fs-13 leading-snug text-stone-700">
            <i aria-hidden className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-[2px] bg-[var(--you)]" />
            {line}
          </li>
        ))}
      </ul>
      {action && (
        <Button className="mt-3" variant={up ? "primary" : "secondary"} disabled={disabled} onClick={onPick}>
          {busy ? "Opening…" : action}
        </Button>
      )}
    </div>
  );
}
