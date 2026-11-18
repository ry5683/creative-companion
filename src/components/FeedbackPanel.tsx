"use client";

import { useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { activeMarks, listComponents } from "@/lib/components";
import { suggestScope } from "@/lib/scope";
import type { DraftKind, FeedbackScope, Preference, PreferenceTarget, Project } from "@/lib/types";
import { Badge, Button, inputClass } from "./ui";
import { VoiceNote } from "./VoiceNote";
import type { WorkspaceActions } from "./Workspace";

/**
 * Yes or no on each part of a draft, a place to say what should change, and
 * a choice of where that lesson belongs. Nothing is learned from silence.
 */

const SCOPES: { value: FeedbackScope; label: string }[] = [
  { value: "draft", label: "Only this draft" },
  { value: "project", label: "Everything for this wedding" },
  { value: "creator", label: "Remember for future weddings" },
  { value: "fact", label: "A fact about this wedding" },
];

const TARGETS: { value: PreferenceTarget; label: string }[] = [
  { value: "all", label: "all writing" },
  { value: "narrative", label: "narratives" },
  { value: "carousel", label: "Instagram captions" },
  { value: "blog", label: "blog posts" },
];

const QUICK = ["Too polished", "Too long", "Too sentimental", "Not how we talk"];

const KIND_NAME: Record<DraftKind, string> = { narrative: "narrative", carousel: "carousel", blog: "blog post" };

interface Lesson {
  text: string;
  scope: FeedbackScope;
  appliesTo: PreferenceTarget;
  /** True once the creator picked a scope themselves; stops the guess from changing it. */
  chosen: boolean;
  source: "manual" | "voice";
  facts: boolean;
}

const emptyLesson = (kind: DraftKind): Lesson => ({ text: "", scope: "draft", appliesTo: kind, chosen: false, source: "manual", facts: false });

function withText(lesson: Lesson, text: string, kind: DraftKind): Lesson {
  if (lesson.chosen) return { ...lesson, text };
  const guess = suggestScope(text, kind);
  return { ...lesson, text, scope: guess.scope, appliesTo: guess.appliesTo };
}

function LessonEditor({
  lesson,
  kind,
  projectId,
  actions,
  onChange,
  placeholder,
}: {
  lesson: Lesson;
  kind: DraftKind;
  projectId: string;
  actions: WorkspaceActions;
  onChange: (lesson: Lesson) => void;
  placeholder: string;
}) {
  return (
    <div className="space-y-2">
      <textarea
        className={`${inputClass} min-h-14`}
        aria-label="What should change"
        placeholder={placeholder}
        value={lesson.text}
        maxLength={1000}
        onChange={(event) => onChange(withText(lesson, event.target.value, kind))}
      />
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((quick) => (
          <button
            key={quick}
            type="button"
            className="rounded-full border border-stone-300 px-2.5 py-0.5 text-xs text-stone-700 hover:bg-stone-100"
            onClick={() => onChange(withText(lesson, lesson.text ? `${lesson.text.replace(/\.?\s*$/, ".")} ${quick}.` : `${quick}.`, kind))}
          >
            {quick}
          </button>
        ))}
        <label className="flex items-center gap-1 rounded-full border border-stone-300 px-2.5 py-0.5 text-xs text-stone-700">
          <input type="checkbox" checked={lesson.facts} onChange={(event) => onChange({ ...lesson, facts: event.target.checked })} />
          Something is wrong or made up
        </label>
      </div>
      <VoiceNote
        projectId={projectId}
        provider={actions.transcription}
        disabled={actions.busy !== null}
        cues={[]}
        intro="Say what should change, as you would to a second shooter."
        onSave={async (text) => onChange({ ...withText(lesson, text, kind), source: "voice" })}
      />
      {lesson.text.trim() && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-stone-700">
          <span>This applies to:</span>
          <select
            className="rounded-md border border-stone-300 bg-white px-2 py-1 text-sm"
            aria-label="Where this applies"
            value={lesson.scope}
            onChange={(event) => onChange({ ...lesson, scope: event.target.value as FeedbackScope, chosen: true })}
          >
            {SCOPES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          {lesson.scope === "creator" && (
            <>
              <span>for</span>
              <select
                className="rounded-md border border-stone-300 bg-white px-2 py-1 text-sm"
                aria-label="Which writing"
                value={lesson.appliesTo}
                onChange={(event) => onChange({ ...lesson, appliesTo: event.target.value as PreferenceTarget, chosen: true })}
              >
                {TARGETS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </>
          )}
          {!lesson.chosen && <span className="text-xs text-stone-500">(a guess; change it if it is wrong)</span>}
        </div>
      )}
    </div>
  );
}

/** A part of the draft, shortened to two lines until the creator opens it. */
function PartText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 160 || text.includes("\n");
  return (
    <div>
      <p className={`${open || !long ? "" : "line-clamp-2"} whitespace-pre-line text-sm text-stone-800`}>{text || "(empty)"}</p>
      {long && (
        <button
          type="button"
          className="mt-0.5 text-xs font-medium text-stone-600 underline hover:text-stone-900"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

export function FeedbackPanel({ project, actions, kind }: { project: Project; actions: WorkspaceActions; kind: DraftKind }) {
  const draft = project[kind];
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [lesson, setLesson] = useState<Lesson>(emptyLesson(kind));
  const [comment, setComment] = useState<Lesson>(emptyLesson(kind));
  const [notice, setNotice] = useState<string | null>(null);
  if (!draft) return null;

  const parts = listComponents(project, kind);
  const marks = activeMarks(project, kind);
  const rejected = parts.filter((p) => marks[p.id]?.verdict === "rejected");
  const pendingDraftInstructions = (project.instructions ?? []).filter((i) => i.scope === "draft" && i.kind === kind && !i.usedAt);
  const canRevise = rejected.length > 0 || pendingDraftInstructions.length > 0;
  const used = (draft.usedPreferences ?? [])
    .map((id) => actions.preferences.find((p) => p.id === id))
    .filter((p): p is Preference => !!p && !(project.excludedPreferences ?? []).includes(p.id));
  const local = (project.instructions ?? []).filter((i) => i.scope === "project" || i.kind === kind);
  const labels = new Map(parts.map((p) => [p.id, p.label.toLowerCase()]));
  // "edit" mode: which parts the editor changed for each preference.
  const changedFor = (preferenceId: string) =>
    Object.entries(draft.edit?.applied ?? {})
      .filter(([, ids]) => ids.includes(preferenceId))
      .map(([part]) => labels.get(part) ?? part);
  const edit = draft.edit;
  const busy = actions.busy !== null;

  async function send(body: Record<string, unknown>) {
    let taught: Preference | null = null;
    await actions.run(`feedback:${kind}`, async () => {
      const result = await api<{ project: Project; preference: Preference | null }>(
        `/api/projects/${project.id}/feedback`,
        jsonRequest("POST", { kind, ...body }),
      );
      taught = result.preference;
      return result;
    });
    await actions.refreshLearning();
    const learned = taught as Preference | null;
    setNotice(
      learned
        ? learned.origin === "inferred"
          ? `You have asked for this on another wedding too, so it is now a tentative preference: “${learned.text}”. Confirm or forget it on the learning page.`
          : `Remembered for future weddings: “${learned.text}”.`
        : null,
    );
  }

  const lessonBody = (l: Lesson) =>
    l.text.trim()
      ? { text: l.text, scope: l.scope, appliesTo: l.scope === "creator" ? l.appliesTo : undefined, source: l.source, reason: l.facts ? "facts" : undefined }
      : { reason: l.facts ? "facts" : undefined };

  return (
    <div className="mt-5 rounded-lg border border-stone-200 bg-stone-50 p-4">
      <h3 className="text-sm font-semibold text-stone-900">What works? (version {draft.version ?? 1})</h3>
      <p className="mt-1 text-xs text-stone-600">
        Say yes or no to each part. Parts you approve are kept word for word when the rest is revised. A plain no is fine;
        a reason helps it learn.
      </p>

      <ul className="mt-3 space-y-2">
        {parts.map((part) => {
          const mark = marks[part.id];
          return (
            <li key={part.id} className="rounded-md border border-stone-200 bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-stone-500">{part.label}</p>
                  <PartText text={part.text} />
                  {mark?.verdict === "rejected" && mark.note && <p className="mt-1 text-xs text-red-800">You said: {mark.note}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {mark?.verdict === "approved" && <Badge tone="confirmed">Keep</Badge>}
                  {mark?.verdict === "rejected" && <Badge tone="ai">Change</Badge>}
                  <Button
                    disabled={busy || mark?.verdict === "approved"}
                    aria-label={`Yes to ${part.label}`}
                    onClick={() => send({ component: part.id, verdict: "approve" })}
                  >
                    Yes
                  </Button>
                  <Button
                    disabled={busy}
                    aria-label={`No to ${part.label}`}
                    onClick={() => {
                      setRejecting(part.id);
                      setLesson(emptyLesson(kind));
                    }}
                  >
                    No
                  </Button>
                </div>
              </div>
              {rejecting === part.id && (
                <div className="mt-3 border-t border-stone-200 pt-3">
                  <LessonEditor
                    lesson={lesson}
                    kind={kind}
                    projectId={project.id}
                    actions={actions}
                    onChange={setLesson}
                    placeholder="Optional: what should change? For example: keep the facts, make it plainer."
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={async () => {
                        await send({ component: part.id, verdict: "reject", ...lessonBody(lesson) });
                        setRejecting(null);
                      }}
                    >
                      {lesson.text.trim() ? "Save" : "Just no"}
                    </Button>
                    <Button variant="quiet" onClick={() => setRejecting(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4">
        <p className="mb-1 text-sm font-medium text-stone-800">Anything else about this {KIND_NAME[kind]}?</p>
        <LessonEditor
          lesson={comment}
          kind={kind}
          projectId={project.id}
          actions={actions}
          onChange={setComment}
          placeholder="For example: “Make this one more playful”, “That’s the bride’s sister”, or “Remember: we never use exclamation marks”."
        />
        <div className="mt-2">
          <Button
            disabled={busy || !comment.text.trim()}
            onClick={async () => {
              await send({ component: "whole", verdict: "comment", ...lessonBody(comment) });
              setComment(emptyLesson(kind));
            }}
          >
            Save
          </Button>
        </div>
      </div>

      {notice && (
        <p role="status" className="mt-3 rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          {notice}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={busy || !canRevise}
          onClick={() =>
            actions.run(`revise:${kind}`, () =>
              api<{ project: Project }>(`/api/projects/${project.id}/revise`, jsonRequest("POST", { kind })),
            )
          }
        >
          {actions.busy === `revise:${kind}`
            ? "Revising…"
            : rejected.length > 0
              ? `Revise ${rejected.length === 1 ? "the part" : `the ${rejected.length} parts`} marked no`
              : "Revise with your instructions"}
        </Button>
        {!canRevise && <span className="text-xs text-stone-500">Say no to a part, or say what should change, to revise.</span>}
      </div>

      {(used.length > 0 || local.length > 0 || edit) && (
        <details className="mt-4 text-sm text-stone-700">
          <summary className="cursor-pointer font-medium">What guided this version</summary>
          {edit && (
            <p className="mt-2 text-xs text-stone-600">
              {edit.failed
                ? "The editor could not check this draft, so it is exactly as first written."
                : `Written without your preferences, then an editor checked it against ${draft.considered?.length ?? 0} of them and changed ${
                    edit.changed.length === 1 ? "1 part" : `${edit.changed.length} parts`
                  }.`}
              {edit.rejected.length > 0 &&
                ` ${edit.rejected.length === 1 ? "One edit was" : `${edit.rejected.length} edits were`} thrown away because ${
                  edit.rejected.length === 1 ? "it" : "they"
                } added words that are not in your notes or the draft.`}
            </p>
          )}
          {used.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {used.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {p.text}{" "}
                    <span className="text-xs text-stone-500">
                      ({p.origin === "explicit" ? "you asked to remember this" : `${p.strength}, inferred from repeated choices`})
                      {edit && changedFor(p.id).length > 0 && ` · changed: ${changedFor(p.id).join(", ")}`}
                    </span>
                  </span>
                  <Button
                    variant="quiet"
                    disabled={busy}
                    onClick={() => send({ contradict: p.id })}
                  >
                    Does not fit this wedding
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {local.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {local.map((i) => (
                <li key={i.id}>
                  {i.text} <span className="text-xs text-stone-500">({i.scope === "project" ? "this wedding" : "this draft"})</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </div>
  );
}
