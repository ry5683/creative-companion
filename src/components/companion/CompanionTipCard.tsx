"use client";

import { useShownMode } from "@/lib/companion/store";
import { notNow, openTip, shoo, spotlight, useTips } from "@/lib/companion/tips";
import { companionName, useLook } from "@/lib/look";
import { runTipAction } from "./TipBody";

/**
 * Calm and Quiet: what he noticed, as a card in the page (Lively says it in
 * his speech bubble instead). Up to 3 at a time, each with its fix and Not
 * now; Shoo quiets the lot. Hovering or focusing one lights its spot.
 */
export function CompanionTipCard({ source }: { source: string }) {
  const shown = useShownMode();
  const name = companionName(useLook());
  const tips = useTips();
  const list = tips.lists[source] ?? [];
  if (shown === null || shown === "lively" || !list.length) return null;
  const fresh = openTip(tips)?.source === source;
  const fixAll = tips.fixAll[source];
  return (
    <section className="cc-tipcard cc-rise" data-fresh={fresh ? "" : undefined} aria-label={`${name} noticed something`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-stone-900">
          {name} noticed {list.length > 1 ? `${list.length} things` : "something"}
        </h2>
        {!list.every((tip) => tip.only) && (
          <button type="button" className="-my-1 min-h-6 px-1 text-xs font-medium text-stone-500 hover:underline" onClick={() => shoo(source)}>
            Shoo
          </button>
        )}
      </div>
      {fixAll && (
        <div className="mt-2">
          <button type="button" className="cc-tipcard-btn" data-primary="" onClick={() => fixAll.run()}>
            Fix all {fixAll.count}
          </button>
        </div>
      )}
      {list.length > 3 && <p className="mt-1 text-xs text-stone-500">Showing 3 of {list.length}.</p>}
      <ul className="mt-2 space-y-2">
        {list.slice(0, 3).map((tip) => (
          <li
            key={tip.id}
            className="cc-tipcard-item"
            onPointerEnter={() => tip.at && spotlight(tip.at, 4000)}
            onFocus={() => tip.at && spotlight(tip.at, 4000)}
          >
            <p className="text-sm text-stone-800">
              <span className="font-medium">{tip.title}</span>
              {tip.text ? ` ${tip.text}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {tip.actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  className="cc-tipcard-btn"
                  data-primary={action.primary ? "" : undefined}
                  onClick={() => runTipAction(source, tip, action)}
                >
                  {action.label}
                </button>
              ))}
              {!tip.only && (
                <button type="button" className="cc-tipcard-btn" onClick={() => notNow(source, tip.id)}>
                  Not now
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
