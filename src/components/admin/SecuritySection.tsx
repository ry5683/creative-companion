"use client";

import { ViewTransition, startTransition, useCallback, useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { ago } from "@/lib/admin/board";
import { actorLabel, eventTitle, subjectLabel, type AuditEvent, type AuditView } from "@/lib/admin/audit";

/**
 * Security: every change to someone's account that they didn't make
 * themselves, with who made it, caught by the database itself (so a change
 * made straight in the Supabase dashboard shows here too). The ones that
 * need a look were also emailed to you and sent to your devices; changes
 * you made on this board, and Stripe's billing updates, are listed without
 * an alert. Only you can read this.
 */
export function SecuritySection({ onUnseen }: { onUnseen: (count: number) => void }) {
  const [alertsOnly, setAlertsOnly] = useState(true);
  const [view, setView] = useState<AuditView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (only: boolean) =>
      api<AuditView>(`/api/admin/security${only ? "?alerts=1" : ""}`)
        .then((next) => {
          startTransition(() => setView(next));
          onUnseen(next.unseen);
          setError(null);
        })
        .catch((e: Error) => setError(e.message)),
    [onUnseen],
  );

  useEffect(() => {
    void load(alertsOnly);
  }, [load, alertsOnly]);

  async function seenAll() {
    setBusy(true);
    try {
      await api("/api/admin/security", jsonRequest("POST", { seen: true }));
      await load(alertsOnly);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <p className="m-0 fs-14 text-[var(--ink-muted)]">
        Changes to people&apos;s accounts that they didn&apos;t make themselves: plans, testers, admins, emails, sign-in methods, allowances.
        The database catches them, including changes made straight in the Supabase dashboard. Ones that need a look are emailed to you and sent to
        your devices right away.
      </p>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show">
        <button type="button" aria-pressed={alertsOnly} onClick={() => setAlertsOnly(true)} className={`cc-b cc-b-sm ${alertsOnly ? "cc-b-pri" : "cc-b-ghost"}`}>
          Needs a look
        </button>
        <button type="button" aria-pressed={!alertsOnly} onClick={() => setAlertsOnly(false)} className={`cc-b cc-b-sm ${!alertsOnly ? "cc-b-pri" : "cc-b-ghost"}`}>
          Everything
        </button>
        {view && view.unseen > 0 && (
          <button type="button" className="cc-b cc-b-sm ml-auto cc-rise" disabled={busy} onClick={() => void seenAll()}>
            {busy ? "Saving…" : `Mark ${view.unseen} as looked at`}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 cc-rise text-[var(--danger)]">
          {error}
        </p>
      )}

      {view && view.items.length === 0 && (
        <p className="m-0 cc-rise fs-14 text-[var(--ink-muted)]">
          {alertsOnly ? "Nothing needs a look. Every account was changed only by its owner or by you." : "No changes yet."}
        </p>
      )}

      <ul className="m-0 grid list-none gap-3 p-0">
        {view?.items.map((e) => (
          <ViewTransition key={e.id} enter="cc-pane" exit="cc-pane" update="cc-glide" default="none">
            <li className={`cc-card cc-loaded gap-1.5 ${e.alert && !e.seenAt ? "border-l-4 !border-l-[var(--danger)]" : ""}`}>
              <EventLine event={e} />
            </li>
          </ViewTransition>
        ))}
      </ul>
    </div>
  );
}

function EventLine({ event: e }: { event: AuditEvent }) {
  const fresh = e.alert && !e.seenAt;
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 fs-13">
        <b className="min-w-0 truncate fs-14.5 font-semibold text-[var(--ink)]">{subjectLabel(e)}</b>
        <span className="text-[var(--ink-muted)]">
          <time dateTime={e.at} title={new Date(e.at).toUTCString()}>
            {ago(e.at)}, {new Date(e.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
          </time>
        </span>
      </div>
      <p className="m-0 fs-15 text-[var(--ink)]">
        {fresh && <span className="mr-1.5 rounded-full bg-[var(--danger)] px-2 py-0.5 fs-12 font-semibold text-white">New</span>}
        {eventTitle(e)}
      </p>
      <p className="m-0 fs-13.5 text-[var(--ink-muted)]">
        By {actorLabel(e).replace(/^./, (c) => c.toLowerCase())}
        {e.alert ? (e.alertedAt ? " · you were told" : " · telling you now") : " · no alert needed"}
      </p>
    </>
  );
}
