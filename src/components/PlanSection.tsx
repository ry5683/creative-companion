"use client";

import { useEffect, useState } from "react";
import { companionReact, companionSay } from "@/lib/companion/store";
import { goToBilling, goToCheckout, planChanged, planStatusLine, shortDate, usePlan } from "@/lib/planClient";
import { PLAN_IDS, PLANS, atLeast, monthsFreeYearly, type BillingInterval, type MyPlan, type PlanId } from "@/lib/plans";
import { Button, Seg } from "./ui";

/**
 * Settings, Plan: which plan you're on, how much of it you've used, and the
 * three plans side by side with one button to change. Paying and managing
 * billing happen on Stripe's own pages. Shown only online: the local app
 * has no plans.
 */
export function PlanSection() {
  const plan = usePlan();
  const [interval, setBilling] = useState<BillingInterval>("year");
  const [busy, setBusy] = useState<PlanId | "billing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Settings renders only in the browser (SettingsView waits to mount), so the address can be read here.
  const [welcome] = useState(() => new URLSearchParams(window.location.search).get("plan") === "welcome");

  // Back from checkout: Stripe's webhook may land a moment after the page, so read the plan again shortly.
  useEffect(() => {
    if (!welcome) return;
    companionReact("joy", "stage");
    companionSay("Thank you. Let's make something good.", 2600);
    const again = setTimeout(planChanged, 2500);
    window.history.replaceState(null, "", `${window.location.pathname}#plan`);
    return () => clearTimeout(again);
  }, [welcome]);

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
    <section id="plan" aria-labelledby="plan-title" className="glass scroll-mt-36 rounded-[20px] px-[18px] pb-4 pt-1">
      <h2 id="plan-title" className="font-display mb-0.5 mt-3.5 text-[19px] font-bold leading-[1.1] text-[var(--ink)]">
        Plan
      </h2>
      {!plan ? (
        <p className="py-3 text-[14px] text-stone-600" aria-busy="true">
          Reading your plan…
        </p>
      ) : (
        <>
          {welcome && plan.source === "paid" && (
            <p className="cc-rise mt-2 rounded-[12px] bg-[var(--peri-tint)] px-3 py-2 text-[14px] text-[var(--ink)]" role="status">
              Welcome to {PLANS[plan.paidPlan].name}. Thank you for backing Creative Companion.
            </p>
          )}
          <Current plan={plan} />
          <Usage plan={plan} />
          {plan.billingOn ? (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Seg<BillingInterval>
                  label="Billing"
                  small
                  value={interval}
                  onChange={setBilling}
                  options={[
                    ["month", "Monthly"],
                    ["year", "Yearly, 2 months free"],
                  ]}
                />
                {plan.hasBilling && (
                  <Button className="ml-auto" disabled={busy !== null} onClick={() => void run("billing", goToBilling)}>
                    {busy === "billing" ? "Opening…" : "Manage billing"}
                  </Button>
                )}
              </div>
              {error && (
                <p className="cc-rise mt-2 text-sm text-red-700" role="alert">
                  {error}
                </p>
              )}
              <div className="mt-3 grid gap-2.5 min-[720px]:grid-cols-3">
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
            <p className="mt-3 text-[13.5px] text-stone-600">Paid plans open soon. Everything you make now stays yours.</p>
          )}
          <p className="mt-3 text-[13px] leading-snug text-[var(--ink-muted)]">
            The companion is the same on every plan: every mode, mood, shape and color. His mood never changes how well he helps.
          </p>
        </>
      )}
    </section>
  );
}

/** The plan in force, and one line on where it stands. */
function Current({ plan }: { plan: MyPlan }) {
  return (
    <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <b className="font-display text-[17px] text-[var(--ink)]">{PLANS[plan.plan].name}</b>
      {(plan.source === "trial" || plan.source === "tester") && (
        <span className="rounded-full bg-[var(--peri-tint)] px-2 py-0.5 text-[12px] font-semibold text-[var(--ink)]">
          {plan.source === "trial" ? "Trial" : "Tester"}
        </span>
      )}
      <p className={`w-full text-[13.5px] leading-snug ${plan.status === "past_due" ? "text-red-700" : "text-stone-600"}`}>{planStatusLine(plan)}</p>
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
      <div className="flex items-baseline justify-between gap-2 text-[13.5px]">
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
      {note && <p className="mt-1 text-[12.5px] text-stone-600">{note}</p>}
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
        <b className="font-display text-[16px] text-[var(--ink)]">{plan.name}</b>
        {current && <span className="text-[12px] font-semibold text-[var(--ink-muted)]">Your plan</span>}
        {trying && <span className="text-[12px] font-semibold text-[var(--ink-muted)]">Trying now</span>}
      </div>
      <p className="text-[13px] text-[var(--ink-muted)]">{plan.tagline}</p>
      <p className="mt-2 tabular-nums text-[var(--ink)]">
        <b className="font-display text-[22px]">${monthly(id, interval)}</b>
        <span className="text-[13px] text-stone-600">{id === "free" ? " forever" : "/mo"}</span>
      </p>
      <p className="min-h-[1.2em] text-[12px] text-stone-600">
        {id === "free" ? "" : interval === "year" ? `Billed $${PLANS[id].price.year} yearly, ${monthsFreeYearly(id)} months free` : "Billed monthly"}
      </p>
      <ul className="mt-2 flex-1 space-y-1">
        {plan.highlights.map((line) => (
          <li key={line} className="flex gap-2 text-[13px] leading-snug text-stone-700">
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
