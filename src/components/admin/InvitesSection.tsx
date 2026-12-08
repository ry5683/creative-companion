"use client";

import { ViewTransition, startTransition, useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { api, jsonRequest } from "@/lib/client";
import { ago, shortDay } from "@/lib/admin/board";
import { codeState, sourceLabel, type AccessRequest, type InviteCode, type InvitesView, type TesterRequest } from "@/lib/admin/invites";
import { SetupNote } from "./AdminParts";

/**
 * Letting people in, without the Supabase dashboard:
 * - Requests: people who tried to sign in without an account, asked for
 *   access, or joined the early-access list. Approve makes their account and
 *   emails the invitation.
 * - Invite someone: the same, for any email.
 * - Tester requests: say yes (they become a tester) or not now.
 * - Invite codes: a code to share with a group; whoever enters it with
 *   their email is let in, up to the number you set.
 * Each list's items slide in and out (view transitions).
 */
export function InvitesSection({ onWaiting }: { onWaiting: (count: number) => void }) {
  const [view, setView] = useState<InvitesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api<InvitesView>("/api/admin/invites")
        .then((next) => {
          startTransition(() => setView(next));
          onWaiting(next.waiting + next.testers.filter((t) => t.status === "waiting").length);
          setError(null);
        })
        .catch((e: Error) => setError(e.message)),
    [onWaiting],
  );

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs one action, says how it went, and reloads the lists. */
  async function act(key: string, body: Record<string, unknown>, done: (reply: { emailed?: boolean; code?: string }) => string) {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      const reply = await api<{ emailed?: boolean; code?: string }>("/api/admin/invites", jsonRequest("POST", body));
      setNote(done(reply));
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  const approved = (email: string) => (reply: { emailed?: boolean }) =>
    view?.sample
      ? `Approved ${email}. (Sample: on the live site this makes their account and emails the invitation.)`
      : reply.emailed
        ? `${email} is in. Their invitation is on its way.`
        : `${email} is in, but the invitation email didn't send. Let them know to sign in at creative-companion.app.`;

  const waitingTesters = view?.testers.filter((t) => t.status === "waiting") ?? [];

  return (
    <div className="grid gap-5">
      {view && !view.sample && !view.oneTap && (
        <SetupNote>
          One-tap Approve needs one more setting: the Supabase secret key on the server (docs/admin-board.md, &ldquo;Invites&rdquo;). Until then
          you can still see who&apos;s asking.
        </SetupNote>
      )}

      <div role="status" aria-live="polite">
        {note && <p className="m-0 cc-rise rounded-[12px] bg-[var(--peri-tint)] px-3 py-2 fs-14 text-[var(--ink)]">{note}</p>}
      </div>
      {error && (
        <p role="alert" className="m-0 cc-rise text-[var(--danger)]">
          {error}
        </p>
      )}

      <section className="grid gap-3" aria-labelledby="inv-requests">
        <h2 id="inv-requests" className="m-0 fs-17 font-semibold text-[var(--ink)]">
          Waiting to get in <span className="tabular-nums text-[var(--ink-muted)]">{view?.waiting ?? ""}</span>
        </h2>
        {view && view.requests.length === 0 && (
          <p className="m-0 cc-rise fs-14 text-[var(--ink-muted)]">
            Nobody waiting. When someone without an account tries to sign in, asks for access or joins the early-access list, they show up
            here and you get an email.
          </p>
        )}
        <ul className="m-0 grid list-none gap-3 p-0">
          {view?.requests.map((r) => (
            <ViewTransition key={r.email} enter="cc-pane" exit="cc-pane" update="cc-glide" default="none">
              <li className="cc-card cc-loaded gap-2">
                <RequestHead request={r} />
                {r.note && <p className="m-0 whitespace-pre-wrap fs-14.5 leading-relaxed text-[var(--ink)]">&ldquo;{r.note}&rdquo;</p>}
                <div className="cc-actions gap-2">
                  <button
                    type="button"
                    className="cc-b cc-b-sm cc-b-ghost"
                    disabled={busy !== null}
                    onClick={() => void act(`decline:${r.email}`, { action: "decline", email: r.email }, () => `Declined ${r.email}. Nothing was sent.`)}
                  >
                    {busy === `decline:${r.email}` ? "Saving…" : "Decline"}
                  </button>
                  <button
                    type="button"
                    className="cc-b cc-b-sm cc-b-pri"
                    disabled={busy !== null}
                    onClick={() => void act(`approve:${r.email}`, { action: "approve", email: r.email }, approved(r.email))}
                  >
                    {busy === `approve:${r.email}` ? "Letting them in…" : "Approve and invite"}
                  </button>
                </div>
              </li>
            </ViewTransition>
          ))}
        </ul>
        <InviteSomeone busy={busy !== null} onInvite={(email) => act(`invite:${email}`, { action: "approve", email }, approved(email))} />
      </section>

      <section className="grid gap-3" aria-labelledby="inv-testers">
        <h2 id="inv-testers" className="m-0 fs-17 font-semibold text-[var(--ink)]">
          Tester requests <span className="tabular-nums text-[var(--ink-muted)]">{view ? waitingTesters.length : ""}</span>
        </h2>
        {view && waitingTesters.length === 0 && (
          <p className="m-0 cc-rise fs-14 text-[var(--ink-muted)]">
            None waiting. People ask from their Plan page; you can also make anyone a tester from People.
          </p>
        )}
        <ul className="m-0 grid list-none gap-3 p-0">
          {waitingTesters.map((t) => (
            <ViewTransition key={t.userId} enter="cc-pane" exit="cc-pane" update="cc-glide" default="none">
              <li className="cc-card cc-loaded gap-2">
                <TesterHead tester={t} />
                {t.note && <p className="m-0 whitespace-pre-wrap fs-14.5 leading-relaxed text-[var(--ink)]">&ldquo;{t.note}&rdquo;</p>}
                <div className="cc-actions gap-2">
                  <button
                    type="button"
                    className="cc-b cc-b-sm cc-b-ghost"
                    disabled={busy !== null}
                    onClick={() => void act(`tno:${t.userId}`, { action: "tester", userId: t.userId, on: false }, () => `Said not now to ${t.email ?? "them"}.`)}
                  >
                    Not now
                  </button>
                  <button
                    type="button"
                    className="cc-b cc-b-sm cc-b-pri"
                    disabled={busy !== null}
                    onClick={() => void act(`tyes:${t.userId}`, { action: "tester", userId: t.userId, on: true }, () => `${t.email ?? "They"} is a tester now. Their Plan page says so.`)}
                  >
                    {busy === `tyes:${t.userId}` ? "Saving…" : "Make tester"}
                  </button>
                </div>
              </li>
            </ViewTransition>
          ))}
        </ul>
      </section>

      <section className="grid gap-3" aria-labelledby="inv-codes">
        <h2 id="inv-codes" className="m-0 fs-17 font-semibold text-[var(--ink)]">
          Invite codes
        </h2>
        <p className="m-0 fs-14 text-[var(--ink-muted)]">
          Share a code with a group, a workshop or a friend. On the sign-in page they choose &ldquo;I have an invite code&rdquo;, and a working
          code lets them straight in. Each visitor gets 10 tries a day, so codes can&apos;t be guessed.
        </p>
        <NewCode
          busy={busy !== null}
          onCreate={(input) =>
            act("code", { action: "code", ...input }, (reply) => `Made the code ${reply.code ?? ""}. Copy it below and share it.`)
          }
        />
        {view && view.codes.length === 0 && <p className="m-0 cc-rise fs-14 text-[var(--ink-muted)]">No codes yet.</p>}
        <ul className="m-0 grid list-none gap-3 p-0">
          {view?.codes.map((c) => (
            <ViewTransition key={c.code} enter="cc-pane" exit="cc-pane" update="cc-glide" default="none">
              <li className="cc-card cc-loaded gap-2">
                <CodeRow
                  code={c}
                  busy={busy !== null}
                  onActive={(active) =>
                    act(`active:${c.code}`, { action: "code-active", code: c.code, active }, () => `${c.code} is ${active ? "on again" : "turned off"}.`)
                  }
                />
              </li>
            </ViewTransition>
          ))}
        </ul>
      </section>

      {view && view.decided.length > 0 && (
        <section className="grid gap-2" aria-labelledby="inv-decided">
          <h2 id="inv-decided" className="m-0 fs-17 font-semibold text-[var(--ink)]">
            Recently decided
          </h2>
          <ul className="m-0 grid list-none gap-0 p-0">
            {view.decided.map((r) => (
              <li key={r.email} className="cc-loaded flex flex-wrap items-baseline justify-between gap-x-3 border-t border-[var(--line)] py-2 fs-13.5 first:border-t-0">
                <span className="min-w-0 truncate text-[var(--ink)]">{r.email}</span>
                <span className="text-[var(--ink-muted)]">
                  {r.status === "approved" ? (r.code ? `Joined with ${r.code}` : "Approved") : "Declined"}
                  {r.decidedAt ? ` · ${ago(r.decidedAt)}` : ""}
                  {r.status === "declined" && (
                    <button
                      type="button"
                      className="ml-2 cc-sglink !p-0 fs-13"
                      disabled={busy !== null}
                      onClick={() => void act(`approve:${r.email}`, { action: "approve", email: r.email }, approved(r.email))}
                    >
                      Approve after all
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function RequestHead({ request: r }: { request: AccessRequest }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 fs-13">
      <b className="min-w-0 truncate fs-14.5 font-semibold text-[var(--ink)]">{r.email}</b>
      <span className="text-[var(--ink-muted)]">
        {sourceLabel(r.source)} · {ago(r.lastAt)}
        {r.attempts > 1 ? ` · asked ${r.attempts} times since ${shortDay(r.firstAt)}` : ""}
      </span>
    </div>
  );
}

function TesterHead({ tester: t }: { tester: TesterRequest }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 fs-13">
      <b className="min-w-0 truncate fs-14.5 font-semibold text-[var(--ink)]">{t.email ?? "Account deleted"}</b>
      <span className="text-[var(--ink-muted)]">Asked {ago(t.requestedAt)}</span>
    </div>
  );
}

const fieldClass = "w-full rounded-[12px] border border-[var(--field-edge)] bg-[var(--surface-color)] px-3 py-2 fs-14 text-[var(--ink)]";

function InviteSomeone({ busy, onInvite }: { busy: boolean; onInvite: (email: string) => Promise<boolean> }) {
  const id = useId();
  const [email, setEmail] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    if (await onInvite(email.trim())) setEmail("");
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label htmlFor={`${id}-email`} className="grid min-w-[220px] flex-1 gap-1 fs-13.5 font-medium text-[var(--ink)]">
        Invite someone directly
        <input id={`${id}-email`} type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="their@email.com" className={fieldClass} />
      </label>
      <button type="submit" className="cc-b cc-b-sm cc-b-pri" disabled={busy || !email.trim()}>
        Invite
      </button>
    </form>
  );
}

function NewCode({
  busy,
  onCreate,
}: {
  busy: boolean;
  onCreate: (input: { label: string; maxUses: number; expiresInDays: number | null }) => Promise<boolean>;
}) {
  const id = useId();
  const [label, setLabel] = useState("");
  const [uses, setUses] = useState("10");
  const [days, setDays] = useState("30");
  async function submit(event: FormEvent) {
    event.preventDefault();
    const made = await onCreate({ label: label.trim(), maxUses: Number(uses), expiresInDays: days === "never" ? null : Number(days) });
    if (made) setLabel("");
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label htmlFor={`${id}-label`} className="grid min-w-[180px] flex-[2] gap-1 fs-13.5 font-medium text-[var(--ink)]">
        What it&apos;s for
        <input id={`${id}-label`} value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Spring workshop" className={fieldClass} />
      </label>
      <label htmlFor={`${id}-uses`} className="grid w-[110px] gap-1 fs-13.5 font-medium text-[var(--ink)]">
        People
        <input id={`${id}-uses`} type="number" min={1} max={10000} inputMode="numeric" value={uses} onChange={(e) => setUses(e.target.value)} className={fieldClass} />
      </label>
      <label htmlFor={`${id}-days`} className="grid w-[150px] gap-1 fs-13.5 font-medium text-[var(--ink)]">
        Works for
        <select id={`${id}-days`} value={days} onChange={(e) => setDays(e.target.value)} className={fieldClass}>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
          <option value="never">No end date</option>
        </select>
      </label>
      <button type="submit" className="cc-b cc-b-sm cc-b-pri" disabled={busy}>
        Make a code
      </button>
    </form>
  );
}

function CodeRow({ code: c, busy, onActive }: { code: InviteCode; busy: boolean; onActive: (active: boolean) => Promise<boolean> }) {
  const [copied, setCopied] = useState(false);
  const state = codeState(c);
  async function copy() {
    try {
      await navigator.clipboard.writeText(c.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard here: the code is on screen to copy by hand.
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <code className="fs-16 font-semibold tracking-wide text-[var(--ink)] select-all">{c.code}</code>
        <span className={`fs-13 ${state === "working" ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
          {state === "working" ? "Working" : state === "off" ? "Turned off" : state === "used up" ? "All places used" : "Expired"}
        </span>
      </div>
      <p className="m-0 fs-13.5 text-[var(--ink-muted)]">
        {c.label ? `${c.label} · ` : ""}
        {c.uses} of {c.maxUses} used · {c.expiresAt ? `${state === "expired" ? "ended" : "ends"} ${shortDay(c.expiresAt)}` : "no end date"}
      </p>
      <div className="cc-actions gap-2">
        <button type="button" className="cc-b cc-b-sm cc-b-ghost" disabled={busy} onClick={() => void onActive(!c.active)}>
          {c.active ? "Turn off" : "Turn back on"}
        </button>
        <button type="button" className="cc-b cc-b-sm" onClick={() => void copy()}>
          <span aria-live="polite">{copied ? "Copied" : "Copy code"}</span>
          <span className="sr-only"> {c.code}</span>
        </button>
      </div>
    </>
  );
}
