"use client";

import { companionReact, companionSay } from "@/lib/companion/store";
import { bornMeetAt } from "@/lib/companion/born";
import { afterFix, closeTips, nextTip, notNow, shoo, tipState, useTips, type Tip, type TipAction } from "@/lib/companion/tips";
import { Named } from "../Named";

/**
 * Runs a tip's action. If it fixed the finding, the next one shows ("Fixed.
 * Next one:"), or he says that's everything. The page re-checks right after
 * the change, so this looks a moment later.
 */
export function runTipAction(source: string, tip: Tip, action: TipAction): void {
  // A tour stop: its own buttons decide what shows next.
  if (tip.stay) {
    action.run();
    return;
  }
  // A change he made: the idea-born burst meets over the exact words he
  // pointed at (when the tip has them and they're on screen), else over the
  // field that changed.
  const choices = tip.at?.split(" || ") ?? [];
  bornMeetAt(action.notFix || choices.length < 2 ? null : choices[0]);
  if (action.notFix) {
    action.run();
    closeTips();
    return;
  }
  // A one-off (the approve warning): it's done, but other findings may be left.
  if (tip.only) {
    action.run();
    closeTips();
    companionReact("nod");
    companionSay("Fixed.", 1500);
    return;
  }
  action.run();
  companionReact("nod");
  setTimeout(() => {
    const left = tipState().lists[source] ?? [];
    if (left.some((t) => t.id === tip.id)) return closeTips();
    if (left.length) afterFix(source, "Fixed. Next one:");
    else {
      closeTips();
      companionSay("Fixed. That's everything.", 1900);
    }
  }, 120);
}

/** Buttons explained in his bubble: each drawn as it looks, with what it does. */
export function TipLegend({ legend }: { legend?: Tip["legend"] }) {
  if (!legend?.length) return null;
  return (
    <ul className="cc-bubble-legend">
      {legend.map((item) => (
        <li key={item.label}>
          <span className="cc-bubble-btn" data-look={item.primary ? "primary" : undefined} aria-hidden>
            {item.label}
          </span>
          <span>
            <span className="sr-only">{item.label}: </span>
            {item.means}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The inside of his speech bubble: what he noticed, the fix, Not now, Shoo, and the next one. */
export function TipBody({ open }: { open: { source: string; tip: Tip; index: number; count: number; lead?: string } }) {
  const { source, tip, index, count, lead } = open;
  const fixAll = useTips().fixAll[source];
  return (
    <>
      {lead && <span className="cc-bubble-lead">{lead}</span>}
      <b className="cc-bubble-title"><Named text={tip.title} youOnly pop /></b>
      {tip.text && <p className="cc-bubble-text"><Named text={tip.text} youOnly pop from={tip.title.split(/\s+/).length} /></p>}
      {/* His work bar (lib/companion/status.ts): fills while he works, and all the way when he's done. */}
      {tip.status?.progress && (
        <span className="cc-work-bar" data-done={tip.status.progress === "done" ? "" : undefined} aria-hidden>
          <i />
        </span>
      )}
      <TipLegend legend={tip.legend} />
      {/* Ways out first (Shoo, Not now), then the fixes, so the fix he suggests sits last, on the right. */}
      <div className="cc-bubble-acts" data-tour={tip.stay ? "" : undefined} hidden={tip.only && !tip.actions.length && !fixAll ? true : undefined}>
        {!tip.only && (
          <>
            <button type="button" className="cc-bubble-btn" data-link="" title="Quiet on everything here until you reload" onClick={() => {
                shoo(source);
                companionReact("sad");
              }}>
              Shoo
            </button>
            <button
              type="button"
              className="cc-bubble-btn"
              onClick={() => {
                notNow(source, tip.id);
                companionReact("sad");
              }}
            >
              Not now
            </button>
          </>
        )}
        {fixAll && (
          <button type="button" className="cc-bubble-btn" onClick={() => fixAll.run()}>
            Fix all {fixAll.count}
          </button>
        )}
        {tip.actions.map((action) => (
          <button
            key={action.label}
            type="button"
            className="cc-bubble-btn"
            data-primary={action.primary ? "" : undefined}
            data-link={action.quiet ? "" : undefined}
            onClick={() => runTipAction(source, tip, action)}
          >
            {action.label}
          </button>
        ))}
      </div>
      {count > 1 && (
        <div className="cc-bubble-pages">
          <span>
            {index + 1} of {count}
          </span>
          <button type="button" className="cc-bubble-btn" data-link="" onClick={() => nextTip()}>
            Next ›
          </button>
        </div>
      )}
    </>
  );
}
