"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { companionReact } from "@/lib/companion/store";
import { Button, GrowingTextarea, LinkButton, inputClass } from "./ui";

/**
 * The first five minutes (server side: lib/quickStart.ts). Four short steps
 * on one page: paste what you wrote, answer up to two taps, see a caption
 * in your voice beside a generic one, fix what's off and see it rewritten,
 * then say whether it sounds like you. "Not now" leaves at any point.
 * Also exports QuickStartCard, the invitation shown on Home.
 */

type Step = "paste" | "ask" | "sample";
type Question = "emoji" | "address";

const QUESTION_TEXT: Record<Question, { ask: string; answers: [string, string][] }> = {
  emoji: {
    ask: "Some of these use emojis and some don't. In captions, do you…",
    answers: [
      ["never", "Never use them"],
      ["some", "Use one or two"],
      ["often", "Use them freely"],
    ],
  },
  address: {
    ask: "Who are you usually talking to?",
    answers: [
      ["couple", "The couple or client, as “you”"],
      ["others", "People who might book me"],
    ],
  },
};

const post = <T,>(body: Record<string, unknown>) => api<T>("/api/quickstart", jsonRequest("POST", body));

export function QuickStart() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("paste");
  const [samples, setSamples] = useState(["", "", ""]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [sample, setSample] = useState<{ caption: string; generic: string } | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [fix, setFix] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rated, setRated] = useState<number | null>(null);

  useEffect(() => {
    void post({ action: "open" }).catch(() => undefined);
  }, []);

  async function run<T>(label: string, work: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await work();
    } catch (cause) {
      setError((cause as Error).message);
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  async function writeSample() {
    companionReact("think");
    const result = await run("sample", () => post<{ caption: string; generic: string }>({ action: "sample" }));
    if (result) {
      setSample(result);
      setStep("sample");
      companionReact("joy");
    }
  }

  async function sendSamples() {
    companionReact("listen");
    const result = await run("samples", () => post<{ questions: Question[] }>({ action: "samples", samples }));
    if (!result) return;
    if (result.questions.length) {
      setQuestions(result.questions);
      setStep("ask");
    } else {
      await writeSample();
    }
  }

  async function answer(question: Question, value: string) {
    await run("answer", () => post({ action: "answer", question, answer: value }));
    const rest = questions.filter((q) => q !== question);
    setQuestions(rest);
    if (rest.length === 0) await writeSample();
  }

  async function correct() {
    if (!fix.trim() || !sample) return;
    companionReact("think");
    const result = await run("correct", () => post<{ caption: string; generic: string }>({ action: "correct", text: fix }));
    if (result) {
      setBefore(sample.caption);
      setSample(result);
      setFix("");
      companionReact("nod");
    }
  }

  async function finish(rating: number) {
    const done = await run("finish", () => post({ action: "finish", rating }));
    if (done !== undefined) {
      setRated(rating);
      companionReact(rating >= 4 ? "joy" : "nod");
    }
  }

  async function skip() {
    await run("skip", () => post({ action: "skip" }));
    router.push("/");
  }

  const ready = samples.filter((s) => s.trim().length >= 80).length >= 2;

  return (
    <div className="grid max-w-2xl gap-5">
      <header className="grid gap-1">
        <h1 className="font-display text-[28px] leading-tight">Let me learn how you write</h1>
        <p className="cc-sub m-0">
          A few minutes, then every draft starts in your voice. You can change or forget anything I learn on the{" "}
          <Link href="/learning">Teach me</Link> page.
        </p>
      </header>

      {step === "paste" && (
        <section className="cc-card" aria-labelledby="qs-paste">
          <h2 id="qs-paste">1. Paste two or three things you wrote</h2>
          <p className="cc-hint m-0">Captions or blog posts you were happy with, about a shoot. A few sentences each. I use them for style only, never facts.</p>
          {samples.map((value, index) => (
            <GrowingTextarea
              key={index}
              className={`${inputClass} min-h-20`}
              aria-label={`Writing sample ${index + 1}${index === 2 ? " (optional)" : ""}`}
              placeholder={index === 2 ? "A third one helps (optional)" : `Something you wrote (${index + 1})`}
              value={value}
              maxLength={12_000}
              onChange={(event) => setSamples((all) => all.map((s, i) => (i === index ? event.target.value : s)))}
            />
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={!ready || busy !== null} onClick={() => void sendSamples()}>
              {busy ? "Reading your writing…" : "Show me my voice"}
            </Button>
            <Button variant="quiet" disabled={busy !== null} onClick={() => void skip()}>
              Not now
            </Button>
          </div>
        </section>
      )}

      {step === "ask" && questions[0] && (
        <section className="cc-card" aria-labelledby="qs-ask">
          <h2 id="qs-ask">2. One quick question</h2>
          <p className="m-0">{QUESTION_TEXT[questions[0]].ask}</p>
          <div className="flex flex-wrap gap-2">
            {QUESTION_TEXT[questions[0]].answers.map(([value, label]) => (
              <Button key={value} disabled={busy !== null} onClick={() => void answer(questions[0], value)}>
                {label}
              </Button>
            ))}
            <Button variant="quiet" disabled={busy !== null} onClick={() => void answer(questions[0], "")}>
              Skip
            </Button>
          </div>
        </section>
      )}

      {step === "sample" && sample && (
        <section className="cc-card" aria-labelledby="qs-sample">
          <h2 id="qs-sample">3. A caption for a made-up wedding</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <figure className="m-0 grid gap-1">
              <figcaption className="cc-hint">A generic assistant</figcaption>
              <p className="m-0 rounded-xl border border-[var(--line)] p-3 text-[var(--ink-muted)]">{sample.generic}</p>
            </figure>
            <figure className="m-0 grid gap-1">
              <figcaption className="cc-hint">In your voice</figcaption>
              <p className="m-0 rounded-xl border-[1.5px] border-[var(--comp)] p-3" aria-live="polite">
                {sample.caption}
              </p>
              {before && (
                <details className="text-[13px] text-[var(--ink-muted)]">
                  <summary className="cursor-pointer">Before your fix</summary>
                  <p className="m-0 mt-1">{before}</p>
                </details>
              )}
            </figure>
          </div>
          <label className="grid gap-1 text-sm">
            What&apos;s off? Say it the way you&apos;d tell a second shooter. I&apos;ll remember it.
            <div className="flex flex-wrap gap-2">
              <input
                className={`${inputClass} min-w-0 flex-1`}
                value={fix}
                maxLength={1000}
                placeholder="Shorter, and never say “magical”"
                onChange={(event) => setFix(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && void correct()}
              />
              <Button disabled={!fix.trim() || busy !== null} onClick={() => void correct()}>
                {busy === "correct" ? "Rewriting…" : "Fix it"}
              </Button>
            </div>
          </label>
          <div className="grid gap-2 border-t border-[var(--line)] pt-3">
            <span>4. Does this sound like you?</span>
            {rated ? (
              <div className="flex flex-wrap items-center gap-2">
                <span>{rated >= 4 ? "Good. Your drafts will start from here." : "Thanks. It gets closer with every shoot you review."}</span>
                <LinkButton href="/" variant="primary">
                  Go to Home
                </LinkButton>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2" role="group" aria-label="1 is not at all, 5 is exactly me">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Button key={n} disabled={busy !== null} aria-label={`${n} of 5`} onClick={() => void finish(n)}>
                    {n}
                  </Button>
                ))}
                <span className="cc-hint self-center">1 not at all · 5 exactly me</span>
              </div>
            )}
          </div>
        </section>
      )}

      {error && (
        <p role="alert" className="m-0 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** The invitation on Home, shown until the quick start is finished or skipped and only while nothing has been taught yet. */
export function QuickStartCard() {
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ offer: boolean }>("/api/quickstart")
      .then((reply) => live && setOffer(reply.offer))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!offer) return null;
  return (
    <section className="cc-card cc-rise mb-6" aria-labelledby="qs-card">
      <h2 id="qs-card">Let me learn your voice</h2>
      <p className="cc-sub m-0">Paste two or three things you wrote and I&apos;ll show you a caption that sounds like you. About five minutes.</p>
      <div className="flex flex-wrap gap-2">
        <LinkButton href="/start" variant="primary">
          Start
        </LinkButton>
        <Button
          variant="quiet"
          onClick={() => {
            setOffer(false);
            void post({ action: "skip" }).catch(() => undefined);
          }}
        >
          Not now
        </Button>
      </div>
    </section>
  );
}
