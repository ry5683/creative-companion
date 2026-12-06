"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { CreatorMetrics } from "@/lib/learning";
import type { BrandVoice, Creator, FeedbackEvent, Preference, PreferenceTarget, ProjectSummary } from "@/lib/types";
import { companionName, useLook } from "@/lib/look";
import { approvedWhen } from "./ApprovedView";
import { Button, Hint, inputClass } from "./ui";
import { BACK, FORWARD } from "./PageMotion";
import { TeachVoice } from "./TeachVoice";
import type { ToneView } from "@/lib/tones";
import type { SaidSample } from "@/lib/types";

/**
 * The "What I've learned" page: the habits the companion follows (each can be
 * corrected, confirmed, retired or forgotten), how you sound, the tones he suggests, what you
 * told him, recent feedback, and, for the founder only, feedback numbers.
 */

interface Reply {
  creator: Creator;
  preferences: Preference[];
  events: FeedbackEvent[];
  /** Only for the founder; testers get null. */
  metrics: CreatorMetrics | null;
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

/** Where a habit stands, as the prototype's pill and line under it. */
function habitState(p: Preference): { pill: string; tone: string; why: string } {
  if (p.status === "retired") return { pill: "", tone: "", why: "Turned off. I won't do this." };
  if (p.status === "review") return { pill: "Check this", tone: "rest", why: "Later notes disagreed with this." };
  if (p.origin === "explicit") return { pill: "Settled", tone: "ok", why: "You told me." };
  if (p.strength === "tentative") return { pill: "Trying", tone: "", why: "Trying this out. Noticed from your notes." };
  return { pill: "Settled", tone: "ok", why: "Noticed on more than one shoot." };
}

/** One habit: what it is, where it stands, Undo, and Edit for the wording, where it applies and where it came from. */
function HabitRow({ preference, onChange }: { preference: Preference; onChange: (body: Record<string, unknown> | null) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(preference.text);
  const off = preference.status === "retired";
  const state = habitState(preference);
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
      {editing && (
        <div className="cc-rise col-span-full grid gap-2">
          <textarea className={`${inputClass} min-h-12`} aria-label="Habit" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
          <label className="flex flex-wrap items-center gap-2 text-sm text-[var(--ink-muted)]">
            Applies to
            <select
              className="rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--surface-color)] px-2 py-1 text-sm text-[var(--ink)]"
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
          <div className="flex flex-wrap gap-2">
            {text.trim() !== preference.text && (
              <Button variant="primary" disabled={!text.trim()} onClick={() => void onChange({ text })}>
                Save
              </Button>
            )}
            {(preference.origin === "inferred" || preference.status === "review") && !off && (
              <Button onClick={() => void onChange({ confirm: true })}>Yes, remember this</Button>
            )}
            <Button
              variant="quiet"
              onClick={() => {
                if (window.confirm("Forget this completely? The feedback that taught it is erased too.")) void onChange(null);
              }}
            >
              Forget
            </Button>
          </div>
          {preference.evidence.length > 0 && (
            <details className="text-[13px] text-[var(--ink-muted)]">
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

export function LearningView() {
  const creatorId = useSearchParams().get("creator") || "studio";
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceKey, setVoiceKey] = useState(0);
  const [shoots, setShoots] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((r) => setShoots(new Map(r.projects.map((p) => [p.id, p.name]))))
      .catch(() => undefined);
  }, []);
  const look = useLook();
  const name = companionName(look);

  const load = useCallback(async () => {
    try {
      setData(await api<Reply>(`/api/creators/${encodeURIComponent(creatorId)}/learning`));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }, [creatorId]);

  useEffect(() => {
    // Loading on mount is the point of this page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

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

  const head = (
    <div className="cc-rhead">
      <div className="min-w-0">
        <Link href="/settings" transitionTypes={BACK} className="cc-back">
          ← Settings
        </Link>
        <h1 className="cc-h mb-1">What I&apos;ve learned</h1>
        {data && (data.creator.id !== "studio" || data.creator.fictional) ? (
          <p className="cc-sub">
            For {data.creator.name}
            {data.creator.fictional ? " (fictional)" : ""}. Only this creator&apos;s feedback is here, and it is used only for this
            creator&apos;s shoots.
          </p>
        ) : (
          <p className="cc-sub">
            How {name === "Your companion" ? "your companion" : name} writes like you. It only changes the words, never how hard he
            works. Everything here is yours to change.
          </p>
        )}
      </div>
      <TeachVoice
        creatorId={creatorId}
        label="Teach me your voice"
        variant="primary"
        size="lg"
        onTaught={() => {
          setVoiceKey((k) => k + 1);
          void load();
        }}
      />
    </div>
  );

  if (!data)
    return (
      <div className="grid gap-[22px]">
        {head}
        {error ? <p role="alert">{error}</p> : <Hint>Loading…</Hint>}
      </div>
    );
  const habits = [...data.preferences].sort((a, b) => Number(a.status === "retired") - Number(b.status === "retired"));
  const log = [...data.events]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((e) => ({ at: e.at, id: e.id, text: lately(e, shoots.get(e.projectId)) }))
    .filter((e): e is { at: string; id: string; text: string } => e.text !== null)
    .slice(0, 8);

  return (
    <div className="cc-loaded grid gap-[22px]">
      {head}
      {error && (
        <p role="alert" className="cc-rise rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {error}
        </p>
      )}
      <div className="cc-hgrid">
        <HowYouSound creatorId={creatorId} />
        <section className="cc-card" aria-labelledby="vh2">
          <h2 id="vh2">Habits I follow</h2>
          {habits.length === 0 ? (
            <p className="cc-hint m-0">
              No habits yet. They show up as you edit drafts, or when you choose “Remember for future shoots” on a change.
            </p>
          ) : (
            <div className="cc-rise">
              {habits.map((p) => (
                <HabitRow key={`${p.id}:${p.updatedAt}`} preference={p} onChange={(body) => change(p.id, body)} />
              ))}
            </div>
          )}
          <p className="cc-hint m-0">
            Habits I notice are tried out before they settle. Tell me straight out (“never use exclamation marks”) and it settles
            right away.
          </p>
        </section>
        <VoiceCards key={voiceKey} creatorId={creatorId} preferences={data.preferences} />
        <section className="cc-card col-span-full" aria-labelledby="vh5">
          <h2 id="vh5">Lately</h2>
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
      </div>
      {data.metrics && <FeedbackStats metrics={data.metrics} />}
    </div>
  );
}

const TONE_STATUS: Record<ToneView["status"], (t: ToneView) => string> = {
  new: () => "Not tried yet",
  liked: (t) => `You liked it ${t.liked === 1 ? "once" : `${t.liked} times`}`,
  resting: (t) => `Resting for ${t.restsFor === 1 ? "1 more shoot" : `${t.restsFor} more shoots`}`,
  retired: () => "Not for you (it may come back if your own edits lean that way)",
  off: () => "Never suggested",
  settled: () => "Settled: new drafts are written this way",
};
const TONE_PILL: Record<ToneView["status"], [string, string]> = {
  new: ["New", ""],
  liked: ["Liked", "ok"],
  resting: ["Resting", "rest"],
  retired: ["Not for you", "out"],
  off: ["Off", "out"],
  settled: ["Settled", "ok"],
};

/** How you sound: the brand voice written from your samples, edited on the Brand voice page. */
function HowYouSound({ creatorId }: { creatorId: string }) {
  const [voice, setVoice] = useState<BrandVoice | null | "none">(null);
  useEffect(() => {
    let live = true;
    api<{ voice: BrandVoice }>(`/api/studio?creator=${encodeURIComponent(creatorId)}`)
      .then((r) => live && setVoice(r.voice))
      .catch(() => live && setVoice("none"));
    return () => {
      live = false;
    };
  }, [creatorId]);
  const profile = voice && voice !== "none" && voice.approved ? voice.profile : null;
  const rows = profile
    ? ([
        ["Tone", profile.tone],
        ["Words", profile.vocabulary],
        ["Sentences", profile.sentences],
        ["Stories", profile.storytelling],
        ["Stays away from", profile.avoid],
      ] as const).filter(([, v]) => v.trim())
    : [];
  const samples = voice && voice !== "none" ? voice.samples.length : 0;
  const studio = `/studio?creator=${encodeURIComponent(creatorId)}`;
  return (
    <section className="cc-card" aria-labelledby="vh1">
      <h2 id="vh1" className="!justify-between">
        How you sound
        {samples > 0 && <span className="cc-mono !text-[11px] !no-underline">{samples} {samples === 1 ? "sample" : "samples"}</span>}
      </h2>
      {voice === null ? (
        <p className="cc-hint m-0">Loading…</p>
      ) : rows.length > 0 ? (
        <div className="cc-vtr">
          {rows.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <b>{value.split("\n")[0].slice(0, 160)}</b>
            </div>
          ))}
        </div>
      ) : (
        <p className="cc-hint m-0">
          {voice !== "none" && voice.profile && !voice.approved
            ? "Your brand voice is written but not turned on yet."
            : "Nothing yet. Talk to me for a minute, or share a few posts you're proud of."}
        </p>
      )}
      <p className="cc-hint m-0">
        From the posts you shared. More samples make this sharper.{" "}
        <Link href={studio} transitionTypes={FORWARD} className="underline underline-offset-2 hover:text-[var(--ink)]">
          {rows.length > 0 ? "Edit your brand voice" : "Share a few posts"}
        </Link>
      </p>
    </section>
  );
}

/** Tones I suggest, and What you've told me. */
function VoiceCards({ creatorId, preferences }: { creatorId: string; preferences: Preference[] }) {
  const [voice, setVoice] = useState<{ tones: ToneView[]; said: SaidSample[] } | null>(null);
  const url = `/api/creators/${encodeURIComponent(creatorId)}/voice`;
  const load = useCallback(async () => {
    setVoice(await api<{ tones: ToneView[]; said: SaidSample[] }>(url).catch(() => null));
  }, [url]);
  useEffect(() => {
    // Loading on mount is the point of these cards, and again when a preference
    // changes (stopping or forgetting a settled tone's preference unsettles it).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, preferences]);
  if (!voice) return null;
  const setTone = (tone: string, action: "again" | "off") =>
    void api<{ tones: ToneView[] }>(url, jsonRequest("PATCH", { tone, action })).then((r) => setVoice({ ...voice, tones: r.tones }));
  return (
    <>
      <section className="cc-card" aria-labelledby="vh3">
        <h2 id="vh3">Tones I suggest</h2>
        <div className="cc-rise">
          {voice.tones.map((t) => {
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
                    <button type="button" className="cc-b cc-b-ghost cc-b-sm" onClick={() => setTone(t.id, "again")}>
                      Suggest again
                    </button>
                  ) : t.status !== "settled" ? (
                    <button type="button" className="cc-b cc-b-ghost cc-b-sm" onClick={() => setTone(t.id, "off")}>
                      Don&apos;t suggest
                    </button>
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
        <p className="cc-hint m-0">
          He offers at most two a shoot. Pass on a tone and it rests for a while; say yes on three shoots and it settles.
        </p>
      </section>
      <section className="cc-card" aria-labelledby="vh4">
        <h2 id="vh4">What you&apos;ve told me</h2>
        {voice.said.length === 0 ? (
          <p className="cc-hint m-0">Nothing yet. Tap Teach me your voice and talk about a shoot the way you would to a friend.</p>
        ) : (
          <div className="cc-rise">
            {voice.said.slice(0, 6).map((s) => (
              <div key={s.id} className="cc-vrow cc-vrow-smp">
                <span className="cc-vsrc">{s.how === "said" ? "Said" : "Typed"}</span>
                <p title={s.text.length > 140 ? s.text : undefined}>{s.text.length > 140 ? `${s.text.slice(0, 137)}…` : s.text}</p>
                <button
                  type="button"
                  className="cc-b cc-b-ghost cc-b-sm"
                  aria-label="Forget this"
                  onClick={() => void api(`${url}?said=${encodeURIComponent(s.id)}`, { method: "DELETE" }).then(load)}
                >
                  Forget
                </button>
              </div>
            ))}
            {voice.said.length > 6 && <p className="cc-hint m-0 pt-2">And {voice.said.length - 6} more.</p>}
          </div>
        )}
      </section>
    </>
  );
}

/** Whether later shoots need fewer of the same corrections. For the founder only: testers don't get these numbers. */
function FeedbackStats({ metrics }: { metrics: CreatorMetrics }) {
  const t = metrics.totals;
  return (
    <details className="cc-card">
      <summary className="flex min-h-11 cursor-pointer items-center font-display text-[17px] font-bold text-[var(--ink)] sm:min-h-0">
        How your feedback is adding up
      </summary>
      <div className="mt-3">
      <Hint>
        Whether later shoots need fewer of the same corrections.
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
