"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, jsonRequest } from "@/lib/client";
import type { BrandVoice, FormatVoice, VoiceProfile, VoiceSample } from "@/lib/types";
import { Badge, Button, Seg, inputClass } from "./ui";

/**
 * The written half of Teach me: posts you've published (pasted as samples)
 * and the "how you sound" profile made from them. `useBrandVoice` loads and
 * saves both; `PostSamples` and `HowYouSound` are the two cards on the page.
 * Drafts follow the profile only once you turn it on.
 */

interface Reply {
  voice: BrandVoice;
  /** Names or years in the profile that could leak into another client's post. */
  leaks: string[];
}

/** Fewer than this many usable samples can't make a profile. */
export const MIN_SAMPLES = 2;
const MAX_SAMPLES = 8;
/** A sample shorter than this says too little about how you write. */
const USABLE_LENGTH = 80;
const SAVE_DELAY_MS = 700;

/**
 * Loads the brand voice for a creator and saves edits a moment after typing
 * stops (and when the page is left), so samples and the profile never need a
 * Save button.
 */
export function useBrandVoice(creatorId: string) {
  const query = `?creator=${encodeURIComponent(creatorId)}`;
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
    return () => {
      cancelled = true;
    };
  }, [query]);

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

  /** Reads the samples and writes (or rewrites) the profile. Asks first if that would replace your edits. */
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

  const setApproved = (approved: boolean) => run("approve", () => api<Reply>(`/api/studio${query}`, jsonRequest("PATCH", { approved })));
  const removeProfile = () => run("remove", () => api<Reply>(`/api/studio${query}`, { method: "DELETE" }));
  const usable = voice ? voice.samples.filter((sample) => sample.text.trim().length >= USABLE_LENGTH).length : 0;

  return { voice, leaks, busy, error, setError, saveState, edit, create, setApproved, removeProfile, usable };
}

export type BrandVoiceState = ReturnType<typeof useBrandVoice>;

/** One pasted post: its kind, its text, and a way to remove it. Opens straight into editing when just added. */
function SampleRow({
  sample,
  index,
  autoFocus,
  onChange,
  onRemove,
}: {
  sample: VoiceSample;
  index: number;
  autoFocus: boolean;
  onChange: (change: Partial<VoiceSample>) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(autoFocus || !sample.text.trim());
  const text = sample.text.trim();
  return (
    <div className="cc-vrow cc-vrow-smp">
      <span className="cc-vsrc">{sample.kind === "caption" ? "Caption" : "Blog"}</span>
      {open ? (
        <div className="grid gap-2">
          <select
            className="w-fit rounded-[10px] border-[1.5px] border-[var(--field-edge)] bg-[var(--surface-color)] px-2 py-1 text-sm text-[var(--ink)]"
            aria-label={`Sample ${index + 1} type`}
            value={sample.kind}
            onChange={(event) => onChange({ kind: event.target.value === "caption" ? "caption" : "blog" })}
          >
            <option value="blog">Blog post</option>
            <option value="caption">Social caption</option>
          </select>
          <textarea
            className={`${inputClass} min-h-28`}
            aria-label={`Sample ${index + 1} text`}
            placeholder="Paste a post you've published and are proud of."
            autoFocus={autoFocus}
            value={sample.text}
            maxLength={12000}
            onChange={(event) => onChange({ text: event.target.value })}
          />
          {text.length > 0 && text.length < USABLE_LENGTH && (
            <small className="fs-13 text-[var(--ink-muted)]">A little longer, please: a few sentences tell me much more.</small>
          )}
        </div>
      ) : (
        <p title={text.length > 140 ? text : undefined}>{text.length > 140 ? `${text.slice(0, 137)}…` : text}</p>
      )}
      <span className="flex items-center gap-1.5">
        {text && (
          <button type="button" className="cc-b cc-b-ghost cc-b-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? "Done" : "Edit"}
          </button>
        )}
        <button type="button" className="cc-b cc-b-ghost cc-b-sm" aria-label={`Remove sample ${index + 1}`} onClick={onRemove}>
          Remove
        </button>
      </span>
    </div>
  );
}

/**
 * Posts you've published, pasted in as samples of how you write. The ones
 * you saved are listed first, each with Edit and Remove. Below them is
 * always one clearly marked box for the next post: pick what kind it is,
 * paste it, press Save this post. The box empties, ready for another, so
 * adding more is just doing it again.
 */
export function PostSamples({ brand }: { brand: BrandVoiceState }) {
  const [kind, setKind] = useState<VoiceSample["kind"]>("caption");
  const [draft, setDraft] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  /** Saved posts you emptied while editing here: they stay in the list (open) instead of vanishing mid-edit. */
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const { voice, edit } = brand;
  if (!voice) return null;
  // Empty rows left by the old "Add a post" button aren't shown as blank boxes, and are dropped on the next save.
  const samples = voice.samples.filter((s) => s.text.trim() || kept.has(s.id));
  const full = samples.length >= MAX_SAMPLES;
  const text = draft.trim();
  const save = () => {
    if (!text || full) return;
    edit({ samples: [...samples, { id: crypto.randomUUID(), kind, text }] });
    setDraft("");
    setJustSaved(true);
  };
  return (
    <div className="grid content-start gap-2">
      <h3 className="m-0 text-sm font-semibold text-[var(--ink)]">
        Posts you&apos;ve published
        {samples.length > 0 && <span className="cc-hint ml-2 font-normal">{samples.length} saved</span>}
      </h3>
      {samples.length === 0 ? (
        <p className="cc-hint m-0">None yet. Three to five captions or blog posts you&apos;re proud of is perfect.</p>
      ) : (
        <div className="cc-rise">
          {samples.map((sample, index) => (
            <SampleRow
              key={sample.id}
              sample={sample}
              index={index}
              autoFocus={false}
              onChange={(change) => {
                if (change.text !== undefined && !kept.has(sample.id)) setKept(new Set(kept).add(sample.id));
                edit({ samples: samples.map((s) => (s.id === sample.id ? { ...s, ...change } : s)) });
              }}
              onRemove={() => edit({ samples: samples.filter((s) => s.id !== sample.id) })}
            />
          ))}
        </div>
      )}
      {full ? (
        <p className="cc-hint m-0">That&apos;s plenty: {MAX_SAMPLES} is the most I use. Remove one to add a different post.</p>
      ) : (
        <form
          className="cc-sample-new"
          data-guide="add-sample"
          aria-labelledby="sample-new-title"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <h4 id="sample-new-title" className="m-0 fs-15 font-semibold text-[var(--ink)]">
            {samples.length === 0 ? "Add your first post" : "Add another post"}
          </h4>
          <Seg
            label="What kind of post"
            small
            value={kind}
            options={[
              ["caption", "Social caption"],
              ["blog", "Blog post"],
            ]}
            onChange={setKind}
          />
          <textarea
            className={`${inputClass} min-h-28`}
            aria-label={kind === "caption" ? "The caption, pasted in" : "The blog post, pasted in"}
            placeholder={
              kind === "caption"
                ? "Paste one caption here, the words just as you posted them."
                : "Paste one blog post here, the words just as you published them."
            }
            value={draft}
            maxLength={12000}
            onChange={(event) => {
              setDraft(event.target.value);
              setJustSaved(false);
            }}
          />
          {justSaved && !text ? (
            <small role="status" className="fs-13 font-medium text-[var(--ink)]">
              Saved. Paste another one here, or you&apos;re all set.
            </small>
          ) : text.length > 0 && text.length < USABLE_LENGTH ? (
            <small className="fs-13 text-[var(--ink-muted)]">A little longer, please: a few sentences tell me much more.</small>
          ) : (
            <small className="fs-13 text-[var(--ink-muted)]">One post at a time. It&apos;s saved to the list above.</small>
          )}
          <span className="flex">
            <Button type="submit" variant="primary" disabled={!text}>
              Save this post
            </Button>
          </span>
        </form>
      )}
    </div>
  );
}

const SHARED_FIELDS: { key: "tone" | "vocabulary" | "sentences" | "storytelling" | "avoid"; label: string; hint?: string }[] = [
  { key: "tone", label: "Tone" },
  { key: "vocabulary", label: "Words" },
  { key: "sentences", label: "Sentences" },
  { key: "storytelling", label: "Stories" },
  { key: "avoid", label: "Stays away from", hint: "One per line." },
];

const FORMAT_FIELDS: { key: keyof FormatVoice; label: string; hint?: string }[] = [
  { key: "conventions", label: "Conventions" },
  { key: "openings", label: "Openings", hint: "One per line. [Brackets] stand for details that change each time." },
  { key: "closings", label: "Closings", hint: "One per line." },
];

function Field({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-[var(--ink)]">{label}</span>
      {hint && <span className="ml-2 text-xs text-[var(--ink-muted)]">{hint}</span>}
      <textarea className={`${inputClass} mt-1 min-h-20`} aria-label={label} value={value} maxLength={1500} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

/**
 * How you sound: the profile written from your posts. A short summary first,
 * then one button that matters (make it, or use it), and every detail folded
 * away under "Change the details".
 */
export function HowYouSound({ brand }: { brand: BrandVoiceState }) {
  const { voice, leaks, busy, edit, create, setApproved, removeProfile, usable } = brand;
  if (!voice) return <p className="cc-hint m-0">Loading…</p>;
  const { profile } = voice;
  const setProfile = (change: Partial<VoiceProfile>) => profile && edit({ profile: { ...profile, ...change } });

  if (!profile) {
    return (
      <>
        <p className="cc-hint m-0">
          {usable < MIN_SAMPLES
            ? `Add ${MIN_SAMPLES - usable === 1 ? "one more post" : `${MIN_SAMPLES - usable} posts`} above and I'll describe how you write.`
            : "I can describe how you write from your posts. You can change anything after."}
        </p>
        <div>
          <Button variant="primary" disabled={usable < MIN_SAMPLES || busy !== null} onClick={() => void create()}>
            {busy === "create" ? "Reading your posts…" : "Describe how I write"}
          </Button>
        </div>
      </>
    );
  }

  const rows = SHARED_FIELDS.map(({ key, label }) => [label, profile[key]] as const).filter(([, v]) => v.trim());
  return (
    <>
      <p className="cc-why m-0" data-voice-status={voice.approved ? "on" : "off"}>
        <i aria-hidden />
        {voice.approved
          ? voice.fromPosts
            ? "Written from your published posts, and new drafts are written this way. Change anything that's off."
            : "New drafts are written this way."
          : "Not in use yet. Check it, then turn it on."}
        {voice.provider === "mock" && (
          <span className="ml-2">
            <Badge tone="neutral">Placeholder writer</Badge>
          </span>
        )}
      </p>
      {rows.length > 0 && (
        <div className="cc-vtr">
          {rows.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <b>{value.split("\n")[0].slice(0, 160)}</b>
            </div>
          ))}
        </div>
      )}
      {leaks.length > 0 && (
        <p className="cc-rise m-0 rounded-md bg-violet-50 p-3 text-sm text-violet-900" data-leaks={leaks.length}>
          Take out these names or years unless you use them in every post, so they don&apos;t turn up in another client&apos;s post:{" "}
          <b>{leaks.join(" · ")}</b>
        </p>
      )}
      <div className="cc-actions">
        <Button variant="quiet" disabled={busy !== null || usable < MIN_SAMPLES} onClick={() => void create()}>
          {busy === "create" ? "Reading your posts…" : "Describe it again"}
        </Button>
        {voice.approved ? (
          <Button disabled={busy !== null} onClick={() => void setApproved(false)}>
            Stop using it
          </Button>
        ) : (
          <Button variant="primary" disabled={busy !== null} onClick={() => void setApproved(true)}>
            Use this for new drafts
          </Button>
        )}
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-medium text-[var(--ink)]">Change the details</summary>
        <div className="mt-3 grid gap-3">
          {SHARED_FIELDS.map(({ key, label, hint }) => (
            <Field key={key} label={label} hint={hint} value={profile[key]} onChange={(value) => setProfile({ [key]: value })} />
          ))}
          {(["blog", "caption"] as const).map((format) => (
            <fieldset key={format} className="grid gap-3 rounded-lg border border-[var(--line)] p-3">
              <legend className="px-1 text-sm font-semibold text-[var(--ink)]">{format === "blog" ? "Blog posts" : "Social captions"}</legend>
              {FORMAT_FIELDS.map(({ key, label, hint }) => (
                <Field
                  key={key}
                  label={`${format === "blog" ? "Blog" : "Caption"} ${label.toLowerCase()}`}
                  hint={hint}
                  value={profile[format][key]}
                  onChange={(value) => setProfile({ [format]: { ...profile[format], [key]: value } })}
                />
              ))}
            </fieldset>
          ))}
          <div>
            <Button
              variant="quiet"
              disabled={busy !== null}
              onClick={() => {
                if (window.confirm("Remove this description? Your posts are kept and drafts go back to the default voice.")) void removeProfile();
              }}
            >
              Remove this description
            </Button>
          </div>
        </div>
      </details>
    </>
  );
}
