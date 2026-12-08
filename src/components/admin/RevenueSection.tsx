"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { money, type Revenue } from "@/lib/admin/revenue";
import { BarRow, percent, SetupNote, Stat, StatGrid } from "./AdminParts";

/**
 * Your money, from Stripe: monthly recurring revenue, subscribers per plan,
 * what came in over the period and where it went (Stripe's fees, refunds),
 * what you keep, what's left after AI, churn, and six months of trend.
 */

const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

export function RevenueSection({ days, aiCost }: { days: number; aiCost: number }) {
  const [revenue, setRevenue] = useState<Revenue | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<{ revenue: Revenue }>(`/api/admin/revenue?days=${days}`)
      .then((r) => {
        if (!live) return;
        setRevenue(r.revenue);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [days]);

  if (error) return <SetupNote>{error}</SetupNote>;
  if (!revenue) return <p className="m-0 fs-14 text-[var(--ink-muted)]">Asking Stripe…</p>;

  const r = revenue;
  const s = r.subscriptions;
  const p = r.period;
  // The board's AI cost is in dollars; revenue is in cents.
  const afterAi = p.net - Math.round(aiCost * 100);
  const topMonth = Math.max(0, ...r.months.map((m) => m.net));

  return (
    <div className="cc-loaded grid gap-4">
      {r.mode !== "live" && (
        <SetupNote>
          {r.mode === "sample"
            ? "A made-up sample: Stripe isn't connected on this computer."
            : "Stripe test mode: these are test payments, not real money. Switch STRIPE_SECRET_KEY to a live key when you launch."}
        </SetupNote>
      )}
      {r.truncated && <SetupNote>There were more Stripe records than the board reads at once, so some totals may be low. Stripe&apos;s dashboard has the full list.</SetupNote>}

      <StatGrid>
        <Stat label="Monthly recurring revenue" value={money(s.mrr)} detail={`${money(s.arr)} a year at this rate. List prices, before coupons.`} />
        <Stat label="Paying subscribers" value={s.paying} detail={`${s.trialing} in a Stripe trial${s.pastDue ? ` · ${s.pastDue} payment failed` : ""}`} />
        <Stat label={`Churn, ${days} days`} value={percent(s.churn)} detail={`${s.canceled} ended · ${s.started} started · ${s.endingSoon} set to end`} />
        <Stat label="Average per subscriber" value={s.arpu === null ? "–" : money(s.arpu)} detail="A month" />
      </StatGrid>

      <section className="cc-card">
        <h2>Last {days} days: where the money went</h2>
        <dl className="m-0 grid gap-1.5 fs-14">
          <Line term="Customers paid" value={money(p.gross)} note={`${p.payments} ${p.payments === 1 ? "payment" : "payments"}`} />
          <Line term="Stripe's card fees" value={`− ${money(p.processingFees)}`} />
          <Line term="Stripe Billing and Tax" value={`− ${money(p.stripeCharges)}`} />
          <Line term="Refunds" value={`− ${money(p.refunds)}`} />
          {p.adjustments !== 0 && <Line term="Disputes and adjustments" value={money(p.adjustments)} />}
          <Line term="You keep" value={money(p.net)} strong note={p.stripeShare === null ? undefined : `Stripe kept ${percent(p.stripeShare)} of what came in`} />
          <Line term="AI cost (estimated)" value={`− ${money(Math.round(aiCost * 100))}`} />
          <Line term="Left after AI" value={money(afterAi)} strong warn={afterAi < 0} />
        </dl>
        <p className="m-0 fs-12.5 text-[var(--ink-muted)]">
          From Stripe&apos;s balance, so it matches your payouts. Hosting, email and other bills aren&apos;t included.
        </p>
      </section>

      <section className="cc-card overflow-x-auto">
        <h2>Subscribers per plan</h2>
        {s.plans.length === 0 ? (
          <p className="m-0 fs-14 text-[var(--ink-muted)]">Nobody pays yet.</p>
        ) : (
          <table className="w-full fs-13.5">
            <caption className="sr-only">Paying subscribers per plan</caption>
            <thead className="text-left text-[var(--ink-muted)]">
              <tr>
                <th scope="col" className="py-1 pr-4 font-medium">Plan</th>
                <th scope="col" className="py-1 pr-4 font-medium">Billed</th>
                <th scope="col" className="py-1 pr-4 text-right font-medium">Subscribers</th>
                <th scope="col" className="py-1 text-right font-medium">A month</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {s.plans.map((line) => (
                <tr key={`${line.plan}-${line.interval}`} className="border-t border-[var(--line)]">
                  <th scope="row" className="py-1.5 pr-4 text-left font-medium">{line.plan}</th>
                  <td className="py-1.5 pr-4">{line.interval === "month" ? "Monthly" : line.interval === "year" ? "Yearly" : "Other"}</td>
                  <td className="py-1.5 pr-4 text-right">{line.subscribers}</td>
                  <td className="py-1.5 text-right">{money(line.mrr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="cc-card">
        <h2>Six months: what you kept</h2>
        <ul className="m-0 grid list-none gap-3 p-0">
          {r.months.map((m) => (
            <BarRow key={m.month} label={monthName(m.month)} value={Math.round(m.net / 100)} max={Math.round(topMonth / 100)} note={`${money(m.gross)} in, ${money(m.processingFees + m.stripeCharges)} to Stripe, ${money(m.refunds)} refunded`} />
          ))}
        </ul>
        <p className="m-0 fs-12.5 text-[var(--ink-muted)]">Whole dollars kept each month, after Stripe and refunds.</p>
      </section>
    </div>
  );
}

function Line({ term, value, note, strong, warn }: { term: string; value: string; note?: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-3 ${strong ? "border-t border-[var(--line)] pt-1.5 font-semibold" : ""}`}>
      <dt className="text-[var(--ink)]">
        {term}
        {note && <span className="ml-2 fs-12.5 font-normal text-[var(--ink-muted)]">{note}</span>}
      </dt>
      <dd className={`m-0 tabular-nums ${warn ? "text-red-700" : "text-[var(--ink)]"}`}>{value}</dd>
    </div>
  );
}
