"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { api, copyText, downloadText, jsonRequest, resizeImage } from "@/lib/client";
import { verdicts, type GroupVerdict } from "@/lib/components";
import { approvedCount, blogToMarkdown, buildExportMarkdown, carouselToText, isStale, reelToText } from "@/lib/drafts";
import { minutesBetween } from "@/lib/recording";
import type { DraftKind, NoteTranscription, Project, ReelContent, ReelShot } from "@/lib/types";
import { findUnconfirmedInProject, type Flag } from "@/lib/verify";
import type { WorkspaceActions } from "./Workspace";
import { FeedbackPanel } from "./FeedbackPanel";
import { BlogIcon, CheckIcon, MicIcon, PhotoStackIcon, ReelIcon, SocialIcon, SparkleIcon, StoryIcon } from "./icons";
import { StoredWhere } from "./PrivacyNote";
import { Badge, Button, Card, GrowingTextarea, Hint, inputClass } from "./ui";
import { VoiceNote } from "./VoiceNote";

const MAX_PHOTOS = 12;

interface SectionProps {
  project: Project;
  actions: WorkspaceActions;
}

const photoUrl = (project: Project, photoId: string) => `/api/projects/${project.id}/photos/${photoId}`;
/** The small on-screen version; the server falls back to the full photo for older uploads. */
const thumbUrl = (project: Project, photoId: string) => `${photoUrl(project, photoId)}?size=thumb`;

/** Must stay under MAX_THUMB_BYTES in lib/store. */
const THUMB_EDGE = 640;
const THUMB_LIMIT = 300 * 1024;

/* ---------------------------------------------------------------- photos */

export function PhotosSection({
  project,
  actions,
  onError,
}: SectionProps & { onError: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const remaining = MAX_PHOTOS - project.photos.length;

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    const chosen = [...files].slice(0, remaining);
    if (files.length > remaining) {
      onError(`Only ${remaining} more ${remaining === 1 ? "photo fits" : "photos fit"}; the rest were skipped.`);
    }
    for (const file of chosen) {
      await actions.run("upload", async () => {
        const form = new FormData();
        const resized = await resizeImage(file);
        form.append("photo", resized, file.name);
        // A small copy for the screen. If it cannot be made, the full photo is shown instead.
        const thumb = await resizeImage(resized, THUMB_EDGE, 0.8).catch(() => null);
        if (thumb && thumb.size <= THUMB_LIMIT) form.append("thumb", thumb, "thumb.jpg");
        return api<{ project: Project }>(`/api/projects/${project.id}/photos`, { method: "POST", body: form });
      });
    }
    if (input.current) input.current.value = "";
  }

  return (
    <Card title="Photos" aside={<Badge tone="neutral">{project.photos.length} of {MAX_PHOTOS}</Badge>}>
      <Hint>
        Add a small selection of finished photos that covers the whole day, not only the start. Say who is in each
        one so drafts can name people correctly. Photos are resized in your browser, which also removes location
        data, and stored only <StoredWhere />.
      </Hint>
      {project.photos.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {project.photos.map((photo, index) => (
            <li key={photo.id} className="space-y-2">
              {/* Local, user-uploaded images served by this app's own API. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbUrl(project, photo.id)}
                alt={photo.description || `Photo ${index + 1}: ${photo.originalName}`}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full rounded-md border border-stone-200 object-cover"
              />
              <input
                className={inputClass}
                aria-label={`Description for photo ${index + 1}`}
                placeholder="Who is in it?"
                value={photo.description}
                maxLength={500}
                onChange={(event) => {
                  const description = event.target.value;
                  const photos = project.photos.map((p) => ({
                    id: p.id,
                    description: p.id === photo.id ? description : p.description,
                  }));
                  actions.edit({ photos }, (draft) => {
                    draft.photos[index].description = description;
                  });
                }}
              />
              <Button
                variant="quiet"
                disabled={actions.busy !== null}
                onClick={() =>
                  actions.run("remove-photo", () =>
                    api<{ project: Project }>(photoUrl(project, photo.id), { method: "DELETE" }),
                  )
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(event) => void upload(event.target.files)}
        />
        <Button disabled={remaining <= 0 || actions.busy !== null} onClick={() => input.current?.click()}>
          {actions.busy === "upload" ? "Adding photos…" : "Add photos"}
        </Button>
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- context */

const SUGGESTED_LABELS = ["Couple", "Date", "Venue", "Location", "Planner", "Florist"];

export function ContextSection({ project, actions }: SectionProps) {
  const setDetails = (details: Project["details"]) =>
    actions.edit({ details: details.map(({ id, label, value }) => ({ id, label, value })) }, (draft) => {
      draft.details = details;
    });
  const setNotes = (notes: Project["notes"]) =>
    actions.edit({ notes: notes.map(({ id, text }) => ({ id, text })) }, (draft) => {
      draft.notes = notes;
    });
  // A confirmed transcript is saved at once, with its timing data, rather
  // than through the debounced autosave used for typing.
  const saveVoiceNote = (text: string, transcription: NoteTranscription) =>
    actions.run("voice:save", () =>
      api<{ project: Project }>(
        `/api/projects/${project.id}`,
        jsonRequest("PATCH", {
          notes: [
            ...project.notes.map(({ id, text: existing }) => ({ id, text: existing })),
            { id: crypto.randomUUID(), text, source: "voice", transcription },
          ],
        }),
      ),
    );
  const used = new Set(project.details.map((d) => d.label.trim().toLowerCase()));

  return (
    <Card title="Details and your notes">
      <div className="space-y-6">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="font-medium text-stone-900">Confirmed details</h3>
            <Badge tone="confirmed">Confirmed by you</Badge>
          </div>
          <Hint>Facts you are sure of. Drafts may state these and nothing else as fact.</Hint>
          <ul className="mt-3 space-y-2">
            {project.details.map((detail, index) => (
              <li key={detail.id} className="flex items-start gap-1 sm:gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
                <input
                  className={`${inputClass} sm:w-1/3`}
                  aria-label={`Detail ${index + 1} name`}
                  placeholder="What (e.g. Venue)"
                  value={detail.label}
                  maxLength={80}
                  onChange={(event) =>
                    setDetails(project.details.map((d) => (d.id === detail.id ? { ...d, label: event.target.value } : d)))
                  }
                />
                <input
                  className={inputClass}
                  aria-label={`Detail ${index + 1} value`}
                  placeholder="The confirmed fact"
                  value={detail.value}
                  maxLength={500}
                  onChange={(event) =>
                    setDetails(project.details.map((d) => (d.id === detail.id ? { ...d, value: event.target.value } : d)))
                  }
                />
                </div>
                <Button
                  variant="quiet"
                  aria-label={`Remove detail ${index + 1}`}
                  onClick={() => setDetails(project.details.filter((d) => d.id !== detail.id))}
                >
                  ✕
                </Button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              onClick={() =>
                setDetails([...project.details, { id: crypto.randomUUID(), label: "", value: "", source: "manual" }])
              }
            >
              Add a detail
            </Button>
            {SUGGESTED_LABELS.filter((label) => !used.has(label.toLowerCase())).map((label) => (
              <Button
                key={label}
                variant="quiet"
                onClick={() =>
                  setDetails([...project.details, { id: crypto.randomUUID(), label, value: "", source: "manual" }])
                }
              >
                + {label}
              </Button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="font-medium text-stone-900">Creative notes</h3>
            <Badge tone="yours">Your words</Badge>
          </div>
          <Hint>What you remember, why you chose these frames, what the photos alone do not show.</Hint>
          <ul className="mt-3 space-y-2">
            {project.notes.map((note, index) => (
              <li key={note.id} className="flex gap-2">
                {note.source === "voice" && (
                  <span className="mt-2 shrink-0 text-xs font-medium text-sky-800" title="Transcribed from your voice note">
                    Spoken
                  </span>
                )}
                <GrowingTextarea
                  className={`${inputClass} min-h-20`}
                  aria-label={`Creative note ${index + 1}`}
                  placeholder="Write it the way you would tell a friend."
                  value={note.text}
                  maxLength={4000}
                  onChange={(event) =>
                    setNotes(project.notes.map((n) => (n.id === note.id ? { ...n, text: event.target.value } : n)))
                  }
                />
                <Button
                  variant="quiet"
                  aria-label={`Remove note ${index + 1}`}
                  onClick={() => setNotes(project.notes.filter((n) => n.id !== note.id))}
                >
                  ✕
                </Button>
              </li>
            ))}
          </ul>
          {!project.notes.some((n) => n.text.trim()) && (
            <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Without a note in your own words, drafts can only describe what is visible in the photos. Two or three
              sentences here make the biggest difference.
            </p>
          )}
          <Button
            className="mt-3"
            onClick={() => setNotes([...project.notes, { id: crypto.randomUUID(), text: "", source: "manual" }])}
          >
            Add a note
          </Button>
          <VoiceNote
            projectId={project.id}
            provider={actions.transcription}
            disabled={actions.busy !== null || project.notes.length >= 20}
            onSave={saveVoiceNote}
          />
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------- shared draft UI */

export type OutputKind = "carousel" | "blog" | "reel";

export const DRAFT_TABS: { kind: OutputKind; label: string; noun: string; Icon: typeof SocialIcon; tint: string }[] = [
  { kind: "carousel", label: "Social Post", noun: "social post", Icon: SocialIcon, tint: "bg-pink-100 text-pink-600" },
  { kind: "blog", label: "Blog Post", noun: "blog post", Icon: BlogIcon, tint: "bg-sky-100 text-sky-600" },
  { kind: "reel", label: "TikTok Reel Script", noun: "reel script", Icon: ReelIcon, tint: "bg-stone-900 text-white" },
];

/** Grey: not written. Amber: waiting for the photographer. Green: approved. */
export function statusOf(project: Project, kind: DraftKind): "none" | "review" | "approved" {
  const draft = project[kind];
  if (!draft) return "none";
  return draft.approved ? "approved" : "review";
}

const DOT = { none: "bg-stone-300", review: "bg-amber-400", approved: "bg-emerald-500" } as const;

export function StatusDot({ status }: { status: keyof typeof DOT }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT[status]}`} />;
}

export function CopyButton({ getText, onCopied }: { getText: () => string; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      onClick={async () => {
        try {
          await copyText(getText());
          setCopied(true);
          onCopied?.();
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function UnconfirmedList({ project, actions, flags }: SectionProps & { flags: Flag[] }) {
  if (flags.length === 0) return null;
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/90 p-3">
      <p className="text-sm font-medium text-amber-900">Check these ({flags.length})</p>
      <p className="mt-1 text-sm text-amber-900">
        These names and numbers are not in your details or notes. If one is made up, edit it out. If it is true, confirm
        it. If it is not a fact, ignore it.
      </p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {flags.map((flag) => (
          <li
            key={`${flag.kind}:${flag.phrase}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-sm"
          >
            <span className="font-medium text-stone-900">{flag.phrase}</span>
            <button
              type="button"
              className="min-h-8 text-sm font-medium text-emerald-800 underline sm:min-h-0 sm:text-xs"
              onClick={() => {
                const details = [
                  ...project.details,
                  { id: crypto.randomUUID(), label: "Confirmed in review", value: flag.phrase, source: "manual" as const },
                ];
                actions.edit({ details: details.map(({ id, label, value }) => ({ id, label, value })) }, (draft) => {
                  draft.details = details;
                });
              }}
            >
              It&apos;s true
            </button>
            <button
              type="button"
              className="min-h-8 text-sm font-medium text-stone-600 underline sm:min-h-0 sm:text-xs"
              onClick={() => {
                const ignoredFlags = [...(project.ignoredFlags ?? []), flag.phrase];
                actions.edit({ ignoredFlags }, (draft) => {
                  draft.ignoredFlags = ignoredFlags;
                });
              }}
            >
              Not a fact
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StaleNotice({ project, kind }: { project: Project; kind: OutputKind }) {
  if (!isStale(project, kind)) return null;
  return (
    <p className="mb-3 rounded-xl border border-stone-200 bg-white/70 px-3 py-2 text-sm text-stone-700">
      The story has changed since this was written. Write it again to pick up the changes, or keep this version.
    </p>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">{label}</span>
      {children}
    </label>
  );
}

/** Shown while the AI writes, so the wait reads as progress, not a frozen page. */
function Writing({ what }: { what: string }) {
  return (
    <div className="glass-inner flex items-center gap-3 rounded-xl p-4" role="status">
      <span className="relative flex h-8 w-8 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-violet-300/50" />
        <SparkleIcon className="relative h-5 w-5 text-violet-600" />
      </span>
      <div>
        <p className="text-sm font-medium text-stone-900">Writing your {what}…</p>
        <p className="text-xs text-stone-500">This takes about a minute. Your work is saved if you leave the page.</p>
      </div>
    </div>
  );
}

const QUICK_CHANGES = ["Too long", "Too polished", "Too sentimental", "Not how we talk"];

export interface Decision {
  writing?: "yes" | "no";
  photos?: "yes" | "no";
  /** What should change in the writing, when it is a no. */
  reason?: string;
}

/**
 * Carries out a yes or no to a draft's writing and photos, the same way for a
 * tap and a spoken command: yeses first, then any no is recorded and the
 * draft rewritten once (only the parts said no to). When both are yes, the
 * draft is approved.
 */
export async function decide(
  project: Project,
  actions: WorkspaceActions,
  kind: DraftKind,
  decision: Decision,
  onYes?: () => Promise<void>,
): Promise<void> {
  const v = verdicts(project, kind);
  const photos = v.photos === null ? undefined : decision.photos;
  const feedback = (group: "writing" | "photos", verdict: "approve" | "reject", text = "") =>
    actions.run(`feedback:${kind}`, () =>
      api<{ project: Project }>(`/api/projects/${project.id}/feedback`, jsonRequest("POST", { kind, component: group, verdict, text })),
    );
  if (decision.writing === "yes") await feedback("writing", "approve");
  if (photos === "yes") await feedback("photos", "approve");
  if (decision.writing === "no") await feedback("writing", "reject", decision.reason ?? "");
  if (photos === "no") await feedback("photos", "reject");
  if (decision.writing === "no" || photos === "no") {
    await actions.run(`revise:${kind}`, () =>
      api<{ project: Project }>(`/api/projects/${project.id}/revise`, jsonRequest("POST", { kind })),
    );
    return;
  }
  const writingYes = decision.writing === "yes" || v.writing === "yes";
  const photosYes = v.photos === null || photos === "yes" || v.photos === "yes";
  if (writingYes && photosYes) await (onYes ? onYes() : actions.setApproved(kind, true));
}

const VERDICT_TEXT: Record<GroupVerdict, string> = { yes: "Approved", no: "Being changed", waiting: "Waiting for you" };
const VERDICT_DOT: Record<GroupVerdict, "approved" | "review" | "none"> = { yes: "approved", no: "review", waiting: "none" };

/**
 * "Ready for your review: just say yes or no". One big Yes or No for the
 * whole draft, and for a draft with photos, a separate yes or no for the
 * writing and for the photos. No to the photos chooses new ones straight
 * away and keeps the writing; no to the writing asks what should change.
 */
function ReviewCard({
  project,
  actions,
  kind,
  onYes,
  onMore,
  yesLabel = "Yes",
  getText,
}: SectionProps & {
  kind: DraftKind;
  onYes?: () => Promise<void>;
  /** Opens the part-by-part panel. */
  onMore: () => void;
  yesLabel?: string;
  getText: () => string;
}) {
  const draft = project[kind];
  const [writingNo, setWritingNo] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState<"photos" | "writing" | null>(null);
  if (!draft) return null;
  const v = verdicts(project, kind);
  const busy = actions.busy !== null;

  const yesAll = () => (onYes ? onYes() : actions.setApproved(kind, true));
  const yesTo = (group: "writing" | "photos") => decide(project, actions, kind, { [group]: "yes" }, onYes);
  const noToPhotos = async () => {
    setWorking("photos");
    await decide(project, actions, kind, { photos: "no" }, onYes);
    setWorking(null);
  };
  const noToWriting = async () => {
    setWorking("writing");
    await decide(project, actions, kind, { writing: "no", reason: reason.trim() }, onYes);
    setWorking(null);
    setWritingNo(false);
    setAsking(false);
    setReason("");
  };

  if (draft.approved) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800">
          <CheckIcon className="h-4 w-4" /> Approved
        </span>
        <CopyButton getText={getText} />
        <Button variant="quiet" disabled={busy} onClick={() => actions.setApproved(kind, false)}>
          Undo approval
        </Button>
      </div>
    );
  }

  if (working) {
    return (
      <div className="mt-4">
        <Writing what={working === "photos" ? "new photo choice" : "changes"} />
      </div>
    );
  }

  const row = (group: "writing" | "photos") => {
    const verdict = (group === "writing" ? v.writing : v.photos) ?? "waiting";
    return (
      <div className="flex items-center gap-2 rounded-xl bg-white/70 px-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-stone-900">{group === "writing" ? "Writing" : "Photos"}</span>
          <span className="flex items-center gap-1.5 text-xs text-stone-500">
            <StatusDot status={VERDICT_DOT[verdict]} />
            {VERDICT_TEXT[verdict]}
          </span>
        </span>
        <Button
          variant={verdict === "yes" ? "yes" : "secondary"}
          className={verdict === "yes" ? "disabled:opacity-100" : ""}
          aria-pressed={verdict === "yes"}
          aria-label={`Yes to the ${group}`}
          disabled={busy || verdict === "yes"}
          onClick={() => void yesTo(group)}
        >
          {verdict === "yes" ? <CheckIcon /> : "Yes"}
        </Button>
        <Button
          aria-label={`No to the ${group}`}
          disabled={busy}
          onClick={() => (group === "photos" ? void noToPhotos() : setWritingNo(true))}
        >
          No
        </Button>
      </div>
    );
  };

  return (
    <div className="mt-4 rounded-2xl border border-violet-200 bg-gradient-to-b from-white to-violet-50/70 p-4 shadow-[0_0_0_4px_rgb(237_233_254/0.6)]">
      <p className="text-sm font-semibold text-stone-900">Ready for your review</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500">
        <MicIcon className="h-3.5 w-3.5" /> Just say yes or no
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="yes" className="min-h-12 text-base sm:min-h-11" disabled={busy} onClick={() => void yesAll()}>
          {yesLabel}
        </Button>
        <Button
          className="min-h-12 text-base sm:min-h-11"
          disabled={busy}
          onClick={() => (v.photos === null ? setWritingNo(true) : setAsking(true))}
        >
          No
        </Button>
      </div>

      {v.photos !== null && (
        <div className="mt-3 space-y-2">
          <p className={`text-xs ${asking ? "font-medium text-violet-800" : "text-stone-500"}`}>
            {asking ? "What isn't right: the writing or the photos?" : "Or answer each one:"}
          </p>
          {row("writing")}
          {row("photos")}
        </div>
      )}

      {writingNo && (
        <div className="mt-3 space-y-2 rounded-xl bg-white/80 p-3">
          <label className="block text-sm font-medium text-stone-900" htmlFor={`why-${kind}`}>
            What should change in the writing? <span className="font-normal text-stone-500">(optional)</span>
          </label>
          <GrowingTextarea
            id={`why-${kind}`}
            className={`${inputClass} min-h-14`}
            placeholder="For example: shorter, and mention the vows."
            value={reason}
            maxLength={1000}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CHANGES.map((quick) => (
              <button
                key={quick}
                type="button"
                className="min-h-11 rounded-full border border-stone-300 bg-white px-3 text-sm text-stone-700 hover:bg-stone-50 sm:min-h-8 sm:text-xs"
                onClick={() => setReason((r) => (r.trim() ? `${r.replace(/\.?\s*$/, ".")} ${quick}.` : `${quick}.`))}
              >
                {quick}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="primary" disabled={busy} onClick={() => void noToWriting()}>
              Rewrite the writing
            </Button>
            <Button variant="quiet" onClick={() => setWritingNo(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1">
        <CopyButton getText={getText} />
        <Button variant="quiet" disabled={busy} onClick={() => actions.generate(kind)}>
          {actions.busy === `generate:${kind}` ? "Writing…" : "Write again"}
        </Button>
        <Button variant="quiet" disabled={busy} onClick={onMore}>
          Part by part
        </Button>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- story */

/**
 * The short story of the day. Everything else is written from it, so it is
 * checked first; saying yes writes the drafts.
 */
export function StoryCard({
  project,
  actions,
  onOpenSheet,
  onApprove,
}: SectionProps & { onOpenSheet: () => void; onApprove: () => Promise<void> }) {
  const draft = project.narrative;
  const [open, setOpen] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const flags = useMemo(() => (draft ? findUnconfirmedInProject(project, draft.text) : []), [project, draft]);
  const hasContext = project.details.some((d) => d.value.trim()) || project.notes.some((n) => n.text.trim());
  const generating = actions.busy === "generate:narrative";
  const approved = !!draft?.approved;
  const expanded = !approved || open;

  return (
    <section className="glass rounded-2xl p-4 sm:p-5" aria-label="The story">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
            <StoryIcon />
          </span>
          The story
        </h2>
        {draft && (
          <span className="flex items-center gap-1.5 text-xs text-stone-500">
            <StatusDot status={statusOf(project, "narrative")} />
            {approved ? "Approved" : "Waiting for you"}
          </span>
        )}
      </div>

      {!draft && !generating && (
        <div className="mt-3 space-y-3">
          <Hint>
            Everything is written from a short story of the day, built from your photos and notes. You check it once,
            then the social post, blog post and reel script are written from it.
          </Hint>
          {!hasContext && (
            <p className="text-sm text-stone-700">
              Start by adding photos and a note or two about the day.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!hasContext ? (
              <Button variant="primary" onClick={onOpenSheet}>
                <PhotoStackIcon /> Add photos and notes
              </Button>
            ) : (
              <Button variant="primary" disabled={actions.busy !== null} onClick={() => actions.generate("narrative")}>
                <SparkleIcon /> Write the story
              </Button>
            )}
          </div>
        </div>
      )}

      {generating && (
        <div className="mt-3">
          <Writing what="story" />
        </div>
      )}

      {draft && !generating && (
        <>
          {approved && !open ? (
            <button
              type="button"
              className="mt-2 block w-full text-left text-sm text-stone-600"
              aria-expanded={false}
              onClick={() => setOpen(true)}
            >
              <span className="line-clamp-2">{draft.text}</span>
              <span className="mt-1 inline-block min-h-8 font-medium text-violet-700 underline sm:min-h-0">Show the story</span>
            </button>
          ) : (
            <>
              {!approved && (
                <p className="mt-2 text-sm text-stone-600">
                  Check it reads right. Saying yes writes your social post, blog post and reel script from it.
                </p>
              )}
              <GrowingTextarea
                className={`${inputClass} mt-3 min-h-40 leading-relaxed`}
                aria-label="The story"
                value={draft.text}
                maxLength={20000}
                onChange={(event) => {
                  const text = event.target.value;
                  actions.edit({ narrative: { text } }, (next) => {
                    if (next.narrative) {
                      next.narrative.text = text;
                      next.narrative.approved = false;
                    }
                  });
                }}
              />
              <UnconfirmedList project={project} actions={actions} flags={flags} />
              <details className="mt-3 text-sm text-stone-700">
                <summary className="min-h-8 cursor-pointer font-medium sm:min-h-0">What the AI wrote, and what it drew on</summary>
                <ul className="mt-2 space-y-3 border-l-2 border-amber-300 pl-3">
                  {draft.generated.paragraphs.map((paragraph, index) => (
                    <li key={index}>
                      <p>{paragraph.text}</p>
                      <p className="mt-1 text-xs text-stone-500">
                        {paragraph.basis.length > 0
                          ? `Drew on: ${paragraph.basis.join(", ")}`
                          : "The AI did not say what this was based on."}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>
              {approved && (
                <Button variant="quiet" className="mt-2" onClick={() => setOpen(false)}>
                  Hide the story
                </Button>
              )}
            </>
          )}
          {expanded && (
            <ReviewCard
              project={project}
              actions={actions}
              kind="narrative"
              yesLabel={approved ? "Yes" : "Yes, write the drafts"}
              onYes={approved ? undefined : onApprove}
              onMore={() => setSuggesting(true)}
              getText={() => draft.text}
            />
          )}
          <FeedbackPanel
            project={project}
            actions={actions}
            kind="narrative"
            open={suggesting}
            onOpenChange={setSuggesting}
          />
        </>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- photos */

/** The photos chosen for a draft, in order, as a strip. */
function PhotoStrip({ project, photoIds }: { project: Project; photoIds: string[] }) {
  if (photoIds.length === 0) return null;
  return (
    <ol className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]" aria-label="Chosen photos">
      {photoIds.map((id, index) => (
        <li key={`${id}:${index}`} className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbUrl(project, id)}
            alt={`Photo ${project.photos.findIndex((p) => p.id === id) + 1}`}
            loading="lazy"
            decoding="async"
            className="h-24 w-24 rounded-xl object-cover shadow-sm ring-1 ring-black/5 sm:h-28 sm:w-28"
          />
          <span className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-1.5 text-[11px] font-medium text-white">
            {index + 1}
          </span>
        </li>
      ))}
    </ol>
  );
}

/* -------------------------------------------------------------- carousel */

function CarouselFields({ project, actions }: SectionProps) {
  const draft = project.carousel;
  if (!draft) return null;
  const setSlides = (slides: { photoId: string | null; caption: string }[]) =>
    actions.edit({ carousel: { slides } }, (next) => {
      if (next.carousel) {
        next.carousel.slides = slides;
        next.carousel.approved = false;
      }
    });

  return (
    <div className="space-y-4">
      <PhotoStrip project={project} photoIds={draft.slides.map((s) => s.photoId).filter((id): id is string => !!id)} />
      <Field label="Caption">
        <GrowingTextarea
          className={`${inputClass} min-h-32 leading-relaxed`}
          value={draft.postCaption}
          maxLength={4000}
          onChange={(event) => {
            const postCaption = event.target.value;
            actions.edit({ carousel: { postCaption } }, (next) => {
              if (next.carousel) {
                next.carousel.postCaption = postCaption;
                next.carousel.approved = false;
              }
            });
          }}
        />
      </Field>
      <details className="rounded-xl border border-stone-200 bg-white/60 p-3">
        <summary className="min-h-8 cursor-pointer text-sm font-medium text-stone-800 sm:min-h-0">
          Edit the slides ({draft.slides.length})
        </summary>
        <div className="mt-3 space-y-3">
          <Field label="Idea behind the post">
            <GrowingTextarea
              className={`${inputClass} min-h-16`}
              value={draft.concept}
              maxLength={1000}
              onChange={(event) => {
                const concept = event.target.value;
                actions.edit({ carousel: { concept } }, (next) => {
                  if (next.carousel) {
                    next.carousel.concept = concept;
                    next.carousel.approved = false;
                  }
                });
              }}
            />
          </Field>
          <ol className="space-y-3">
            {draft.slides.map((slide, index) => (
              <li key={index} className="flex gap-3 rounded-xl border border-stone-200 bg-white/80 p-3">
                <div className="w-20 shrink-0 space-y-1 sm:w-24">
                  {slide.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(project, slide.photoId)}
                      alt={`Slide ${index + 1}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-square w-full rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-stone-300 text-xs text-stone-500">
                      No photo
                    </div>
                  )}
                  <select
                    className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-1 text-sm sm:min-h-8 sm:text-xs"
                    aria-label={`Photo for slide ${index + 1}`}
                    value={slide.photoId ?? ""}
                    onChange={(event) =>
                      setSlides(draft.slides.map((s, i) => (i === index ? { ...s, photoId: event.target.value || null } : s)))
                    }
                  >
                    <option value="">No photo</option>
                    {project.photos.map((photo, photoIndex) => (
                      <option key={photo.id} value={photo.id}>
                        Photo {photoIndex + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <GrowingTextarea
                    className={`${inputClass} min-h-20`}
                    aria-label={`Caption for slide ${index + 1}`}
                    value={slide.caption}
                    maxLength={600}
                    onChange={(event) =>
                      setSlides(draft.slides.map((s, i) => (i === index ? { ...s, caption: event.target.value } : s)))
                    }
                  />
                  <div className="flex flex-wrap gap-1">
                    <Button
                      variant="quiet"
                      disabled={index === 0}
                      onClick={() => {
                        const slides = [...draft.slides];
                        [slides[index - 1], slides[index]] = [slides[index], slides[index - 1]];
                        setSlides(slides);
                      }}
                    >
                      Move up
                    </Button>
                    <Button
                      variant="quiet"
                      disabled={index === draft.slides.length - 1}
                      onClick={() => {
                        const slides = [...draft.slides];
                        [slides[index + 1], slides[index]] = [slides[index], slides[index + 1]];
                        setSlides(slides);
                      }}
                    >
                      Move down
                    </Button>
                    <Button variant="quiet" onClick={() => setSlides(draft.slides.filter((_, i) => i !== index))}>
                      Remove
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ol>
          <Button disabled={draft.slides.length >= 12} onClick={() => setSlides([...draft.slides, { photoId: null, caption: "" }])}>
            Add a slide
          </Button>
        </div>
      </details>
    </div>
  );
}

/* ------------------------------------------------------------------ blog */

function BlogFields({ project, actions }: SectionProps) {
  const draft = project.blog;
  if (!draft) return null;
  return (
    <div className="space-y-4">
      <PhotoStrip project={project} photoIds={draft.photoIds ?? []} />
      <Field label="Title">
        <input
          className={`${inputClass} font-medium`}
          value={draft.title}
          maxLength={300}
          onChange={(event) => {
            const title = event.target.value;
            actions.edit({ blog: { title } }, (next) => {
              if (next.blog) {
                next.blog.title = title;
                next.blog.approved = false;
              }
            });
          }}
        />
      </Field>
      <Field label="Post text">
        <GrowingTextarea
          className={`${inputClass} min-h-72 leading-relaxed`}
          value={draft.body}
          maxLength={20000}
          onChange={(event) => {
            const body = event.target.value;
            actions.edit({ blog: { body } }, (next) => {
              if (next.blog) {
                next.blog.body = body;
                next.blog.approved = false;
              }
            });
          }}
        />
      </Field>
    </div>
  );
}

/* ------------------------------------------------------------------ reel */

function ReelFields({ project, actions }: SectionProps) {
  const draft = project.reel;
  if (!draft) return null;
  const change = (patch: Partial<ReelContent>, apply: (r: NonNullable<Project["reel"]>) => void) =>
    actions.edit({ reel: patch }, (next) => {
      if (next.reel) {
        apply(next.reel);
        next.reel.approved = false;
      }
    });
  const setShots = (shots: ReelShot[]) => change({ shots }, (r) => (r.shots = shots));
  const total = draft.shots.reduce((sum, s) => sum + s.seconds, 0);

  return (
    <div className="space-y-4">
      <PhotoStrip project={project} photoIds={draft.shots.map((s) => s.photoId).filter((id): id is string => !!id)} />
      <Field label="Hook: on screen first">
        <input
          className={`${inputClass} font-medium`}
          value={draft.hook}
          maxLength={200}
          onChange={(event) => {
            const hook = event.target.value;
            change({ hook }, (r) => (r.hook = hook));
          }}
        />
      </Field>
      <details className="rounded-xl border border-stone-200 bg-white/60 p-3">
        <summary className="min-h-8 cursor-pointer text-sm font-medium text-stone-800 sm:min-h-0">
          Edit the shots ({draft.shots.length}, about {Math.round(total)} seconds)
        </summary>
        <ol className="mt-3 space-y-3">
          {draft.shots.map((shot, index) => {
            const setShot = (next: Partial<ReelShot>) =>
              setShots(draft.shots.map((s, i) => (i === index ? { ...s, ...next } : s)));
            return (
              <li key={index} className="flex gap-3 rounded-xl border border-stone-200 bg-white/80 p-3">
                <div className="w-20 shrink-0 space-y-1">
                  {shot.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(project, shot.photoId)}
                      alt={`Shot ${index + 1}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[9/16] w-full rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[9/16] w-full items-center justify-center rounded-lg border border-dashed border-stone-300 text-xs text-stone-500">
                      No photo
                    </div>
                  )}
                  <select
                    className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-1 text-sm sm:min-h-8 sm:text-xs"
                    aria-label={`Photo for shot ${index + 1}`}
                    value={shot.photoId ?? ""}
                    onChange={(event) => setShot({ photoId: event.target.value || null })}
                  >
                    <option value="">No photo</option>
                    {project.photos.map((photo, photoIndex) => (
                      <option key={photo.id} value={photo.id}>
                        Photo {photoIndex + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <label className="flex items-center gap-2 text-xs text-stone-600">
                    Hold for
                    <input
                      type="number"
                      min={1}
                      max={6}
                      step={0.5}
                      className={`${inputClass} w-20`}
                      aria-label={`Seconds for shot ${index + 1}`}
                      value={shot.seconds}
                      onChange={(event) => {
                        const seconds = Number(event.target.value);
                        if (Number.isFinite(seconds)) setShot({ seconds: Math.min(6, Math.max(1, seconds)) });
                      }}
                    />
                    seconds
                  </label>
                  <input
                    className={inputClass}
                    aria-label={`On-screen text for shot ${index + 1}`}
                    placeholder="On-screen text (optional)"
                    value={shot.text}
                    maxLength={120}
                    onChange={(event) => setShot({ text: event.target.value })}
                  />
                  <GrowingTextarea
                    className={`${inputClass} min-h-11`}
                    aria-label={`Voiceover for shot ${index + 1}`}
                    placeholder="What you could say over it (optional)"
                    value={shot.voiceover}
                    maxLength={400}
                    onChange={(event) => setShot({ voiceover: event.target.value })}
                  />
                  <div className="flex flex-wrap gap-1">
                    <Button
                      variant="quiet"
                      disabled={index === 0}
                      onClick={() => {
                        const shots = [...draft.shots];
                        [shots[index - 1], shots[index]] = [shots[index], shots[index - 1]];
                        setShots(shots);
                      }}
                    >
                      Move up
                    </Button>
                    <Button
                      variant="quiet"
                      disabled={index === draft.shots.length - 1}
                      onClick={() => {
                        const shots = [...draft.shots];
                        [shots[index + 1], shots[index]] = [shots[index], shots[index + 1]];
                        setShots(shots);
                      }}
                    >
                      Move down
                    </Button>
                    <Button variant="quiet" onClick={() => setShots(draft.shots.filter((_, i) => i !== index))}>
                      Remove
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <Button
          className="mt-3"
          disabled={draft.shots.length >= 12}
          onClick={() => setShots([...draft.shots, { photoId: null, seconds: 2.5, text: "", voiceover: "" }])}
        >
          Add a shot
        </Button>
      </details>
      <Field label="Sound to look for">
        <GrowingTextarea
          className={`${inputClass} min-h-14`}
          value={draft.music}
          maxLength={600}
          onChange={(event) => {
            const music = event.target.value;
            change({ music }, (r) => (r.music = music));
          }}
        />
      </Field>
      <Field label="Caption">
        <GrowingTextarea
          className={`${inputClass} min-h-24 leading-relaxed`}
          value={draft.caption}
          maxLength={2200}
          onChange={(event) => {
            const caption = event.target.value;
            change({ caption }, (r) => (r.caption = caption));
          }}
        />
      </Field>
    </div>
  );
}

/* ----------------------------------------------------------------- tabs */

function DraftBody({ project, actions, kind }: SectionProps & { kind: OutputKind }) {
  const draft = project[kind];
  const [suggesting, setSuggesting] = useState(false);
  const tab = DRAFT_TABS.find((t) => t.kind === kind)!;
  const flags = useMemo(() => {
    if (kind === "carousel" && project.carousel) {
      const c = project.carousel;
      return findUnconfirmedInProject(project, [c.concept, ...c.slides.map((s) => s.caption), c.postCaption].join("\n"));
    }
    if (kind === "blog" && project.blog) return findUnconfirmedInProject(project, `# ${project.blog.title}\n${project.blog.body}`);
    if (kind === "reel" && project.reel) {
      const r = project.reel;
      return findUnconfirmedInProject(project, [r.hook, ...r.shots.flatMap((s) => [s.text, s.voiceover]), r.caption].join("\n"));
    }
    return [];
  }, [project, kind]);

  if (actions.busy === `generate:${kind}`) return <Writing what={tab.noun} />;
  if (!draft) {
    return (
      <div className="space-y-3">
        <Hint>Not written yet.</Hint>
        <Button
          variant="primary"
          disabled={actions.busy !== null || !project.narrative?.approved || (kind !== "blog" && project.photos.length === 0)}
          onClick={() => actions.generate(kind)}
        >
          <SparkleIcon /> Write the {tab.noun}
        </Button>
        {kind !== "blog" && project.photos.length === 0 && <Hint>Add at least one photo first.</Hint>}
      </div>
    );
  }
  const getText = () =>
    kind === "carousel" ? carouselToText(project) : kind === "reel" ? reelToText(project) : blogToMarkdown(project);
  return (
    <>
      <StaleNotice project={project} kind={kind} />
      {kind === "carousel" ? (
        <CarouselFields project={project} actions={actions} />
      ) : kind === "reel" ? (
        <ReelFields project={project} actions={actions} />
      ) : (
        <BlogFields project={project} actions={actions} />
      )}
      <UnconfirmedList project={project} actions={actions} flags={flags} />
      <ReviewCard project={project} actions={actions} kind={kind} onMore={() => setSuggesting(true)} getText={getText} />
      <FeedbackPanel project={project} actions={actions} kind={kind} open={suggesting} onOpenChange={setSuggesting} />
    </>
  );
}

/**
 * The drafts, one tab each, with a dot for where each one stands. Locked
 * until the story is approved, since they are written from it.
 */
/** The tab to show when the photographer has not chosen one: the first draft waiting for them. */
export function defaultTab(project: Project): OutputKind {
  return DRAFT_TABS.find((t) => statusOf(project, t.kind) === "review")?.kind ?? "carousel";
}

export function DraftTabs({
  project,
  actions,
  chosen,
  onChoose,
}: SectionProps & { chosen: OutputKind | null; onChoose: (kind: OutputKind) => void }) {
  const ready = DRAFT_TABS.filter((t) => project[t.kind]).length;
  const active = chosen ?? defaultTab(project);
  const setChosen = onChoose;
  const locked = !project.narrative?.approved;

  return (
    <section className="glass rounded-2xl p-3 sm:p-4" aria-label="Drafts">
      <div role="tablist" aria-label="Drafts" className="grid grid-cols-3 gap-1.5 sm:gap-2">
        {DRAFT_TABS.map(({ kind, label, Icon, tint }) => {
          const selected = kind === active;
          return (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`panel-${kind}`}
              disabled={locked}
              onClick={() => setChosen(kind)}
              className={`relative flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-xs font-medium leading-tight transition disabled:opacity-50 sm:min-h-12 sm:flex-row sm:justify-start sm:gap-2 sm:px-2.5 sm:text-left sm:text-sm ${
                selected && !locked
                  ? "border-violet-300 bg-white text-stone-900 shadow-sm ring-2 ring-violet-200"
                  : "border-transparent bg-white/50 text-stone-700 hover:bg-white/80"
              }`}
            >
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tint}`}>
                <Icon />
              </span>
              <span className="min-w-0 sm:flex-1">{label}</span>
              <span className="absolute right-1.5 top-1.5 sm:static">
                <StatusDot status={statusOf(project, kind)} />
              </span>
            </button>
          );
        })}
      </div>

      {locked ? (
        <p className="mt-3 px-1 text-sm text-stone-600">Your drafts are written once you say yes to the story.</p>
      ) : (
        <>
          <p className="my-3 flex items-center gap-3 px-1 text-xs text-stone-500">
            <span className="h-px flex-1 bg-stone-200" />
            {ready === 0 ? "No drafts yet" : `${ready} ${ready === 1 ? "draft" : "drafts"} ready`}
            <span className="h-px flex-1 bg-stone-200" />
          </p>
          <div id={`panel-${active}`} role="tabpanel" className="px-1 pb-1">
            <DraftBody key={active} project={project} actions={actions} kind={active} />
          </div>
        </>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- export */

export function ExportBar({ project, actions }: SectionProps) {
  // Record the first export once, to time the whole session for the trial.
  const markExported = () => {
    if (project.firstExportedAt) return;
    const now = new Date().toISOString();
    actions.edit({ exported: true }, (draft) => {
      draft.firstExportedAt ??= now;
    });
  };
  const minutes = minutesBetween(project.createdAt, project.firstExportedAt);
  const count = approvedCount(project);
  if (count === 0) return null;
  const fileName = `${project.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "drafts"}.txt`;
  return (
    <section className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 sm:p-4" aria-label="Take your drafts">
      <p className="text-sm text-stone-700">
        {count} approved. Nothing is posted for you.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={() => {
            downloadText(fileName, buildExportMarkdown(project));
            markExported();
          }}
        >
          Download
        </Button>
        <CopyButton getText={() => buildExportMarkdown(project)} onCopied={markExported} />
      </div>
      {minutes !== null && <span hidden data-elapsed-minutes={minutes} />}
    </section>
  );
}
