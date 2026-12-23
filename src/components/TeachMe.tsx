"use client";

/*
 * The Teach me page (/learning): how you write, the voices for you and your
 * clients, and what the app has learned from your edits, which you can confirm
 * or remove.
 *
 * What it shows is kept by lib/learning.ts and reaches this page through
 * /api/creators. Every new draft reads the same lessons (lib/service.ts).
 */

import { StandingAsksCard } from "./StandingAsksCard";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Collapsible } from "./brand";
import { ChevronRightIcon } from "./icons";
import { api, jsonRequest } from "@/lib/client";
import type { CreatorMetrics } from "@/lib/learning";
import type { Creator, FeedbackEvent, Preference, PreferenceTarget, ProjectSummary, SaidSample } from "@/lib/types";
import { companionName, useLook } from "@/lib/look";
import { approvedWhen } from "./ApprovedView";
import { Button, Hint, inputClass } from "./ui";
import { FORWARD } from "./PageMotion";
import { HowYouSound, PostSamples, useBrandVoice } from "./BrandVoicePanel";
import { TalkToMe } from "./TalkToMe";
import { TeachVoice } from "./TeachVoice";
import { VoicePicker } from "./VoicePicker";
import type { ToneView } from "@/lib/tones";
import { reduceMotion } from "@/lib/access";
import type { VoiceConfidence } from "@/lib/voiceConfidence";
import type { PastSource } from "@/lib/pastWork";

/**
 * The Teach me page, the one place to show the companion how you write:
 * your samples (posts you've published and things you told him), how you
 * talk (notes learned from questions you answered out loud, TalkToMe), how you
 * sound (the profile made from your posts), the habits he follows (each can
 * be edited, confirmed, turned off or forgotten), other tones he offers,
 * recent feedback, and, for the founder only, feedback numbers.
 * It used to be two pages, Brand voice (/studio) and What I've learned.
 */

interface Reply {
  creator: Creator;
  preferences: Preference[];
  events: FeedbackEvent[];
  /** Only for the founder; testers get null. */
  metrics: CreatorMetrics | null;
  /** How well he knows this voice, in a sentence, and what it was learned from. */
  confidence: VoiceConfidence;
}

const TARGET_LABEL: Record<PreferenceTarget, string> = {
  all: "All writing",
  narrative: "Narratives",
  carousel: "Instagram captions",
  blog: "Blog posts",
  reel: "TikTok Reel scripts",
};

const EVIDENCE_LABEL: Record<string, string> = {
  stated: "You said",
  repeated: "Asked for on a shoot",
  contradicted: "Did not fit",
  edited: "Edited",
  confirmed: "Confirmed",
};

const KIND_NOUN: Record<FeedbackEvent["kind"], string> = {
  narrative: "story",
  carousel: "social post",
  blog: "blog post",
  reel: "TikTok",
  question: "question",
};

/** Where a habit stands, as the prototype's pill and line under it. `heldBy` is a newer habit that disagrees with it. */
function habitState(p: Preference, heldBy?: Preference): { pill: string; tone: string; why: string } {
  if (p.status === "retired") return { pill: "", tone: "", why: "Turned off. I won't do this." };
  if (heldBy) return { pill: "Paused", tone: "rest", why: "A newer habit disagrees, so I'm following that one for now." };
  if (p.status === "review") return { pill: "Check this", tone: "rest", why: "Later notes disagreed with this." };
  if (p.origin === "explicit") return { pill: "Settled", tone: "ok", why: "You told me." };
  if (p.strength === "tentative") return { pill: "Trying", tone: "", why: "Trying this out. Noticed from your notes." };
  return { pill: "Settled", tone: "ok", why: "Noticed on more than one shoot." };
}

/**
 * One habit: what it is, where it stands, Undo, and Edit for the wording,
 * where it applies and where it came from. When it disagrees with earlier
 * habits (`against`), it asks which one wins; nothing changes until you answer.
 */
function HabitRow({
  preference,
  against = [],
  heldBy,
  onChange,
}: {
  preference: Preference;
  against?: Preference[];
  heldBy?: Preference;
  onChange: (body: Record<string, unknown> | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(preference.text);
  const off = preference.status === "retired";
  const state = habitState(preference, heldBy);
  return (
    <div className={`cc-vrow${off ? " cc-vrow-off" : ""}`}>
      <div>
        <b>{preference.text}</b>
        <small>
          {state.why}
          {preference.appliesTo !== "all" && ` For ${TARGET_LABEL[preference.appliesTo].toLowerCase()}.`}
        </small>
      </div>
      <span className="flex items-center gap-1.5">
        {state.pill && <span className={`cc-vst${state.tone ? ` cc-vst-${state.tone}` : ""}`}>{state.pill}</span>}
        <button type="button" className="cc-b cc-b-ghost cc-b-sm" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
          Edit
        </button>
        <button type="button" className="cc-b cc-b-ghost cc-b-sm" onClick={() => void onChange(off ? { restore: true } : { retire: true })}>
          {off ? "Turn back on" : "Undo"}
        </button>
      </span>
      {!off && against.length > 0 && (
        <div className="cc-rise col-span-full grid gap-2 text-sm" role="group" aria-label="Which habit wins?">
          <span>
            This disagrees with {against.map((o) => `“${o.text}”`).join(" and ")}. Which one should I follow?
          </span>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void onChange({ resolve: "this" })}>
              This one
            </Button>
            <Button onClick={() => void onChange({ resolve: "other" })}>{against.length > 1 ? "The earlier ones" : "The earlier one"}</Button>
            <Button variant="quiet" onClick={() => void onChange({ resolve: "both" })}>
              Both, for different posts
            </Button>
          </div>
        </div>
      )}
      {editing && (
        <div className="cc-rise col-span-full grid gap-2">
          <textarea className={`${inputClass} min-h-12`} aria-label="Habit" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
          <label className="flex flex-wrap items-center gap-2 text-sm text-[var(--ink-muted)]">
            Applies to
            <select
              className="rounded-[10px] border-[1.5px] border-[var(--field-edge)] bg-[var(--surface-color)] px-2 py-1 text-sm text-[var(--ink)]"
              value={preference.appliesTo}
              onChange={(event) => void onChange({ appliesTo: event.target.value })}
            >
              {Object.entries(TARGET_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="cc-actions">
            <Button
              variant="quiet"
              className="mr-auto"
              onClick={() => {
                if (window.confirm("Forget this completely? The feedback that taught it is erased too.")) void onChange(null);
              }}
            >
              Forget
            </Button>
            {(preference.origin === "inferred" || preference.status === "review") && !off && (
              <Button onClick={() => void onChange({ confirm: true })}>Yes, remember this</Button>
            )}
            {text.trim() !== preference.text && (
              <Button variant="primary" disabled={!text.trim()} onClick={() => void onChange({ text })}>
                Save
              </Button>
            )}
          </div>
          {preference.evidence.length > 0 && (
            <details className="fs-13 text-[var(--ink-muted)]">
              <summary className="cursor-pointer">Where this came from</summary>
              <ul className="mt-1 grid gap-1">
                {preference.evidence.map((e, index) => (
                  <li key={index}>
                    {new Date(e.at).toLocaleDateString()} · {EVIDENCE_LABEL[e.type] ?? e.type}: {e.text}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/** Write a habit yourself ("Always name the venue"). It settles at once, since you said it. */
function AddHabit({ creatorId, onAdded }: { creatorId: string; onAdded: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [appliesTo, setAppliesTo] = useState<PreferenceTarget>("all");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open)
    return (
      <div>
        <Button onClick={() => setOpen(true)}>Add a habit</Button>
      </div>
    );
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/creators/${encodeURIComponent(creatorId)}/preferences`, jsonRequest("POST", { text, appliesTo }));
      setText("");
      setOpen(false);
      await onAdded();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <form
      className="cc-rise grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() && !saving) void save();
      }}
    >
      <input
        className={inputClass}
        aria-label="New habit"
        placeholder="Like “Always name the venue” or “No emoji”"
        autoFocus
        value={text}
        maxLength={1000}
        onChange={(event) => setText(event.target.value)}
      />
      <label className="flex flex-wrap items-center gap-2 text-sm text-[var(--ink-muted)]">
        For
        <select
          className="rounded-[10px] border-[1.5px] border-[var(--field-edge)] bg-[var(--surface-color)] px-2 py-1 text-sm text-[var(--ink)]"
          value={appliesTo}
          onChange={(event) => setAppliesTo(event.target.value as PreferenceTarget)}
        >
          {Object.entries(TARGET_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="m-0 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="cc-actions">
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!text.trim() || saving}>
          {saving ? "Saving…" : "Add"}
        </Button>
      </div>
    </form>
  );
}

/** One line of Lately, from a yes, no or change you asked for. */
function lately(event: FeedbackEvent, shoot: string | undefined): string | null {
  if (event.forgotten) return null;
  const noun = KIND_NOUN[event.kind] + (shoot ? ` for ${shoot}` : "");
  const said = event.text.trim() ? `: “${event.text.trim().slice(0, 140)}${event.text.trim().length > 140 ? "…" : ""}”` : "";
  switch (event.verdict) {
    case "approve":
      return `You approved the ${noun}${event.edited ? " after your edits" : ""}.`;
    case "unapprove":
      return `You took back your approval of the ${noun}.`;
    case "reject":
      return `You said no to the ${noun}${said}${said ? "" : "."}`;
    default:
      return said ? `You asked for a change to the ${noun}${said}` : null;
  }
}

/** The voice data the companion keeps besides habits: tones he tries and what you told him. */
type VoiceReply = { tones: ToneView[]; said: SaidSample[] };

export function TeachMe() {
  const creatorId = useSearchParams().get("creator") || "studio";
  const router = useRouter();
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voice, setVoice] = useState<VoiceReply | null>(null);
  const [shoots, setShoots] = useState<Map<string, string>>(new Map());
  /** The one step or learned row that's open: a link like /learning#habits opens that one. */
  const [opened, setOpened] = useState<string | null>(null);
  const toggleOpen = (id: string) => setOpened((now) => (now === id ? null : id));
  useEffect(() => {
    const follow = () => {
      const want = location.hash.slice(1);
      if (["samples", "talk", "knows", "sound", "habits", "standing", "tones", "lately"].includes(want)) setOpened(want);
    };
    // The address is only known in the browser, after hydration; a link to another row on this page changes only the hash.
    follow();
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);
  // Once the page has loaded, the row the link named is brought into view.
  const loaded = data !== null;
  useEffect(() => {
    if (!loaded || !location.hash) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [loaded]);
  const brand = useBrandVoice(creatorId);
  useEffect(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((r) => setShoots(new Map(r.projects.map((p) => [p.id, p.name]))))
      .catch(() => undefined);
  }, []);
  const look = useLook();
  const name = companionName(look);
  const voiceUrl = `/api/creators/${encodeURIComponent(creatorId)}/voice`;

  const load = useCallback(async () => {
    try {
      setData(await api<Reply>(`/api/creators/${encodeURIComponent(creatorId)}/learning`));
    } catch (cause) {
      setError((cause as Error).message);
    }
    // Tones and what you told me load again too: stopping or forgetting a
    // settled tone's habit unsettles the tone.
    setVoice(await api<VoiceReply>(voiceUrl).catch(() => null));
  }, [creatorId, voiceUrl]);

  useEffect(() => {
    // Loading on mount is the point of this page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Links from Home (#samples, #habits) arrive before the cards exist: scroll once they do.
  const ready = data !== null && brand.voice !== null && voice !== null;
  useEffect(() => {
    if (!ready) return;
    const id = window.location.hash.slice(1);
    const card = id ? document.getElementById(id) : null;
    if (!card) return;
    card.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
    card.setAttribute("data-flash", "");
    const done = setTimeout(() => card.removeAttribute("data-flash"), 1600);
    return () => clearTimeout(done);
  }, [ready]);

  async function change(id: string, body: Record<string, unknown> | null) {
    setError(null);
    try {
      const url = `/api/creators/${encodeURIComponent(creatorId)}/preferences/${id}`;
      await api(url, body ? jsonRequest("PATCH", body) : { method: "DELETE" });
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  /** Removes a client voice that has no shoots left, with everything it learned. */
  async function removeVoice() {
    if (!data || !window.confirm(`Remove ${data.creator.name}'s voice? Its samples and habits are deleted. This can't be undone.`)) return;
    try {
      await api(`/api/creators/${encodeURIComponent(creatorId)}`, { method: "DELETE" });
      router.push("/learning");
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  const forgetSaid = (id: string) => void api(`${voiceUrl}?said=${encodeURIComponent(id)}`, { method: "DELETE" }).then(load);
  const setTone = (tone: string, action: "again" | "off") =>
    void api<{ tones: ToneView[] }>(voiceUrl, jsonRequest("PATCH", { tone, action })).then((r) => setVoice((v) => (v ? { ...v, tones: r.tones } : v)));

  const head = (
    <div className="cc-rhead">
      <div className="min-w-0">
        <h1 className="cc-h mb-1">Teach me</h1>
        {data?.creator.client ? (
          <p className="cc-sub">
            {data.creator.name}&apos;s voice, for posts on their own accounts. Only feedback on their shoots is here, and it is
            used only for their shoots. Your own voice is kept apart.{" "}
            <button type="button" className="underline underline-offset-2" onClick={() => void removeVoice()}>
              Remove this voice
            </button>
          </p>
        ) : data && (data.creator.id !== "studio" || data.creator.fictional) ? (
          <p className="cc-sub">
            For {data.creator.name}
            {data.creator.fictional ? " (fictional)" : ""}. Only this creator&apos;s feedback is here, and it is used only for this
            creator&apos;s shoots.
          </p>
        ) : (
          <p className="cc-sub">
            Three ways {name === "Your companion" ? "I learn" : `${name} learns`} how you write. Nothing here has to be done today.
          </p>
        )}
        <VoicePicker current={creatorId} />
      </div>
      <span className="flex items-center gap-2">
        {brand.saveState !== "saved" && (
          <span aria-live="polite" className={brand.saveState === "failed" ? "text-sm font-medium text-red-700" : "cc-mono"}>
            {brand.saveState === "saving" ? "Saving…" : "Not saved"}
          </span>
        )}
      </span>
    </div>
  );

  const shownError = error ?? brand.error;
  const alert = shownError && (
    <div role="alert" className="cc-rise flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
      <span>{shownError}</span>
      <button
        type="button"
        className="shrink-0 font-medium underline"
        onClick={() => {
          setError(null);
          brand.setError(null);
        }}
      >
        Dismiss
      </button>
    </div>
  );

  if (!data)
    return (
      <div className="grid gap-[22px]">
        {head}
        {alert || <Hint>Loading…</Hint>}
      </div>
    );
  const habits = [...data.preferences].sort((a, b) => Number(a.status === "retired") - Number(b.status === "retired"));
  const log = [...data.events]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((e) => ({ at: e.at, id: e.id, text: lately(e, shoots.get(e.projectId)) }))
    .filter((e): e is { at: string; id: string; text: string } => e.text !== null)
    .slice(0, 8);
  const said = voice?.said ?? [];
  const sampleCount = (brand.voice?.samples.filter((s) => s.text.trim()).length ?? 0) + said.length;

  return (
    <div className="cc-loaded grid gap-[22px]">
      {head}
      {alert}
      {/* Three ways to teach, then what's been learned, folded row by row. */}
      <section className="cc-card" data-guide="teach-steps" aria-labelledby="vh-steps">
        <h2 id="vh-steps" className="sr-only">
          Three ways I learn
        </h2>
        <ol className="cc-teach-steps">
          <li id="samples" data-guide="teach-step-1" className="scroll-mt-24">
            <TeachStep
              n={1}
              title="Show me posts you wrote"
              hint={sampleCount ? `${sampleCount} so far. Two or three you're proud of is plenty.` : "Two or three captions or blog posts you're proud of."}
              action={sampleCount ? "Show" : "Add"}
              primary={!sampleCount}
              open={opened === "samples"}
              onToggle={() => toggleOpen("samples")}
            />
            <Collapsible open={opened === "samples"}>
              <div className="grid gap-5 pt-3 min-[761px]:grid-cols-2">
                <PostSamples brand={brand} />
                <div className="grid content-start gap-2">
                  <h3 className="m-0 text-sm font-semibold text-[var(--ink)]">Things you told me</h3>
                  {said.length === 0 ? (
                    <p className="cc-hint m-0">Nothing yet. Tell me about a shoot the way you would a friend.</p>
                  ) : (
                    <SaidList said={said} onForget={forgetSaid} />
                  )}
                  <div data-guide="say-sample">
                    <TeachVoice creatorId={creatorId} label="Say or type something" onTaught={() => void load()} />
                  </div>
                </div>
              </div>
            </Collapsible>
          </li>
          <li id="talk" className="scroll-mt-24">
            <TeachStep
              n={2}
              title="Talk to me for a minute"
              hint="A few questions out loud about your work."
              action="Start"
              open={opened === "talk"}
              onToggle={() => toggleOpen("talk")}
            />
            <Collapsible open={opened === "talk"}>
              <div className="pt-3">
                <TalkToMe key={creatorId} creatorId={creatorId} where="teach" onAnswered={() => void load()} />
              </div>
            </Collapsible>
          </li>
          <li>
            <TeachStep n={3} title="Approve and change drafts" hint="I learn from every edit. Nothing to do." />
          </li>
        </ol>
      </section>
      <h2 className="m-0 font-display fs-20 font-bold text-[var(--ink)]">What I&apos;ve learned</h2>
      <div className="cc-card cc-learned">
        <LearnedRow
          id="your-samples"
          title="Your samples"
          meta={String(sampleCount)}
          open={false}
          onToggle={() => {
            // The samples live in step 1: this row opens it there.
            setOpened("samples");
            document.getElementById("samples")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
          }}
        >
          {null}
        </LearnedRow>
        <LearnedRow
          id="sound"
          title="How you sound"
          meta={sampleCount < 2 ? "After 2 samples" : undefined}
          open={opened === "sound" || opened === "knows"}
          onToggle={() => toggleOpen("sound")}
        >
          <KnowsYouCard confidence={data.confidence} own={creatorId === "studio"} onForgot={() => void load()} onError={setError} />
          <section className="cc-card" aria-label="How you sound">
            <HowYouSound brand={brand} />
          </section>
        </LearnedRow>
        <LearnedRow
          id="habits"
          title="Habits and standing asks"
          meta={String(data.preferences.filter((p) => p.status === "active").length)}
          open={opened === "habits" || opened === "standing"}
          onToggle={() => toggleOpen("habits")}
        >
          <section className="cc-card" aria-label="Habits I follow">
            {habits.length === 0 ? (
              <p className="cc-hint m-0">
                None yet. They show up as you edit drafts, or tell me one straight out, like “never use exclamation marks”.
              </p>
            ) : (
              <div className="cc-rise">
                {habits.map((p) => (
                  <HabitRow
                    key={`${p.id}:${p.updatedAt}`}
                    preference={p}
                    against={habits.filter((o) => o.status !== "retired" && p.conflictsWith?.includes(o.id))}
                    heldBy={habits.find((o) => o.status === "active" && o.conflictsWith?.includes(p.id))}
                    onChange={(body) => change(p.id, body)}
                  />
                ))}
              </div>
            )}
            <AddHabit creatorId={creatorId} onAdded={load} />
          </section>
          <StandingAsksCard />
        </LearnedRow>
        <LearnedRow
          id="tones"
          title="Other tones I offer"
          meta={voice && voice.tones.some((t) => t.status !== "new") ? undefined : "None yet"}
          open={opened === "tones"}
          onToggle={() => toggleOpen("tones")}
        >
          {voice && voice.tones.length > 0 ? (
            <ToneCard tones={voice.tones} onSet={setTone} />
          ) : (
            <p className="cc-hint m-0 pb-3.5">Now and then I offer a post written another way. They show up here once I do.</p>
          )}
        </LearnedRow>
        <LearnedRow id="lately" title="Lately" meta={log.length ? String(log.length) : undefined} open={opened === "lately"} onToggle={() => toggleOpen("lately")}>
          <section className="cc-card" aria-label="Lately">
            {log.length === 0 ? (
              <p className="cc-hint m-0">Nothing yet. What you approve and ask for on each shoot shows up here.</p>
            ) : (
              <ul className="cc-vlog">
                {log.map((e) => (
                  <li key={e.id}>
                    <span className="cc-mono">{approvedWhen(e.at)}</span>
                    {e.text}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </LearnedRow>
      </div>
      {data.metrics && <FeedbackStats metrics={data.metrics} />}
    </div>
  );
}

const SOURCE_NAMES: Record<PastSource, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
  x: "X",
  linkedin: "LinkedIn",
  bluesky: "Bluesky",
  pinterest: "Pinterest",
  google: "Google Business",
  blog: "Your blog",
};

/**
 * The top of Teach me: how well he knows your voice, in one sentence, and
 * the posts he read from your accounts and site (each can be forgotten).
 */
function KnowsYouCard({
  confidence,
  own,
  onForgot,
  onError,
}: {
  confidence: VoiceConfidence;
  own: boolean;
  onForgot: () => void;
  onError: (message: string) => void;
}) {
  const sources = (Object.entries(confidence.pastPosts) as [PastSource, number][]).filter(([, n]) => n > 0);
  const [forgetting, setForgetting] = useState<PastSource | null>(null);
  async function forget(source: PastSource) {
    setForgetting(source);
    try {
      await api(`/api/creators/studio/past-work?source=${source}`, { method: "DELETE" });
      onForgot();
    } catch (cause) {
      onError((cause as Error).message);
    } finally {
      setForgetting(null);
    }
  }
  return (
    <section id="knows" className="cc-card col-span-full scroll-mt-24" aria-labelledby="vh-knows">
      <h2 id="vh-knows">{confidence.level === "knows" ? "I know your voice" : "How I'm learning"}</h2>
      <p key={confidence.line} className="cc-appear m-0">
        {confidence.line}
      </p>
      {own && sources.length > 0 && (
        <ul className="cc-rise m-0 grid list-none gap-1 p-0">
          {sources.map(([source, n]) => (
            <li key={source} className="flex flex-wrap items-center justify-between gap-2 fs-14">
              <span>
                {SOURCE_NAMES[source]}: read {n} {n === 1 ? "post" : "posts"} to learn your style, never the facts in them.
              </span>
              <Button variant="quiet" disabled={forgetting !== null} onClick={() => void forget(source)}>
                {forgetting === source ? "Forgetting…" : "Forget these"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One of the three ways to teach: a number, what to do, and a button that opens it in place. */
function TeachStep({
  n,
  title,
  hint,
  action,
  primary,
  open,
  onToggle,
}: {
  n: number;
  title: string;
  hint: string;
  action?: string;
  primary?: boolean;
  open?: boolean;
  onToggle?: () => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="cc-teach-num" aria-hidden="true">
        {n}
      </span>
      <span className="grid min-w-0 flex-1">
        <b className="text-[var(--ink)]">
          <span className="sr-only">Step {n}: </span>
          {title}
        </b>
        <small className="fs-13 text-[var(--ink-muted)]">{hint}</small>
      </span>
      {action && onToggle && (
        <Button variant={primary && !open ? "primary" : "secondary"} aria-expanded={open} onClick={onToggle} className="shrink-0">
          {open ? "Close" : action}
        </Button>
      )}
    </div>
  );
}

/** A row of What I've learned: its name and a count, unfolding to the full list in place. */
function LearnedRow({
  id,
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  meta?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div id={id} className="cc-learned-row scroll-mt-24">
      <button type="button" aria-expanded={open} onClick={onToggle} className="cc-learned-head">
        <span className="min-w-0 flex-1 text-left">{title}</span>
        {meta && <span className="fs-13 font-medium text-[var(--ink-muted)]">{meta}</span>}
        <span className={`inline-grid transition-transform duration-500 ${open ? "rotate-90" : ""}`} style={{ transitionTimingFunction: "var(--ease-move)" }}>
          <ChevronRightIcon className="h-4 w-4" />
        </span>
      </button>
      <Collapsible open={open}>
        <div className="cc-learned-body">{children}</div>
      </Collapsible>
    </div>
  );
}

/** What you told me (said or typed into Talk to me), newest first, each one forgettable. */
function SaidList({ said, onForget }: { said: SaidSample[]; onForget: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? said : said.slice(0, 6);
  return (
    <div className="cc-rise">
      {shown.map((s) => (
        <div key={s.id} className="cc-vrow cc-vrow-smp">
          <span className="cc-vsrc">{s.how === "said" ? "Said" : "Typed"}</span>
          <p title={s.text.length > 140 ? s.text : undefined}>{s.text.length > 140 ? `${s.text.slice(0, 137)}…` : s.text}</p>
          <button type="button" className="cc-b cc-b-ghost cc-b-sm" aria-label="Forget this" onClick={() => onForget(s.id)}>
            Forget
          </button>
        </div>
      ))}
      {said.length > 6 && (
        <button type="button" className="cc-b cc-b-ghost cc-b-sm mt-2" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${said.length}`}
        </button>
      )}
    </div>
  );
}

/**
 * Tones he tries, in plain words. Now and then he offers a post in another
 * tone; a yes makes it more likely, a pass puts it on hold for a few shoots.
 * ("Resting" in the code is "on hold" here.)
 */
const TONE_STATUS: Record<ToneView["status"], (t: ToneView) => string> = {
  new: () => "Not offered yet.",
  liked: (t) => `You said yes ${t.liked === 1 ? "once" : `${t.liked} times`}.`,
  resting: (t) => `You passed, so I'll wait ${t.restsFor === 1 ? "1 more shoot" : `${t.restsFor} more shoots`} before offering it again.`,
  retired: () => "You passed a few times, so I stopped offering it.",
  off: () => "You turned it off.",
  settled: () => "New drafts are written this way.",
};
const TONE_PILL: Record<ToneView["status"], [string, string]> = {
  new: ["New", ""],
  liked: ["Liked", "ok"],
  resting: ["On hold", "rest"],
  retired: ["Stopped", "out"],
  off: ["Off", "out"],
  settled: ["Yours", "ok"],
};

function ToneCard({ tones, onSet }: { tones: ToneView[]; onSet: (tone: string, action: "again" | "off") => void }) {
  const tried = tones.filter((t) => t.status !== "new");
  const untried = tones.filter((t) => t.status === "new");
  return (
    <section className="cc-card" aria-labelledby="vh-tones">
      <h2 id="vh-tones">Other tones I offer</h2>
      <p className="cc-hint m-0">
        Now and then I offer a post written another way. Say yes three times and it becomes how I write. Pass and I&apos;ll hold off for a
        while.
      </p>
      {/* Tones not offered yet are named on one line; only tones with a history get a row. */}
      <div className="cc-rise">
        {tried.map((t) => {
          const [pill, tone] = TONE_PILL[t.status];
          const again = t.status === "off" || t.status === "retired" || t.status === "resting";
          return (
            <div key={t.id} className="cc-vrow">
              <div>
                <b>{t.name}</b>
                <small>{TONE_STATUS[t.status](t)}</small>
              </div>
              <span className="flex items-center gap-1.5">
                <span className={`cc-vst${tone ? ` cc-vst-${tone}` : ""}`}>{pill}</span>
                {again ? (
                  <button type="button" className="cc-b cc-b-ghost cc-b-sm" onClick={() => onSet(t.id, "again")}>
                    Offer again
                  </button>
                ) : t.status !== "settled" ? (
                  <button type="button" className="cc-b cc-b-ghost cc-b-sm" onClick={() => onSet(t.id, "off")}>
                    Don&apos;t offer
                  </button>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
      {untried.length > 0 && (
        <p className="cc-hint m-0">
          {tried.length > 0 ? "Not offered yet" : "None offered yet. Ones I may try"}: {untried.map((t) => t.name).join(", ")}.
        </p>
      )}
    </section>
  );
}

/** Whether later shoots need fewer of the same corrections. For the founder only: testers don't get these numbers. */
function FeedbackStats({ metrics }: { metrics: CreatorMetrics }) {
  const t = metrics.totals;
  return (
    <details className="cc-card">
      <summary className="flex min-h-11 cursor-pointer items-center font-display fs-17 font-bold text-[var(--ink)] sm:min-h-0">
        How your feedback is adding up
      </summary>
      <div className="mt-3">
      <Hint>
        Whether later shoots need fewer of the same corrections. For everyone together, from the website to returning
        each week, see{" "}
        <Link href="/admin#usage" className="underline underline-offset-2">
          Usage on the admin board
        </Link>
        .
      </Hint>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-stone-500">Drafts approved</dt>
          <dd className="text-lg font-semibold">{t.approvals}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Approved as first written</dt>
          <dd className="text-lg font-semibold">{t.firstDraftApproved}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Feedback before approval (average)</dt>
          <dd className="text-lg font-semibold">{t.averageFeedbackToApproval ?? "–"}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Corrections</dt>
          <dd className="text-lg font-semibold">{t.corrections}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Repeated from an earlier shoot</dt>
          <dd className="text-lg font-semibold">{t.repeatedCorrections}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Flagged wrong or made up</dt>
          <dd className="text-lg font-semibold">{t.factFlags}</dd>
        </div>
      </dl>
      {metrics.shoots.length > 0 && (
        <div className="cc-rise mt-4 overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="text-xs text-stone-500">
            <tr>
              <th className="py-1 font-medium">Shoot (oldest first)</th>
              <th className="py-1 font-medium">Approved</th>
              <th className="py-1 font-medium">Corrections</th>
              <th className="py-1 font-medium">Repeated</th>
              <th className="py-1 font-medium">Wrong facts</th>
            </tr>
          </thead>
          <tbody>
            {metrics.shoots.map((w) => (
              <tr key={w.projectId} className="border-t border-stone-100">
                <td className="py-1.5">
                  <Link href={`/projects/${w.projectId}`} transitionTypes={FORWARD} className="underline">
                    {w.name}
                  </Link>
                </td>
                <td className="py-1.5">
                  {w.approvals.map((a) => `${a.kind} v${a.version}${a.edited ? " edited" : ""}`).join(", ") || "–"}
                </td>
                <td className="py-1.5">{w.corrections}</td>
                <td className="py-1.5">{w.repeatedCorrections}</td>
                <td className="py-1.5">{w.factFlags}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      </div>
    </details>
  );
}
