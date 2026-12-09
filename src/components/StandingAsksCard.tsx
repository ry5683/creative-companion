"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { StandingAsk } from "@/lib/standingAsks";
import { buttonClass } from "./ui";

const POST_NAME = { carousel: "social post", blog: "blog post", reel: "TikTok script" } as const;

/**
 * Teach me's "Standing asks" (lib/standingAsks.ts): what you told him to
 * always make for a kind of shoot, each with Remove. He follows them for
 * exports and on New shoot. You add one by telling him, in the bar.
 */
export function StandingAsksCard() {
  const [asks, setAsks] = useState<StandingAsk[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ asks: StandingAsk[] }>("/api/standing")
      .then((r) => setAsks(r.asks))
      .catch(() => setAsks(null));
  }, []);

  if (asks === null) return null;

  async function remove(id: string) {
    setError(null);
    try {
      setAsks((await api<{ asks: StandingAsk[] }>(`/api/standing?id=${encodeURIComponent(id)}`, { method: "DELETE" })).asks);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  return (
    <section id="standing" className="cc-card cc-appear scroll-mt-24" aria-labelledby="vh-standing">
      <h2 id="vh-standing">Standing asks</h2>
      {asks.length === 0 ? (
        <p className="cc-hint m-0">
          Tell me what to always make, like “always make a social post and a blog post for weddings.” I&apos;ll follow it for every export and new shoot.
        </p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0">
          {asks.map((ask) => (
            <li key={ask.id} className="cc-rise flex items-center justify-between gap-3">
              <span className="grid">
                <span className="fs-14.5 text-[var(--ink)]">{ask.text}</span>
                <small className="fs-13 text-[var(--ink-muted)]">
                  {ask.match ? `Shoots with “${ask.match}” in them` : "Every shoot"}: {ask.make.map((k) => POST_NAME[k]).join(", ")}
                </small>
              </span>
              <button type="button" className={`${buttonClass("quiet")} shrink-0`} onClick={() => void remove(ask.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="cc-rise m-0 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
