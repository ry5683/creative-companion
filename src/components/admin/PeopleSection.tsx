"use client";

import { useMemo, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { dollars } from "@/lib/admin/costs";
import { ago, shortDay, type PersonRow } from "@/lib/admin/board";
import type { PlanKind } from "@/lib/admin/types";

/**
 * Everyone with an account: their plan in plain words (a free trial always
 * says it's a trial and when it ends, so it's never mixed up with the Free
 * plan), when they joined and were last seen, and what they used and cost.
 * Counts only: nothing anyone made is shown.
 */

const FILTERS: { id: PlanKind | "all"; label: string }[] = [
  { id: "all", label: "Everyone" },
  { id: "paid", label: "Paying" },
  { id: "trial", label: "Free trial" },
  { id: "free", label: "Free plan" },
  { id: "tester", label: "Testers" },
  { id: "gift", label: "Gifts" },
  { id: "none", label: "Not started" },
];

const METHOD_NAMES: Record<string, string> = { email: "Email", apple: "Apple", google: "Google" };

export function PeopleSection({ people, onChanged }: { people: PersonRow[]; onChanged: () => void }) {
  const [filter, setFilter] = useState<PlanKind | "all">("all");
  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return people.filter((p) => (filter === "all" || p.plan.kind === filter) && (!term || p.email.toLowerCase().includes(term)));
  }, [people, filter, search]);
  const count = (id: PlanKind | "all") => (id === "all" ? people.length : people.filter((p) => p.plan.kind === id).length);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show">
        {FILTERS.filter((f) => f.id === "all" || count(f.id) > 0).map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`cc-b cc-b-sm ${filter === f.id ? "cc-b-pri" : "cc-b-ghost"}`}
          >
            {f.label} <span className="tabular-nums opacity-75">{count(f.id)}</span>
          </button>
        ))}
        <label className="ml-auto flex min-w-[200px] flex-1 sm:flex-none">
          <span className="sr-only">Find by email</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find by email"
            className="w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface-color)] px-3 py-2 fs-14 text-[var(--ink)]"
          />
        </label>
      </div>

      <p className="m-0 fs-13 text-[var(--ink-muted)]" aria-live="polite">
        {shown.length === people.length ? `${people.length} ${people.length === 1 ? "person" : "people"}` : `${shown.length} of ${people.length} people`}. AI and cost are the last 30 days; cost is estimated from tokens.
      </p>

      <ul className="m-0 grid list-none gap-3 p-0 lg:hidden">
        {shown.map((p) => (
          <li key={p.id} className="cc-card cc-loaded gap-2">
            <PersonHead person={p} />
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1.5 fs-13">
              <Fact term="Joined" value={shortDay(p.joined)} />
              <Fact term="Last seen" value={ago(p.lastSeen)} />
              <Fact term="Shoots (30 days)" value={`${p.shoots30} · ${p.shootsTotal} all time`} />
              <Fact term="AI requests (30 days)" value={`${p.ai30} · ${p.aiToday} today`} />
              <Fact term="AI cost (30 days)" value={dollars(p.aiCost30)} />
              <Fact term="Pays a month" value={p.revenueMonthly ? dollars(p.revenueMonthly) : "–"} />
              <Fact term="Approved (30 days)" value={String(p.approvals30)} />
              <Fact term="Signs in with" value={p.signInMethods.map((m) => METHOD_NAMES[m] ?? m).join(", ") || "–"} />
            </dl>
            {p.topKinds.length > 0 && <p className="m-0 fs-13 text-[var(--ink-muted)]">Uses most: {p.topKinds.map((k) => `${k.name} (${k.calls})`).join(", ")}</p>}
            <div className="cc-actions">
              <TesterSwitch person={p} onChanged={onChanged} />
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full fs-13.5">
          <caption className="sr-only">Everyone with an account</caption>
          <thead className="text-left text-[var(--ink-muted)]">
            <tr>
              <th scope="col" className="py-2 pr-4 font-medium">Person</th>
              <th scope="col" className="py-2 pr-4 font-medium">Plan</th>
              <th scope="col" className="py-2 pr-4 font-medium">Joined</th>
              <th scope="col" className="py-2 pr-4 font-medium">Last seen</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">Shoots</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">AI requests</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">AI cost</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">Pays / mo</th>
              <th scope="col" className="py-2 pr-4 font-medium">Uses most</th>
              <th scope="col" className="py-2 font-medium"><span className="sr-only">Tester</span></th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {shown.map((p) => (
              <tr key={p.id} className="cc-loaded border-t border-[var(--line)] align-top">
                <th scope="row" className="max-w-[240px] py-2.5 pr-4 text-left font-medium text-[var(--ink)]">
                  <span className="block truncate" title={p.email}>{p.email}</span>
                  <span className="block fs-12 font-normal text-[var(--ink-muted)]">{p.signInMethods.map((m) => METHOD_NAMES[m] ?? m).join(", ") || "Hasn't signed in"}{p.admin ? " · admin" : ""}</span>
                </th>
                <td className="py-2.5 pr-4">
                  <b className={`font-semibold ${p.plan.warn ? "text-red-700" : "text-[var(--ink)]"}`}>{p.plan.name}</b>
                  <span className="block max-w-[220px] fs-12 text-[var(--ink-muted)]">{p.plan.detail}</span>
                </td>
                <td className="py-2.5 pr-4">{shortDay(p.joined)}</td>
                <td className="py-2.5 pr-4">{ago(p.lastSeen)}</td>
                <td className="py-2.5 pr-4 text-right">{p.shoots30}<span className="block fs-12 text-[var(--ink-muted)]">{p.shootsTotal} all time</span></td>
                <td className="py-2.5 pr-4 text-right">{p.ai30}<span className="block fs-12 text-[var(--ink-muted)]">{p.aiToday} today</span></td>
                <td className="py-2.5 pr-4 text-right">{dollars(p.aiCost30)}</td>
                <td className="py-2.5 pr-4 text-right">{p.revenueMonthly ? dollars(p.revenueMonthly) : "–"}</td>
                <td className="py-2.5 pr-4 fs-12.5 text-[var(--ink-muted)]">{p.topKinds.map((k) => k.name).join(", ") || "–"}</td>
                <td className="py-2 text-right">
                  <TesterSwitch person={p} onChanged={onChanged} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length === 0 && <p className="m-0 cc-rise fs-14 text-[var(--ink-muted)]">Nobody matches.</p>}
    </div>
  );
}

/**
 * Make tester, or Stop testing: only the founder can (the database checks
 * too). A tester gets Studio with a bigger allowance, free; stopping puts
 * them back on whatever else they have (their paid plan, or Free).
 */
function TesterSwitch({ person, onChanged }: { person: PersonRow; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = person.plan.kind === "tester";
  async function flip() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/invites", jsonRequest("POST", { action: "tester", userId: person.id, on: !on }));
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-grid justify-items-end gap-1">
      <button
        type="button"
        className={`cc-b cc-b-sm whitespace-nowrap ${on ? "cc-b-ghost" : ""}`}
        disabled={busy}
        onClick={() => void flip()}
        aria-label={`${on ? "Stop testing for" : "Make tester:"} ${person.email}`}
      >
        {busy ? "Saving…" : on ? "Stop testing" : "Make tester"}
      </button>
      {error && (
        <span role="alert" className="cc-rise max-w-[220px] fs-12 text-[var(--danger)]">
          {error}
        </span>
      )}
    </span>
  );
}

function PersonHead({ person }: { person: PersonRow }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <b className="min-w-0 truncate font-semibold text-[var(--ink)]" title={person.email}>
        {person.email}
        {person.admin ? <span className="ml-1.5 fs-12 font-normal text-[var(--ink-muted)]">admin</span> : null}
      </b>
      <span className={`fs-13 ${person.plan.warn ? "text-red-700" : "text-[var(--ink)]"}`}>
        <b className="font-semibold">{person.plan.name}</b> · {person.plan.detail}
      </span>
    </div>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[var(--ink-muted)]">{term}</dt>
      <dd className="m-0 truncate tabular-nums text-[var(--ink)]">{value}</dd>
    </div>
  );
}
