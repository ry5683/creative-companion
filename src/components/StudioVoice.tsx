"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, jsonRequest } from "@/lib/client";
import type { BrandVoice, FormatVoice, VoiceProfile, VoiceSample } from "@/lib/types";
import { StoredWhere } from "./PrivacyNote";
import { Badge, Button, Card, Hint, inputClass } from "./ui";
import { BACK } from "./PageMotion";

interface Reply {
  voice: BrandVoice;
  leaks: string[];
}

const MIN_SAMPLES = 2;
const MAX_SAMPLES = 8;
const SAVE_DELAY_MS = 700;

const SHARED_FIELDS: { key: "tone" | "vocabulary" | "sentences" | "storytelling" | "avoid"; label: string; hint?: string }[] = [
  { key: "tone", label: "Tone" },
  { key: "vocabulary", label: "Vocabulary" },
  { key: "sentences", label: "Sentence structure" },
  { key: "storytelling", label: "Storytelling patterns" },
  { key: "avoid", label: "Language to avoid", hint: "One per line." },
];

const FORMAT_FIELDS: { key: keyof FormatVoice; label: string; hint?: string }[] = [
  { key: "conventions", label: "Conventions" },
  { key: "openings", label: "Opening patterns", hint: "One per line. [Brackets] stand for details that change each time." },
  { key: "closings", label: "Closing patterns", hint: "One per line." },
];

function Field({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-stone-800">{label}</span>
      {hint && <span className="ml-2 text-xs text-stone-500">{hint}</span>}
      <textarea
        className={`${inputClass} mt-1 min-h-20`}
        aria-label={label}
        value={value}
        maxLength={1500}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** Studio-wide brand voice: samples in, an editable profile out. */
export function StudioVoice() {
  const creatorId = useSearchParams().get("creator") || "studio";
  const query = `?creator=${encodeURIComponent(creatorId)}`;
  const [creatorName, setCreatorName] = useState<string | null>(null);
  const [voice, setVoice] = useState<BrandVoice | null>(null);
  const [leaks, setLeaks] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");

  const pending = useRef<{ samples?: VoiceSample[]; profile?: VoiceProfile } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    api<Reply>(`/api/studio${query}`)
      .then((reply) => {
        if (cancelled) return;
        setVoice(reply.voice);
        setLeaks(reply.leaks);
      })
      .catch((cause: Error) => !cancelled && setError(cause.message));
    api<{ creators: { id: string; name: string; fictional: boolean }[] }>("/api/creators")
      .then((reply) => {
        const found = reply.creators.find((c) => c.id === creatorId);
        if (!cancelled && found) setCreatorName(found.fictional ? `${found.name} (fictional)` : found.name);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [creatorId, query]);

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const patch = pending.current;
    pending.current = null;
    if (!patch) return inFlight.current;
    inFlight.current = inFlight.current.then(async () => {
      try {
        const reply = await api<Reply>(`/api/studio${query}`, jsonRequest("PATCH", patch));
        setLeaks(reply.leaks);
        // Editing withdraws approval on the server; show that here too.
        setVoice((current) => (current ? { ...current, approved: reply.voice.approved } : current));
        setSaveState(pending.current ? "saving" : "saved");
      } catch (cause) {
        setSaveState("failed");
        setError(`Your latest edit was not saved: ${(cause as Error).message}`);
      }
    });
    return inFlight.current;
  }, [query]);

  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void flush();
    };
  }, [flush]);

  const edit = (patch: { samples?: VoiceSample[]; profile?: VoiceProfile }) => {
    setVoice((current) => (current ? { ...current, ...patch } : current));
    pending.current = { ...(pending.current ?? {}), ...patch };
    setSaveState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };

  const run = async (label: string, action: () => Promise<Reply>) => {
    setBusy(label);
    setError(null);
    try {
      await flush();
      const reply = await action();
      setVoice(reply.voice);
      setLeaks(reply.leaks);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    run("create", async () => {
      const request = (force: boolean) => api<Reply>(`/api/studio/extract${query}`, jsonRequest("POST", { force }));
      try {
        return await request(false);
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === "PROFILE_HAS_EDITS" && window.confirm(`${cause.message} Continue?`)) {
          return request(true);
        }
        throw cause;
      }
    });

  if (!voice) {
    return error ? (
      <p role="alert" className="cc-rise rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
        {error}
      </p>
    ) : (
      <p className="cc-rise text-stone-600">Loading…</p>
    );
  }

  const { samples, profile } = voice;
  const usable = samples.filter((sample) => sample.text.trim().length >= 80).length;
  const edited = profile !== null && JSON.stringify(profile) !== JSON.stringify(voice.generated);
  const setSample = (id: string, change: Partial<VoiceSample>) =>
    edit({ samples: samples.map((sample) => (sample.id === id ? { ...sample, ...change } : sample)) });
  const setProfile = (change: Partial<VoiceProfile>) => profile && edit({ profile: { ...profile, ...change } });

  return (
    <div className="cc-loaded space-y-6">
      <header className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <Link href="/" transitionTypes={BACK} className="text-stone-600 hover:underline">
            ← All projects
          </Link>
          <span aria-live="polite" className={saveState === "failed" ? "font-medium text-red-700" : "text-stone-500"}>
            {saveState === "saved" && "All changes saved"}
            {saveState === "saving" && "Saving…"}
            {saveState === "failed" && "Not saved"}
          </span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Brand voice</h1>
        {creatorName && creatorId !== "studio" && <p className="text-sm text-stone-600">For {creatorName}</p>}
        <p className="text-stone-600">
          Optional. Show the companion how you write, once, and every shoot&apos;s drafts follow it. Until
          you approve a profile, drafts are written in a plain, neutral voice.
        </p>
        <p className="text-sm font-medium text-stone-800" data-voice-status={voice.approved ? "on" : "off"}>
          {voice.approved
            ? "New drafts are being written in this voice."
            : profile
              ? "New drafts use the default voice until you approve the profile below."
              : "No profile yet. New drafts use the default voice."}
        </p>
      </header>

      {error && (
        <div role="alert" className="cc-rise flex items-start justify-between gap-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          <span>{error}</span>
          <button type="button" className="shrink-0 font-medium underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <Card title="Writing samples" aside={<Badge tone="neutral">{samples.length} of {MAX_SAMPLES}</Badge>}>
        <Hint>
          Paste three to five pieces you have published and are proud of: whole blog posts and Instagram
          captions. They are stored only <StoredWhere />. They are sent to the AI once, to write the profile, and are
          never sent when drafting a shoot.
        </Hint>
        <ul className="mt-3 space-y-3">
          {samples.map((sample, index) => (
            <li key={sample.id} className="rounded-lg border border-stone-200 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <select
                  className="rounded-md border border-stone-300 bg-surface px-2 py-1 text-sm"
                  aria-label={`Sample ${index + 1} type`}
                  value={sample.kind}
                  onChange={(event) => setSample(sample.id, { kind: event.target.value === "caption" ? "caption" : "blog" })}
                >
                  <option value="blog">Blog post</option>
                  <option value="caption">Instagram caption</option>
                </select>
                <Button
                  variant="quiet"
                  aria-label={`Remove sample ${index + 1}`}
                  onClick={() => edit({ samples: samples.filter((item) => item.id !== sample.id) })}
                >
                  ✕
                </Button>
              </div>
              <textarea
                className={`${inputClass} min-h-32`}
                aria-label={`Sample ${index + 1} text`}
                placeholder="Paste the published text here."
                value={sample.text}
                maxLength={12000}
                onChange={(event) => setSample(sample.id, { text: event.target.value })}
              />
            </li>
          ))}
        </ul>
        <Button
          className="mt-3"
          disabled={samples.length >= MAX_SAMPLES}
          onClick={() => edit({ samples: [...samples, { id: crypto.randomUUID(), kind: "blog", text: "" }] })}
        >
          Add a sample
        </Button>
      </Card>

      <Card

        title="Voice profile"
        aside={
          profile && (
            <>
              {voice.approved ? (
                <Badge tone="approved">Approved by you</Badge>
              ) : edited ? (
                <Badge tone="yours">Edited by you</Badge>
              ) : (
                <Badge tone="ai">AI draft, not yet reviewed</Badge>
              )}
              {voice.provider === "mock" && <Badge tone="neutral">Placeholder writer</Badge>}
            </>
          )
        }
      >
        {!profile && (
          <>
            <Hint>
              The AI reads your samples and describes how you write: tone, vocabulary, sentence structure, how you
              open and close, and what you avoid. You then edit it until it is right.
            </Hint>
            {usable < MIN_SAMPLES && (
              <p className="cc-rise mt-2 text-sm text-stone-500">Add at least {MIN_SAMPLES} samples of a few sentences each first.</p>
            )}
            {usable >= MIN_SAMPLES && usable < 3 && (
              <p className="cc-rise mt-2 text-sm text-stone-500">
                Two samples will work, but the profile will lean heavily on them. Three to five is better.
              </p>
            )}
            <Button variant="primary" className="mt-3" disabled={usable < MIN_SAMPLES || busy !== null} onClick={create}>
              {busy === "create" ? "Reading your samples…" : "Create a profile from my samples"}
            </Button>
          </>
        )}

        {profile && (
          <div className="cc-rise space-y-5">
            <Hint>
              This is a description of style only. Edit anything that does not sound like you. It is never treated as
              a fact about a shoot.
            </Hint>

            {leaks.length > 0 && (
              <div className="cc-rise rounded-md border border-amber-300 bg-amber-50 p-3" data-leaks={leaks.length}>
                <p className="text-sm font-medium text-amber-900">Taken from your samples ({leaks.length})</p>
                <p className="mt-1 text-sm text-amber-900">
                  These names or years appear in a sample and in the profile. Remove them unless they are part of how
                  you always write, so they cannot turn up in another client&apos;s story.
                </p>
                <p className="mt-2 text-sm font-medium text-amber-900">{leaks.join(" · ")}</p>
              </div>
            )}

            <div className="space-y-3">
              {SHARED_FIELDS.map(({ key, label, hint }) => (
                <Field key={key} label={label} hint={hint} value={profile[key]} onChange={(value) => setProfile({ [key]: value })} />
              ))}
            </div>

            {(["blog", "caption"] as const).map((format) => (
              <fieldset key={format} className="space-y-3 rounded-lg border border-stone-200 p-3">
                <legend className="px-1 text-sm font-semibold text-stone-900">
                  {format === "blog" ? "Blog posts" : "Instagram captions"}
                </legend>
                {FORMAT_FIELDS.map(({ key, label, hint }) => (
                  <Field
                    key={key}
                    label={`${format === "blog" ? "Blog" : "Caption"}: ${label.toLowerCase()}`}
                    hint={hint}
                    value={profile[format][key]}
                    onChange={(value) => setProfile({ [format]: { ...profile[format], [key]: value } })}
                  />
                ))}
              </fieldset>
            ))}

            <div className="flex flex-wrap gap-2">
              {voice.approved ? (
                <Button
                  disabled={busy !== null}
                  onClick={() => run("approve", () => api<Reply>(`/api/studio${query}`, jsonRequest("PATCH", { approved: false })))}
                >
                  Withdraw approval
                </Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={busy !== null}
                  onClick={() => run("approve", () => api<Reply>(`/api/studio${query}`, jsonRequest("PATCH", { approved: true })))}
                >
                  Approve and use for new drafts
                </Button>
              )}
              <Button variant="quiet" disabled={busy !== null || usable < MIN_SAMPLES} onClick={create}>
                {busy === "create" ? "Reading your samples…" : "Create again from samples"}
              </Button>
              <Button
                variant="quiet"
                disabled={busy !== null}
                onClick={() => {
                  if (window.confirm("Remove the profile? Your samples are kept and drafts go back to the default voice.")) {
                    void run("remove", () => api<Reply>(`/api/studio${query}`, { method: "DELETE" }));
                  }
                }}
              >
                Remove profile
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
