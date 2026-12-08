"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, jsonRequest } from "@/lib/client";
import { askUpgrade, usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import type { Creator } from "@/lib/types";
import { Button, inputClass } from "./ui";

/**
 * On Teach me: whose voice you're teaching. Your own, or one of your
 * client voices (Studio), each with its own samples and habits. Adding a
 * client voice here is the same as choosing "In their voice" on New shoot.
 * Hidden until there's a choice to make or a plan that allows one.
 */
export function VoicePicker({ current }: { current: string }) {
  const router = useRouter();
  const plan = usePlan();
  const [voices, setVoices] = useState<Creator[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ creators: Creator[] }>("/api/creators")
      .then((r) => setVoices(r.creators.filter((c) => c.client)))
      .catch(() => setVoices([]));
  }, []);

  const allowed = plan ? PLANS[plan.plan].features.has("clientVoices") : false;
  if (!voices || !plan) return null;
  // Someone on Free or Creator with no client voices sees a single quiet way in, not an empty picker.
  const chip = (id: string) => `cc-chip ${current === id ? "!border-[var(--ink)] shadow-[inset_0_0_0_1px_var(--ink)]" : ""}`;
  const hrefFor = (id: string) => (id === "studio" ? "/learning" : `/learning?creator=${encodeURIComponent(id)}`);

  async function add(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const { creator } = await api<{ creator: Creator }>("/api/creators", jsonRequest("POST", { name, client: true }));
      setVoices((list) => (list && !list.some((c) => c.id === creator.id) ? [...list, creator] : list));
      setAdding(false);
      setName("");
      router.push(hrefFor(creator.id));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  return (
    <nav aria-label="Whose voice" data-guide="voice-picker" className="mt-3 flex flex-wrap items-center gap-1.5">
      <Link href={hrefFor("studio")} aria-current={current === "studio" ? "page" : undefined} className={chip("studio")}>
        Your voice
      </Link>
      {voices.map((voice) => (
        <Link key={voice.id} href={hrefFor(voice.id)} aria-current={current === voice.id ? "page" : undefined} className={chip(voice.id)}>
          {voice.name}
        </Link>
      ))}
      {adding ? (
        <form onSubmit={add} className="flex flex-wrap items-center gap-1.5">
          <input
            autoFocus
            aria-label="Client name"
            placeholder="Client name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${inputClass} !w-48 !py-1.5`}
          />
          <Button variant="quiet" onClick={() => setAdding(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            Add
          </Button>
        </form>
      ) : (
        <button
          type="button"
          className="cc-chip"
          onClick={() =>
            allowed ? setAdding(true) : askUpgrade({ plan: "studio", message: "A separate voice for each client comes with Studio." })
          }
        >
          + Client voice{allowed ? "" : " · Studio"}
        </button>
      )}
      {error && (
        <p className="w-full text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </nav>
  );
}
