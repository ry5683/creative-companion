"use client";

import { ViewTransition, startTransition, useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { FeatureStatus } from "@/lib/readiness";

/**
 * Setup: every feature that waits on a step only the founder can take, and
 * whether people can see it yet (lib/readiness.ts). Hidden ones come first,
 * each with what's still to do, in order. The checks are real (settings,
 * database, Stripe, Supabase), so this is also how to confirm a step worked:
 * do it, then press Check again.
 *
 * It reads none of the admin board's own tables, so it works before the
 * board is set up.
 */
export function SetupSection() {
  const [features, setFeatures] = useState<FeatureStatus[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback((fresh: boolean) => {
    return api<{ features: FeatureStatus[] }>(`/api/admin/setup${fresh ? "?fresh=1" : ""}`)
      .then((r) => {
        startTransition(() => setFeatures(r.features));
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const hidden = features?.filter((f) => !f.on) ?? [];
  const shown = features?.filter((f) => f.on) ?? [];

  return (
    <div className="grid gap-4">
      <p className="m-0 fs-14 leading-snug text-[var(--ink-muted)]">
        People only see a feature once every step it needs is done. Until then it isn&apos;t there at all: no button, no menu item, no plan line.
        Do a step, then check again.
      </p>
      <div className="flex">
        <button type="button" className="cc-b cc-b-sm cc-b-ghost" disabled={checking} onClick={() => {
            setChecking(true);
            void load(true);
          }}>
          {checking ? "Checking…" : "Check again"}
        </button>
      </div>
      {error && (
        <p role="alert" className="m-0 cc-rise text-[var(--danger)]">
          {error}
        </p>
      )}
      {features && (
        <ViewTransition enter="cc-pane" update="cc-glide" default="none">
          <div className="grid gap-4">
            <section className="grid gap-2" aria-labelledby="setup-hidden">
              <h3 id="setup-hidden" className="m-0 fs-15 font-semibold text-[var(--ink)]">
                Hidden from people <span className="tabular-nums text-[var(--ink-muted)]">{hidden.length}</span>
              </h3>
              {hidden.length === 0 ? (
                <p className="m-0 fs-14 text-[var(--ink-muted)]">Nothing. Every feature works end to end.</p>
              ) : (
                <ul className="m-0 grid list-none gap-3 p-0">
                  {hidden.map((f) => (
                    <li key={f.id} className="cc-card gap-1.5">
                      <p className="m-0 fs-15 font-semibold text-[var(--ink)]">{f.name}</p>
                      <p className="m-0 fs-13 leading-snug text-[var(--ink-muted)]">Shows: {f.shows}</p>
                      <ol className="m-0 grid gap-1 pl-5 fs-14 leading-snug text-[var(--ink)]">
                        {f.missing.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="grid gap-2" aria-labelledby="setup-shown">
              <h3 id="setup-shown" className="m-0 fs-15 font-semibold text-[var(--ink)]">
                Working and shown <span className="tabular-nums text-[var(--ink-muted)]">{shown.length}</span>
              </h3>
              <ul className="m-0 grid list-none gap-1.5 p-0">
                {shown.map((f) => (
                  <li key={f.id} className="fs-14 leading-snug text-[var(--ink)]">
                    <b className="font-semibold">{f.name}</b> <span className="text-[var(--ink-muted)]">· {f.shows}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </ViewTransition>
      )}
    </div>
  );
}
