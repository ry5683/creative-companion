"use client";

import { useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { activeMarks, listComponents } from "@/lib/components";
import { suggestScope, targetFrom } from "@/lib/scope";
import type { DraftKind, FeedbackScope, Preference, PreferenceTarget, Project } from "@/lib/types";
import { Button, GrowingTextarea, inputClass } from "./ui";
import { VoiceNote } from "./VoiceNote";
import type { WorkspaceActions } from "./Workspace";

/**
 * Yes or no on each part of a draft, a place to say what should change, and
 * a choice of where that lesson belongs. Nothing is learned from silence.
 */

const SCOPES: { value: FeedbackScope; label: string }[] = [
  { value: "draft", label: "Only this draft" },
  { value: "project", label: "Everything for this shoot" },
  { value: "creator", label: "Remember for future shoots" },
  { value: "fact", label: "A fact about this shoot" },
];

const TARGETS: { value: PreferenceTarget; label: string }[] = [
  { value: "all", label: "all writing" },
  { value: "narrative", label: "narratives" },
  { value: "carousel", label: "Instagram captions" },
  { value: "blog", label: "blog posts" },
  { value: "reel", label: "TikTok Reel scripts" },
];

const CHOSEN_KEEP = "border-emerald-700! bg-emerald-50! text-emerald-900!";
const CHOSEN_CHANGE = "border-amber-600! bg-amber-50! text-amber-900!";

const QUICK = ["Too polished", "Too long", "Too sentimental", "Not how I talk"];

const KIND_NAME: Record<DraftKind, string> = { narrative: "story", carousel: "social post", blog: "blog post", reel: "reel script" };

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

/**
 * The creator picks where a note belongs. Switching a one-off fix to "every
 * shoot" also widens it from the draft it was said on to the writing its
 * words name (all writing unless they name one), as if guessed that way.
 */
function withScope(lesson: Lesson, scope: FeedbackScope): Lesson {
  const widen = scope === "creator" && lesson.scope !== "creator";
  return { ...lesson, scope, chosen: true, ...(widen ? { appliesTo: targetFrom(lesson.text) } : {}) };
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
      <GrowingTextarea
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
            className="min-h-11 rounded-md border border-stone-300 px-3 text-sm text-stone-700 hover:bg-stone-100 sm:min-h-8 sm:text-xs"
            onClick={() => onChange(withText(lesson, lesson.text ? `${lesson.text.replace(/\.?\s*$/, ".")} ${quick}.` : `${quick}.`, kind))}
          >
            {quick}
          </button>
        ))}
        <label className="flex min-h-11 items-center gap-1.5 rounded-md border border-stone-300 px-3 text-sm text-stone-700 sm:min-h-8 sm:text-xs">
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
        <div className="cc-rise flex flex-wrap items-center gap-2 text-sm text-stone-700">
          <span>This applies to:</span>
          <select
            className="min-h-11 rounded-lg border border-[var(--field-edge)] bg-surface px-2 text-sm sm:min-h-8"
            aria-label="Where this applies"
            value={lesson.scope}
            onChange={(event) => onChange(withScope(lesson, event.target.value as FeedbackScope))}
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
                className="min-h-11 rounded-lg border border-[var(--field-edge)] bg-surface px-2 text-sm sm:min-h-8"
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
          className="cc-rise mt-0.5 min-h-8 text-sm font-medium text-stone-600 underline hover:text-stone-900 sm:min-h-0 sm:text-xs"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

export function FeedbackPanel({
  project,
  actions,
  kind,
  open: openProp,
  onOpenChange,
}: {
  project: Project;
  actions: WorkspaceActions;
  kind: DraftKind;
  /** When given, the panel is opened and closed from outside (by a No button). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const draft = project[kind];
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [lesson, setLesson] = useState<Lesson>(emptyLesson(kind));
  const [comment, setComment] = useState<Lesson>(emptyLesson(kind));
  const [notice, setNotice] = useState<string | null>(null);
  const [openChosen, setOpen] = useState<boolean | null>(null);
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
  const busy = actions.busy !== null;
  // Folded away until wanted, but open while there is something waiting to be revised.
  const controlled = onOpenChange !== undefined;
  const open = controlled ? !!openProp : (openChosen ?? canRevise);
  const close = () => (controlled ? onOpenChange(false) : setOpen(false));

  if (!open && controlled) return null;
  if (!open) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-200 pt-4">
        <span className="text-sm text-stone-600">Want something changed?</span>
        <Button onClick={() => setOpen(true)} aria-expanded={false}>
          Suggest changes
        </Button>
      </div>
    );
  }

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
          ? `You have asked for this on another shoot too, so it is now a tentative preference: “${learned.text}”. Confirm or forget it on the Teach me page.`
          : learned.conflictsWith?.length
            ? `Remembered: “${learned.text}”. It disagrees with an earlier habit, so I'll follow this one for now. Pick which wins on the Teach me page.`
            : `Remembered for future shoots: “${learned.text}”.`
        : null,
    );
  }

  const lessonBody = (l: Lesson) =>
    l.text.trim()
      ? { text: l.text, scope: l.scope, appliesTo: l.scope === "creator" ? l.appliesTo : undefined, source: l.source, reason: l.facts ? "facts" : undefined }
      : { reason: l.facts ? "facts" : undefined };

  return (
    <div className="glass-inner mt-4 rounded-2xl p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-stone-900">What should change?</h3>
        <Button variant="quiet" aria-expanded onClick={close}>
          Close
        </Button>
      </div>
      <p className="text-sm text-stone-600">
        Mark each part to keep or change, then rewrite. Parts you keep stay word for word. Saying why helps it learn,
        but is optional.
      </p>

      <ul className="mt-3 space-y-2">
        {parts.map((part) => {
          const mark = marks[part.id];
          return (
            <li key={part.id} className="rounded-lg border border-stone-200 bg-surface p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-stone-500">{part.label}</p>
                  <PartText text={part.text} />
                  {mark?.verdict === "rejected" && mark.note && <p className="mt-1 text-xs text-red-800">You said: {mark.note}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label={part.label}>
                  <Button
                    className={mark?.verdict === "approved" ? CHOSEN_KEEP : ""}
                    disabled={busy}
                    aria-pressed={mark?.verdict === "approved"}
                    aria-label={`Keep ${part.label}`}
                    onClick={() => mark?.verdict !== "approved" && send({ component: part.id, verdict: "approve" })}
                  >
                    {mark?.verdict === "approved" ? "✓ Keep" : "Keep"}
                  </Button>
                  <Button
                    className={mark?.verdict === "rejected" ? CHOSEN_CHANGE : ""}
                    disabled={busy}
                    aria-pressed={mark?.verdict === "rejected"}
                    aria-label={`Change ${part.label}`}
                    onClick={() => {
                      setRejecting(part.id);
                      setLesson(emptyLesson(kind));
                    }}
                  >
                    {mark?.verdict === "rejected" ? "✓ Change" : "Change"}
                  </Button>
                </div>
              </div>
              {rejecting === part.id && (
                <div className="cc-rise mt-3 border-t border-stone-200 pt-3">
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
                      {lesson.text.trim() ? "Save" : "Change it, no reason"}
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
          placeholder="For example: “Make this one more playful”, “That’s Sam’s sister”, or “Remember: I never use exclamation marks”."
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
        <p role="status" className="cc-rise mt-3 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900">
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
            ? "Rewriting…"
            : rejected.length > 0
              ? `Rewrite ${rejected.length === 1 ? "the part" : `the ${rejected.length} parts`} marked change`
              : "Rewrite with your instructions"}
        </Button>
        {!canRevise && <span className="text-sm text-stone-500">Mark a part to change, or say what should change, first.</span>}
      </div>

      {(used.length > 0 || local.length > 0) && (
        <details className="cc-rise mt-4 text-sm text-stone-700">
          <summary className="cursor-pointer font-medium">What guided this version</summary>
          {used.length > 0 && (
            <ul className="cc-rise mt-2 space-y-1.5">
              {used.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {p.text}{" "}
                    <span className="text-xs text-stone-500">
                      ({p.origin === "explicit" ? "you asked to remember this" : `${p.strength}, inferred from repeated choices`})
                    </span>
                  </span>
                  <Button
                    variant="quiet"
                    disabled={busy}
                    onClick={() => send({ contradict: p.id })}
                  >
                    Does not fit this shoot
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {local.length > 0 && (
            <ul className="cc-rise mt-2 list-disc space-y-1 pl-5">
              {local.map((i) => (
                <li key={i.id}>
                  {i.text} <span className="text-xs text-stone-500">({i.scope === "project" ? "this shoot" : "this draft"})</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </div>
  );
}
