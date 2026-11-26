"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { CreatorMetrics } from "@/lib/learning";
import type { Creator, FeedbackEvent, Preference, PreferenceTarget } from "@/lib/types";
import { Badge, Button, Card, Hint, inputClass } from "./ui";
import { BACK, FORWARD } from "./PageMotion";

interface Reply {
  creator: Creator;
  preferences: Preference[];
  events: FeedbackEvent[];
  metrics: CreatorMetrics;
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
        ? { tone: "ai" as const, label: "Later feedback disagreed: review it" }
        : preference.origin === "explicit"
          ? { tone: "confirmed" as const, label: "You asked to remember this" }
          : { tone: "yours" as const, label: preference.strength === "tentative" ? "Tentative: inferred from your choices" : "Inferred from your choices" };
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
        <summary className="cursor-pointer">Why it exists ({preference.evidence.length})</summary>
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
  const t = data.metrics.totals;

  return (
    <div className="cc-loaded space-y-6">
      <header className="space-y-2">
        <Link href="/" transitionTypes={BACK} className="text-sm font-medium text-stone-600 hover:text-stone-900">
          ← All projects
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">What it has learned</h1>
        {data.creator.id === "studio" && !data.creator.fictional ? (
          <p className="cc-rise text-stone-600">
            What the companion has picked up from your feedback, used for your future shoots. Facts about one shoot
            stay on that shoot and are not listed here.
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

      <Card title="Preferences" aside={<Badge tone="neutral">{active.length} in use</Badge>}>
        {active.length === 0 ? (
          <Hint>
            Nothing yet. When you give feedback on a draft, choose “Remember for future shoots”. Instructions you repeat on
            different shoots also show up here as tentative, for you to confirm or forget.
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

      <details className="glass rounded-2xl p-4 sm:p-5">
        <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-stone-900 sm:min-h-0">
          How your feedback is adding up
        </summary>
        <div className="mt-3">
        <Hint>
          Saving feedback is not the same as improving. These counts show whether later shoots need fewer of the same
          corrections. With fictional creators or a single person judging, treat them as provisional.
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
        {data.metrics.shoots.length > 0 && (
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
              {data.metrics.shoots.map((w) => (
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
    </div>
  );
}
