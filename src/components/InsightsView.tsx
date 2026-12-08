"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { FunnelSummary } from "@/lib/analytics";

/**
 * The founder's Insights page (GET /api/insights): six numbers that say
 * whether Creative Companion is working, from the website to people coming
 * back each week. Counts only, with no cookies or trackers behind them
 * (lib/analytics.ts). Testers get "this page is for the founder".
 */

const PERIODS = [7, 28, 90] as const;

const percent = (value: number | null) =>
  value === null ? "–" : `${Math.round(value * 100)}%`;

function duration(seconds: number | null): string {
  if (seconds === null) return "–";
  if (seconds < 90) return `${Math.round(seconds)} s`;
  return `${(seconds / 60).toFixed(1)} min`;
}

/** One measure: its headline number, what it means, and the counts behind it. */
function Tile({
  title,
  value,
  detail,
}: {
  title: string;
  value: string;
  detail: string;
}) {
  return (
    <section className="cc-card">
      <h2 className="m-0 text-sm font-semibold text-[var(--ink-muted)]">
        {title}
      </h2>
      <p className="m-0 font-display fs-34 font-bold leading-none tracking-[-0.03em] text-[var(--ink)]">
        {value}
      </p>
      <p className="m-0 text-sm text-[var(--ink-muted)]">{detail}</p>
    </section>
  );
}

/**
 * `days` given: part of the admin board, which picks the period and has its
 * own title, so this shows only the measures.
 */
export function InsightsView({ days: fixedDays }: { days?: number } = {}) {
  const [pickedDays, setDays] = useState<(typeof PERIODS)[number]>(28);
  const days = fixedDays ?? pickedDays;
  const embedded = fixedDays !== undefined;
  const [summary, setSummary] = useState<FunnelSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<{ summary: FunnelSummary }>(`/api/insights?days=${days}`)
      .then((r) => {
        if (!live) return;
        setSummary(r.summary);
        setError(null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [days]);

  const s = summary;
  const lastWeek = s?.returning.at(-1);
  return (
    <div className="grid gap-6">
      {!embedded && (
        <header className="grid gap-2">
          <h1 className="cc-h">Insights</h1>
          <p className="cc-sub">
            From the website to coming back each week. Counted without cookies
            or trackers, never with Do Not Track or Global Privacy Control, and
            nothing here names anyone.
          </p>
          <div className="flex gap-2" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                className={`cc-b cc-b-sm ${p === days ? "cc-b-pri" : "cc-b-ghost"}`}
                aria-pressed={p === days}
                onClick={() => setDays(p)}
              >
                Last {p} days
              </button>
            ))}
          </div>
        </header>
      )}

      {error && (
        <p role="alert" className="m-0 text-[var(--danger)]">
          {error}
        </p>
      )}

      {s && (
        <div className="cc-loaded grid gap-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Tile
              title="Landing page to early access"
              value={percent(s.site.viewToEarly)}
              detail={`${s.site.early} of ${s.site.views} visitors asked for access. ${s.site.demos} tried the demo (${percent(s.site.viewToDemo)}).`}
            />
            <Tile
              title="Quick start finished"
              value={percent(s.onboarding.completion)}
              detail={`${s.onboarding.finished} of ${s.onboarding.opened} who opened it. ${s.onboarding.skipped} chose Not now.`}
            />
            <Tile
              title="Time to the first sample"
              value={duration(s.firstSample.medianSeconds)}
              detail={`Median from opening the quick start, over ${s.firstSample.count} ${s.firstSample.count === 1 ? "person" : "people"}. The target is under 3 minutes.`}
            />
            <Tile
              title="Approved as first written"
              value={percent(s.approvals.firstVersionRate)}
              detail={`${s.approvals.atFirstVersion} of ${s.approvals.total} approvals were the first version, ${s.approvals.unedited} with no edits. ${s.approvals.revisions} rewrites asked for.`}
            />
            <Tile
              title="Came back the next week"
              value={
                lastWeek ? `${lastWeek.returning} of ${lastWeek.active}` : "–"
              }
              detail={
                lastWeek
                  ? `Active the week of ${lastWeek.week} and also the week before.`
                  : "Needs two weeks of signed-in use."
              }
            />
            <Tile
              title="“That sounds like me”"
              value={percent(s.satisfaction.soundsLikeMe)}
              detail={`Rated 4 or 5 of ${s.satisfaction.ratings} ratings${s.satisfaction.average === null ? "" : `, average ${s.satisfaction.average.toFixed(1)}`}. The target is 3 of 5 testers.`}
            />
          </div>

          {!embedded && (
            <section className="cc-card overflow-x-auto">
              <h2 className="m-0 font-display fs-19 font-bold">Day by day</h2>
              {s.days.length === 0 ? (
                <p className="m-0 text-sm text-[var(--ink-muted)]">
                  Nothing counted yet in this period.
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-[var(--ink-muted)]">
                    <tr>
                      <th className="py-1 pr-4 font-medium">Day</th>
                      <th className="py-1 pr-4 text-right font-medium">
                        Landing visitors
                      </th>
                      <th className="py-1 pr-4 text-right font-medium">Demo</th>
                      <th className="py-1 pr-4 text-right font-medium">
                        Early access
                      </th>
                      <th className="py-1 text-right font-medium">
                        Signed-in people
                      </th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {[...s.days].reverse().map((d) => (
                      <tr key={d.day} className="border-t border-[var(--line)]">
                        <td className="py-1.5 pr-4">{d.day}</td>
                        <td className="py-1.5 pr-4 text-right">{d.views}</td>
                        <td className="py-1.5 pr-4 text-right">{d.demos}</td>
                        <td className="py-1.5 pr-4 text-right">{d.early}</td>
                        <td className="py-1.5 text-right">{d.active}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
