"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { api } from "@/lib/client";
import { CREDIT_ROLES, MAX_COLLABS, cleanHandle, cleanWebsite, roleForLabel, type Credit } from "@/lib/credits";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import type { Project } from "@/lib/types";
import type { Vendor } from "@/lib/vendors";
import { Button, Card, Hint, inputClass } from "./ui";
import { useLeavingList } from "./usePresence";
import type { WorkspaceActions } from "./Workspace";

/**
 * Vendor credits on the shoot page: who planned it, did the flowers, hosted
 * it. They go at the end of every post (lib/credits.ts) and are remembered
 * for the next shoot (lib/vendors.ts). Up to three with an Instagram
 * username can be invited as collaborators.
 *
 * A credit is saved when Save is pressed, never while typing, so a half
 * typed name is never remembered as a vendor.
 */

type Form = { id: string | null; role: string; name: string; handle: string; website: string };
const EMPTY_FORM: Form = { id: null, role: "", name: "", handle: "", website: "" };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function CreditsSection({ project, actions }: { project: Project; actions: WorkspaceActions }) {
  const plan = usePlan();
  const allowed = plan ? PLANS[plan.plan].features.has("credits") : false;
  const credits = useMemo(() => project.credits ?? [], [project.credits]);
  const rows = useLeavingList(credits, (c) => c.id);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const listId = useId();
  const roleListId = useId();

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    api<{ vendors: Vendor[] }>("/api/vendors")
      .then((r) => alive && setVendors(r.vendors))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [allowed]);

  const save = (next: Credit[]) =>
    actions.edit({ credits: next }, (draft) => {
      draft.credits = next;
    });

  /** Vendors named in the shoot's details ("Planner: Rosewood Events") and not credited yet. */
  const fromDetails = project.details
    .map((d) => ({ role: roleForLabel(d.label), name: d.value.trim() }))
    .filter((d): d is { role: string; name: string } => !!d.role && !!d.name && !credits.some((c) => sameName(c.name, d.name)))
    .slice(0, 4);

  const known = (name: string) => vendors.find((v) => sameName(v.name, name));

  /** A credit filled in from what's remembered about that vendor. */
  const creditFor = (role: string, name: string): Credit => {
    const v = known(name);
    return { id: crypto.randomUUID(), role: role || v?.role || "", name, handle: v?.handle ?? "", website: v?.website ?? "", collab: false };
  };

  const submit = () => {
    if (!form) return;
    const name = form.name.replace(/\s+/g, " ").trim();
    if (!name) return setProblem("Add their name first.");
    if (form.handle.trim() && !cleanHandle(form.handle)) return setProblem("That Instagram username has a character Instagram doesn't allow.");
    if (form.website.trim() && !cleanWebsite(form.website)) return setProblem("That website doesn't look like a web address.");
    if (credits.some((c) => c.id !== form.id && sameName(c.name, name))) return setProblem(`${name} is already credited.`);
    const credit: Credit = {
      id: form.id ?? crypto.randomUUID(),
      role: form.role.trim(),
      name,
      handle: cleanHandle(form.handle),
      website: cleanWebsite(form.website),
      collab: false,
    };
    const existing = credits.find((c) => c.id === form.id);
    credit.collab = !!existing?.collab && !!credit.handle;
    save(existing ? credits.map((c) => (c.id === existing.id ? credit : c)) : [...credits, credit]);
    setForm(null);
    setProblem(null);
  };

  /** Typing a remembered vendor's name fills in what's known about them. */
  const typeName = (name: string) => {
    if (!form) return;
    const v = known(name);
    setForm({
      ...form,
      name,
      ...(v
        ? { role: form.role || v.role, handle: form.handle || v.handle, website: form.website || v.website }
        : {}),
    });
  };

  const collabCount = credits.filter((c) => c.collab).length;

  if (plan && !allowed) {
    return (
      <Card title="Vendor credits">
        <Hint>
          Credit the planner, florist and venue on every post, with their @ and an Instagram Collab invite, remembered for your next shoot.
        </Hint>
        <Button className="mt-3" onClick={() => askUpgrade({ plan: "creator", message: "Vendor credits come with Creator." })}>
          See Creator
        </Button>
      </Card>
    );
  }

  return (
    <Card title="Vendor credits" guide="credits">
      <Hint>Who made the day. I add them to the end of every post, with their @ on Instagram and Threads, and remember them for next time.</Hint>

      {rows.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {rows.map(({ item: credit, key, leaving }) => (
            <li
              key={key}
              className={`${leaving ? "cc-sink pointer-events-none" : "cc-rise"} flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[var(--field-edge)] px-3 py-2`}
            >
              <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                {credit.role && <span className="cc-mono block text-stone-600">{credit.role}</span>}
                <span className="font-medium text-stone-900">{credit.name}</span>
                {credit.handle && <span className="ml-2 break-all text-sm text-stone-600">@{credit.handle}</span>}
              </div>
              <label className={`mr-auto flex min-h-11 items-center gap-2 text-sm sm:mr-0 ${credit.handle ? "text-stone-700" : "text-stone-500"}`}>
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={credit.collab}
                  disabled={!credit.handle || (!credit.collab && collabCount >= MAX_COLLABS)}
                  onChange={(event) => save(credits.map((c) => (c.id === credit.id ? { ...c, collab: event.target.checked } : c)))}
                />
                Collab invite
              </label>
              <Button variant="quiet" aria-label={`Edit ${credit.name}`} onClick={() => setForm({ ...credit, id: credit.id })}>
                Edit
              </Button>
              <Button variant="quiet" aria-label={`Remove ${credit.name}`} onClick={() => save(credits.filter((c) => c.id !== credit.id))}>
                ✕
              </Button>
            </li>
          ))}
        </ul>
      )}
      {credits.some((c) => !c.handle) && (
        <p className="cc-rise mt-2 text-sm text-stone-600">Add an Instagram username to tag them and invite them to collab.</p>
      )}
      {collabCount >= MAX_COLLABS && <p className="cc-rise mt-2 text-sm text-stone-600">Instagram allows {MAX_COLLABS} collaborators on a post.</p>}

      {fromDetails.length > 0 && !form && (
        <div className="cc-rise mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-stone-700">From your details:</span>
          {fromDetails.map((d) => (
            <Button key={d.name} variant="quiet" onClick={() => save([...credits, creditFor(d.role, d.name)])}>
              + {d.name} ({d.role.toLowerCase()})
            </Button>
          ))}
        </div>
      )}

      {form ? (
        <form
          className="cc-rise mt-3 grid gap-2 rounded-xl border border-[var(--field-edge)] p-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm text-stone-700">
              Their business
              <input
                className={inputClass}
                list={listId}
                value={form.name}
                maxLength={100}
                autoComplete="off"
                placeholder="Wild Stem Flowers"
                onChange={(event) => typeName(event.target.value)}
                autoFocus
              />
              <datalist id={listId}>
                {vendors.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.role}
                  </option>
                ))}
              </datalist>
            </label>
            <label className="grid gap-1 text-sm text-stone-700">
              What they did
              <input
                className={inputClass}
                list={roleListId}
                value={form.role}
                maxLength={40}
                placeholder="Flowers"
                onChange={(event) => setForm({ ...form, role: event.target.value })}
              />
              <datalist id={roleListId}>
                {CREDIT_ROLES.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </label>
            <label className="grid gap-1 text-sm text-stone-700">
              Instagram username (optional)
              <input
                className={inputClass}
                value={form.handle}
                maxLength={80}
                autoCapitalize="none"
                spellCheck={false}
                placeholder="@wildstem"
                onChange={(event) => setForm({ ...form, handle: event.target.value })}
              />
            </label>
            <label className="grid gap-1 text-sm text-stone-700">
              Website (optional)
              <input
                className={inputClass}
                value={form.website}
                maxLength={300}
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="wildstem.com"
                onChange={(event) => setForm({ ...form, website: event.target.value })}
              />
            </label>
          </div>
          {problem && (
            <p role="alert" className="cc-rise text-sm text-red-800">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="quiet"
              onClick={() => {
                setForm(null);
                setProblem(null);
              }}
            >
              Cancel
            </Button>
            <button type="submit" className="cc-b cc-b-sm cc-b-go">
              {form.id ? "Save" : "Add credit"}
            </button>
          </div>
        </form>
      ) : (
        <Button className="mt-3" onClick={() => setForm(EMPTY_FORM)}>
          Add a vendor
        </Button>
      )}
    </Card>
  );
}
