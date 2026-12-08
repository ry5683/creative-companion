"use client";

import { dollars } from "@/lib/admin/costs";
import { shortDay, type Board } from "@/lib/admin/board";
import { InsightsView } from "../InsightsView";
import { BarRow, percent } from "./AdminParts";

/**
 * How the app is used: the features used most, where people stop on the way
 * in, the landing page's click-throughs, the quick-start and approval
 * measures (InsightsView), and the day-by-day table.
 */
export function UsageSection({ board }: { board: Board }) {
  const topUse = Math.max(0, ...board.features.map((f) => f.uses));
  const firstStep = board.funnel[0]?.people ?? 0;
  const site = board.overview.site;
  return (
    <div className="grid gap-4">
      <section className="cc-card">
        <h2>Used most</h2>
        <p className="m-0 fs-13 text-[var(--ink-muted)]">Last {board.days} days. AI features show their estimated cost.</p>
        {board.features.length === 0 ? (
          <p className="m-0 fs-14 text-[var(--ink-muted)]">Nothing used in this period yet.</p>
        ) : (
          <ul className="m-0 grid list-none gap-3 p-0">
            {board.features.map((f) => (
              <BarRow
                key={f.name}
                label={f.name}
                value={f.uses}
                max={topUse}
                note={`${f.people} ${f.people === 1 ? "person" : "people"}${f.cost !== null ? `, ${dollars(f.cost)}` : ""}`}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="cc-card">
        <h2>The way in</h2>
        <p className="m-0 fs-13 text-[var(--ink-muted)]">Everyone so far, from getting an account to coming back. The percentage is of the step before, so the smallest one is where people stop.</p>
        <ul className="m-0 grid list-none gap-3 p-0">
          {board.funnel.map((step) => (
            <BarRow
              key={step.label}
              label={step.label}
              value={step.people}
              max={firstStep}
              note={step.fromPrevious === null ? undefined : `${percent(step.fromPrevious)} of the step before`}
            />
          ))}
        </ul>
      </section>

      <section className="cc-card">
        <h2>Landing page</h2>
        {site ? (
          <ul className="m-0 grid list-none gap-3 p-0">
            <BarRow label="Visitors" value={site.views} max={site.views} />
            <BarRow label="Tried the demo" value={site.demos} max={site.views} note={site.views ? `${percent(site.demos / site.views)} of visitors` : undefined} />
            <BarRow label="Asked for access" value={site.early} max={site.views} note={site.views ? `${percent(site.early / site.views)} of visitors` : undefined} />
          </ul>
        ) : (
          <p className="m-0 fs-14 text-[var(--ink-muted)]">No visits counted in this period. Click-throughs show here once the landing page is live again.</p>
        )}
      </section>

      <InsightsView days={board.days} />

      <section className="cc-card overflow-x-auto">
        <h2>Day by day</h2>
        {board.daily.length === 0 ? (
          <p className="m-0 fs-14 text-[var(--ink-muted)]">Nothing counted yet in this period.</p>
        ) : (
          <table className="w-full fs-13.5">
            <caption className="sr-only">Each day of the period, newest first</caption>
            <thead className="text-left text-[var(--ink-muted)]">
              <tr>
                <th scope="col" className="py-1 pr-4 font-medium">Day</th>
                <th scope="col" className="py-1 pr-4 text-right font-medium">New accounts</th>
                <th scope="col" className="py-1 pr-4 text-right font-medium">People active</th>
                <th scope="col" className="py-1 pr-4 text-right font-medium">Shoots</th>
                <th scope="col" className="py-1 pr-4 text-right font-medium">AI requests</th>
                <th scope="col" className="py-1 text-right font-medium">AI cost</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {board.daily.map((d) => (
                <tr key={d.day} className="border-t border-[var(--line)]">
                  <th scope="row" className="py-1.5 pr-4 text-left font-normal">{shortDay(d.day)}</th>
                  <td className="py-1.5 pr-4 text-right">{d.signups}</td>
                  <td className="py-1.5 pr-4 text-right">{d.active}</td>
                  <td className="py-1.5 pr-4 text-right">{d.shoots}</td>
                  <td className="py-1.5 pr-4 text-right">{d.aiCalls}</td>
                  <td className="py-1.5 text-right">{dollars(d.aiCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
