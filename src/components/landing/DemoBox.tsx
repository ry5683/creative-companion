"use client";

import { useRef, useState } from "react";
import { CompanionMark } from "@/components/icons";
import { inputClass } from "@/components/ui";
import type { DemoResult, DemoShootId } from "@/lib/demo";
import { MAX_SAMPLE, MIN_SAMPLE } from "@/lib/demoRules";

/**
 * The landing page's demo (server side in lib/demo.ts): pick a shoot, paste
 * one thing you wrote, see generic beside your voice. When the live demo
 * can't run (today's tries are used, or it's resting), a prepared example
 * from a fictional photographer is shown instead, so nobody hits a dead end.
 *
 * It uses a plain fetch rather than lib/client.ts, to keep this page's
 * JavaScript small and because signed-out visitors must never be sent to
 * sign in.
 */

type ShootChoice = { id: DemoShootId; label: string; facts: string; generic: string };

async function postDemo(body: unknown): Promise<DemoResult> {
  const response = await fetch("/api/demo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => null)) as (DemoResult & { error?: { message?: string } }) | null;
  if (!response.ok || !json) throw new Error(json?.error?.message ?? "The demo couldn't run just now. Please try again.");
  return json;
}

export function DemoBox({ shoots }: { shoots: ShootChoice[] }) {
  const [shootId, setShootId] = useState<DemoShootId>(shoots[0].id);
  const [sample, setSample] = useState("");
  // The hidden field bots fill in. People never see it.
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = useRef<HTMLElement>(null);
  const shoot = shoots.find((s) => s.id === shootId) ?? shoots[0];
  const length = sample.trim().length;
  const ready = length >= MIN_SAMPLE && length <= MAX_SAMPLE;

  async function run() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await postDemo({ shoot: shootId, sample, website }));
      // On a phone the answer is below the form: bring it into view.
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() => answer.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The demo couldn't run just now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cc-land-demo">
      <form
        className="cc-card cc-land-demo-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <fieldset className="cc-land-shoots">
          <legend className="cc-land-label">1. Pick a shoot</legend>
          {shoots.map((s) => (
            <label key={s.id} className="cc-land-shoot" data-on={s.id === shootId ? "" : undefined}>
              <input
                type="radio"
                name="shoot"
                value={s.id}
                checked={s.id === shootId}
                onChange={() => {
                  setShootId(s.id);
                  setResult(null);
                }}
              />
              {s.label}
            </label>
          ))}
        </fieldset>
        <p className="cc-land-facts">{shoot.facts}</p>

        <label className="grid gap-1.5">
          <span className="cc-land-label">2. Paste a caption you wrote (any shoot)</span>
          <textarea
            className={`${inputClass} min-h-28`}
            value={sample}
            maxLength={MAX_SAMPLE}
            onChange={(event) => setSample(event.target.value)}
            placeholder="A caption or a paragraph from your blog that sounds like you."
          />
          <span className="cc-land-small">
            {length < MIN_SAMPLE ? `At least ${MIN_SAMPLE} characters.` : `${length.toLocaleString("en-US")} / ${MAX_SAMPLE.toLocaleString("en-US")}.`} Used
            once for this example, then dropped.
          </span>
        </label>
        <label className="cc-land-trap" aria-hidden>
          Leave this empty
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="cc-b cc-b-pri" disabled={!ready || busy}>
            {busy ? "Writing…" : "Write it in my voice"}
          </button>
          {busy && <CompanionMark className="h-7 w-7" thinking />}
        </div>
        {error && (
          <p role="alert" className="m-0 text-sm text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>

      <div className="cc-land-compare" aria-live="polite">
        <figure className="cc-land-out">
          <figcaption>A generic assistant</figcaption>
          <p className="cc-land-generic">{shoot.generic}</p>
        </figure>
        <figure ref={answer} className="cc-land-out cc-land-out-you">
          {result?.live ? (
            <>
              <figcaption>In your voice</figcaption>
              <p>{result.caption}</p>
            </>
          ) : result && !result.live ? (
            <>
              <figcaption>In {result.example.who}&apos;s voice</figcaption>
              <p className="cc-land-note">{result.why}</p>
              <p className="cc-land-quote">
                <span className="cc-land-small">They write like this: </span>
                {result.example.sample}
              </p>
              <p>{result.example.caption}</p>
            </>
          ) : (
            <>
              <figcaption>In your voice</figcaption>
              <p className="cc-land-wait">Paste something you wrote, and your version appears here.</p>
            </>
          )}
        </figure>
      </div>
    </div>
  );
}
