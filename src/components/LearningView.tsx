"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { CreatorMetrics } from "@/lib/learning";
import type { Creator, FeedbackEvent, Preference, PreferenceTarget } from "@/lib/types";
import { Badge, Button, Card, Hint, inputClass } from "./ui";
import { BACK, FORWARD } from "./PageMotion";
import { TeachVoice } from "./TeachVoice";
import type { ToneView } from "@/lib/tones";
import type { SaidSample } from "@/lib/types";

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

function PreferenceRow({ preference, onChange }: { preference: Preference; onChange: (body: Record<string, unknown> | null) => Promise<void> }) {
  const [text, setText] = useState(preference.text);
  const status =
    preference.status === "retired"
      ? { tone: "neutral" as const, label: "Not used" }
      : preference.status === "review"
        ? { tone: "ai" as const, label: "Check this: later notes disagreed" }
        : preference.origin === "explicit"
          ? { tone: "confirmed" as const, label: "You asked for this" }
          : { tone: "yours" as const, label: "Noticed from your notes" };
  return (
    <li className="rounded-lg border border-stone-200 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge tone={status.tone}>{status.label}</Badge>
        <select
          className="rounded-md border border-stone-300 bg-surface px-2 py-0.5 text-xs"
          aria-label="Which writing it applies to"
          value={preference.appliesTo}
          onChange={(event) => void onChange({ appliesTo: event.target.value })}
        >
          {Object.entries(TARGET_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <textarea className={`${inputClass} min-h-12`} aria-label="Preference" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex flex-wrap gap-2">
        {text.trim() !== preference.text && (
          <Button variant="primary" disabled={!text.trim()} onClick={() => void onChange({ text })}>
            Save correction
          </Button>
        )}
        {(preference.origin === "inferred" || preference.status === "review") && preference.status !== "retired" && (
          <Button onClick={() => void onChange({ confirm: true })}>Yes, remember this</Button>
        )}
        {preference.status === "retired" ? (
          <Button onClick={() => void onChange({ restore: true })}>Use it again</Button>
        ) : (
          <Button onClick={() => void onChange({ retire: true })}>Stop using it</Button>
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
      <details className="mt-2 text-xs text-stone-600">
        <summary className="cursor-pointer">Where this came from</summary>
        <ul className="mt-1 space-y-1">
          {preference.evidence.map((e, index) => (
            <li key={index}>
              {new Date(e.at).toLocaleDateString()} · {EVIDENCE_LABEL[e.type] ?? e.type}: {e.text}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

export function LearningView() {
  const creatorId = useSearchParams().get("creator") || "studio";
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (!data) return error ? <p role="alert">{error}</p> : <Hint>Loading…</Hint>;
  const active = data.preferences.filter((p) => p.status !== "retired");
  const retired = data.preferences.filter((p) => p.status === "retired");

  return (
    <div className="cc-loaded space-y-6">
      <header className="space-y-2">
        <Link href="/" transitionTypes={BACK} className="text-sm font-medium text-stone-600 hover:text-stone-900">
          ← Shoots
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">What it has learned</h1>
        {data.creator.id === "studio" && !data.creator.fictional ? (
          <p className="cc-rise text-stone-600">
            What it has picked up from your notes. It uses these on every new shoot.
          </p>
        ) : (
          <p className="cc-rise text-stone-600">
            For {data.creator.name}
            {data.creator.fictional ? " (fictional)" : ""}. Only this creator&apos;s feedback is here, and it is used only
            for this creator&apos;s shoots. Facts about a shoot stay on that shoot and are not listed here.
          </p>
        )}
      </header>

      {error && (
        <p role="alert" className="cc-rise rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {error}
        </p>
      )}

      <VoiceCard creatorId={creatorId} onChange={load} preferences={data.preferences} />

      <Card title="Preferences">
        {active.length === 0 ? (
          <Hint>
            Nothing yet. When you ask for a change on a post, choose “Remember for future shoots”. Things you ask for on more
            than one shoot show up here too.
          </Hint>
        ) : (
          <ul className="cc-rise space-y-3">
            {active.map((p) => (
              <PreferenceRow key={`${p.id}:${p.updatedAt}`} preference={p} onChange={(body) => change(p.id, body)} />
            ))}
          </ul>
        )}
        {retired.length > 0 && (
          <details className="cc-rise mt-4">
            <summary className="cursor-pointer text-sm font-medium text-stone-700">Not in use ({retired.length})</summary>
            <ul className="mt-3 space-y-3">
              {retired.map((p) => (
                <PreferenceRow key={`${p.id}:${p.updatedAt}`} preference={p} onChange={(body) => change(p.id, body)} />
              ))}
            </ul>
          </details>
        )}
      </Card>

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

/** How you sound: what you've taught him, and where each tone he offers stands. */
function VoiceCard({ creatorId, onChange, preferences }: { creatorId: string; onChange: () => Promise<void>; preferences: Preference[] }) {
  const [voice, setVoice] = useState<{ tones: ToneView[]; said: SaidSample[] } | null>(null);
  const url = `/api/creators/${encodeURIComponent(creatorId)}/voice`;
  const load = useCallback(async () => {
    setVoice(await api<{ tones: ToneView[]; said: SaidSample[] }>(url).catch(() => null));
  }, [url]);
  useEffect(() => {
    // Loading on mount is the point of this card, and again when a preference
    // changes (stopping or forgetting a settled tone's preference unsettles it).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, preferences]);
  if (!voice) return null;
  return (
    <Card title="Your voice" aside={<TeachVoice creatorId={creatorId} onTaught={() => void Promise.all([load(), onChange()])} />}>
      <h3 className="text-sm font-semibold text-stone-900">Tones</h3>
      <p className="mb-2 text-sm text-stone-600">He offers at most two a shoot. Not now rests one for a while; say yes on three shoots and it settles.</p>
      <ul className="cc-rise mb-4 divide-y divide-stone-200">
        {voice.tones.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-28 font-medium text-stone-900">{t.name}</span>
            <span className="flex-1 text-sm text-stone-600">{TONE_STATUS[t.status](t)}</span>
            {(t.status === "off" || t.status === "retired" || t.status === "resting") && (
              <Button onClick={() => void api<{ tones: ToneView[] }>(url, jsonRequest("PATCH", { tone: t.id, action: "again" })).then((r) => setVoice({ ...voice, tones: r.tones }))}>
                Suggest again
              </Button>
            )}
            {t.status !== "off" && t.status !== "settled" && (
              <Button variant="quiet" onClick={() => void api<{ tones: ToneView[] }>(url, jsonRequest("PATCH", { tone: t.id, action: "off" })).then((r) => setVoice({ ...voice, tones: r.tones }))}>
                Don&apos;t suggest
              </Button>
            )}
          </li>
        ))}
      </ul>
      <h3 className="text-sm font-semibold text-stone-900">What you&apos;ve told me</h3>
      {voice.said.length === 0 ? (
        <Hint>Nothing yet. Tap Teach me and talk about a shoot the way you would to a friend.</Hint>
      ) : (
        <ul className="cc-rise mt-2 space-y-2">
          {voice.said.map((s) => (
            <li key={s.id} className="flex items-start gap-3 rounded-lg border border-stone-200 p-3">
              <p className="flex-1 whitespace-pre-line text-sm text-stone-800">
                <span className="mr-1 text-xs text-stone-500">{s.how === "said" ? "You said" : "You typed"} · {new Date(s.at).toLocaleDateString()}</span>
                <br />
                {s.text}
              </p>
              <Button variant="quiet" onClick={() => void api(`${url}?said=${encodeURIComponent(s.id)}`, { method: "DELETE" }).then(load)}>
                Forget
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Whether later shoots need fewer of the same corrections. For the founder only: testers don't get these numbers. */
function FeedbackStats({ metrics }: { metrics: CreatorMetrics }) {
  const t = metrics.totals;
  return (
    <details className="glass rounded-2xl p-4 sm:p-5">
      <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-stone-900 sm:min-h-0">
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
