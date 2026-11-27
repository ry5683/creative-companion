"use client";

import { ViewTransition, startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, copyText, downloadText, jsonRequest, resizeImage } from "@/lib/client";
import { verdicts } from "@/lib/components";
import { keyContextFromEvent, verdictKey } from "@/lib/verdictKeys";
import { approvedCount, blogToMarkdown, buildExportMarkdown, carouselToText, hasMaterial, isStale, reelToText } from "@/lib/drafts";
import { minutesBetween } from "@/lib/recording";
import type { DraftKind, NoteTranscription, Project, ReelContent, ReelShot } from "@/lib/types";
import { findUnconfirmedInProject, type Flag } from "@/lib/verify";
import type { WorkspaceActions } from "./Workspace";
import { FeedbackPanel } from "./FeedbackPanel";
import { BlogIcon, CheckIcon, CopyIcon, MicIcon, PartsIcon, PhotoStackIcon, ReelIcon, RetryIcon, SocialIcon, StoryIcon, ThinkingFrame } from "./icons";
import { Collapsible, CompanionLine, Disclosure, Menu } from "./brand";
import { PostPreview } from "./PostPreview";
import { useLeavingList, usePresence } from "./usePresence";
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
  // Photos you remove fade out instead of vanishing.
  const photoRows = useLeavingList(project.photos, (photo) => photo.id);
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
        <ul className="cc-rise mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photoRows.map(({ item: photo, key, leaving }, index) => (
            <li
              key={key}
              className={`${leaving ? "cc-sink pointer-events-none" : "cc-slide-in"} space-y-2`}
              style={{ animationDelay: leaving ? undefined : `${Math.min(index % 8, 7) * 140}ms` }}
            >
              {/* Local, user-uploaded images served by this app's own API. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbUrl(project, photo.id)}
                alt={photo.description || `Photo ${index + 1}: ${photo.originalName}`}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full rounded-xs object-cover"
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

const SUGGESTED_LABELS = ["Client", "Date", "Location", "Venue", "Event", "Planner"];

export function ContextSection({ project, actions }: SectionProps) {
  // Details and notes you remove fade out; new ones rise in.
  const detailRows = useLeavingList(project.details, (detail) => detail.id);
  const noteRows = useLeavingList(project.notes, (note) => note.id);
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
            {detailRows.map(({ item: detail, key, leaving }, index) => (
              <li key={key} className={`${leaving ? "cc-sink pointer-events-none" : "cc-rise"} flex items-start gap-1 sm:gap-2`}>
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
            {noteRows.map(({ item: note, key, leaving }, index) => (
              <li key={key} className={`${leaving ? "cc-sink pointer-events-none" : "cc-rise"} flex gap-2`}>
                {note.source === "voice" && (
                  <span className="cc-rise mt-2 shrink-0 text-xs font-medium text-sky-800" title="Transcribed from your voice note">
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
            <p className="cc-rise mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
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
  { kind: "carousel", label: "Post", noun: "social post", Icon: SocialIcon, tint: "bg-stone-100 text-stone-700" },
  { kind: "blog", label: "Blog", noun: "blog post", Icon: BlogIcon, tint: "bg-stone-100 text-stone-700" },
  { kind: "reel", label: "Reel", noun: "reel script", Icon: ReelIcon, tint: "bg-stone-100 text-stone-700" },
];

/** Grey: not written. Half-framed: waiting for the photographer. Periwinkle: approved. */
export function statusOf(project: Project, kind: DraftKind): "none" | "review" | "approved" {
  const draft = project[kind];
  if (!draft) return "none";
  return draft.approved ? "approved" : "review";
}

const DOT = { none: 0, review: 1, approved: 2 } as const;

/** A tiny corner pair: grey when nothing is written, half framed when waiting, fully framed when approved. */
export function StatusDot({ status }: { status: keyof typeof DOT }) {
  const n = DOT[status];
  return (
    <svg viewBox="0 0 12 12" fill="none" strokeWidth={1.6} strokeLinecap="round" aria-hidden className="h-3 w-3 shrink-0">
      <path d="M1.5 6V2.5a1 1 0 0 1 1-1H6" stroke={n >= 1 ? "var(--peri)" : "var(--line-strong)"} />
      <path d="M10.5 6v3.5a1 1 0 0 1-1 1H6" stroke={n >= 2 ? "var(--peri)" : "var(--line-strong)"} />
    </svg>
  );
}

export function CopyButton({ getText, onCopied }: { getText: () => string; onCopied?: () => void }) {
  // Used beside approved drafts and the export bar; drafts under review copy from their menu.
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
      <span key={copied ? "copied" : "copy"} className="cc-appear-now">
        {copied ? "Copied" : "Copy"}
      </span>
    </Button>
  );
}

function UnconfirmedList({ project, actions, flags }: SectionProps & { flags: Flag[] }) {
  // Names you confirm or dismiss fade out of the list.
  const rows = useLeavingList(flags, (flag) => `${flag.kind}:${flag.phrase}`);
  if (rows.length === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      <CompanionLine>
        I couldn&apos;t find {flags.length === 1 ? "this" : `these ${flags.length}`} in your details or notes.{" "}
        <b className="font-medium text-violet-700">Can you check?</b>
      </CompanionLine>
      <p className="px-1 text-xs text-stone-600">
        If one is made up, edit it out. If it is true, confirm it. If it is not a fact, ignore it.
      </p>
      <ul className="flex flex-wrap gap-2">
        {rows.map(({ item: flag, key, leaving }) => (
          <li
            key={key}
            className={`${leaving ? "cc-sink pointer-events-none" : "cc-rise"} flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-stone-200 bg-surface px-2.5 py-1.5 text-sm`}
          >
            <span className="font-medium text-stone-900">{flag.phrase}</span>
            <button
              type="button"
              className="min-h-8 text-sm font-medium text-violet-700 underline sm:min-h-0 sm:text-xs"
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
    <p className="mb-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-700">
      The story has changed since this was written. Write it again to pick up the changes, or keep this version.
    </p>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-stone-600">{label}</span>
      {children}
    </label>
  );
}

/** Shown while the AI writes, so the wait reads as progress, not a frozen page. */
function Writing({ what }: { what: string }) {
  return (
    <div className="cc-appear glass-inner flex items-center gap-3 rounded-xl p-4" role="status">
      <ThinkingFrame className="h-9 w-9 shrink-0" />
      <div>
        <p className="text-sm font-medium text-stone-900">Writing your {what}…</p>
        <p className="text-xs text-stone-500">This takes about a minute. Your work is saved if you leave the page.</p>
      </div>
    </div>
  );
}

const QUICK_CHANGES = ["Too long", "Too polished", "Too sentimental", "Not how I talk"];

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


/** The P or X hint on a review button. Desktop only: phones have no keys. */
function KeyChip({ children }: { children: ReactNode }) {
  return (
    <kbd aria-hidden className="hidden rounded-xs border border-current px-1.5 font-mono text-xs leading-4 font-medium opacity-75 sm:inline">
      {children}
    </kbd>
  );
}

/**
 * The review: the companion asks about the writing ("Does this sound like
 * you?") and, for a draft with photos, about the photos ("Do these photos
 * tell the story?"), each with its own Yes and No. No to the photos chooses
 * new ones straight away and keeps the writing; no to the writing asks what
 * should change. Copy, write again and part-by-part review are in the menu.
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
  const askBox = usePresence(writingNo, 280);
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState<"photos" | "writing" | null>(null);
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
    setReason("");
  };
  /** Which question P and X answer: the writing first, then the photos. */
  const keyTarget: "writing" | "photos" | null =
    v.writing === "waiting" ? "writing" : v.photos === "waiting" ? "photos" : null;
  const reviewActive = !!draft && !draft.approved && !working && !writingNo && !busy && keyTarget !== null;

  // P and X, re-attached on every render so they always act on what is on screen.
  useEffect(() => {
    if (!reviewActive) return;
    const onKey = (event: KeyboardEvent) => {
      const intent = verdictKey(keyContextFromEvent(event, true));
      if (!intent) return;
      event.preventDefault();
      if (keyTarget === "writing") {
        if (intent === "yes") void (v.photos === null ? yesAll() : yesTo("writing"));
        else setWritingNo(true);
      } else if (intent === "yes") void yesTo("photos");
      else void noToPhotos();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!draft) return null;


  if (draft.approved) {
    return (
      <div className="cc-appear mt-4 flex flex-wrap items-center gap-2">
        <span className="cc-pop inline-flex items-center gap-1.5 rounded-md bg-violet-50 px-3 py-1.5 text-sm font-medium text-violet-700">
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

  const narrative = kind === "narrative";
  const writingOnly = v.photos === null;
  const answered = (group: "writing" | "photos", verdict: "yes" | "no") => (
    <p className="cc-rise flex items-center gap-1.5 px-1 text-sm text-stone-700" role="status">
      {verdict === "yes" ? <CheckIcon className="h-4 w-4 text-violet-600" /> : <RetryIcon className="h-4 w-4 text-stone-500" />}
      {verdict === "yes"
        ? group === "writing"
          ? "You said yes to the writing."
          : "You kept these photos."
        : group === "writing"
          ? "The writing is being changed."
          : "Other photos are being chosen."}
    </p>
  );
  const pair = (yes: string, no: string, onYesClick: () => void, onNoClick: () => void, what: string, keys: boolean) => (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="yes"
        className="min-h-11"
        disabled={busy}
        aria-label={`${yes} (${what})`}
        aria-keyshortcuts={keys ? "P" : undefined}
        onClick={onYesClick}
      >
        {keys && <KeyChip>P</KeyChip>}
        {yes}
      </Button>
      <Button className="min-h-11" disabled={busy} aria-label={`${no} (${what})`} aria-keyshortcuts={keys ? "X" : undefined} onClick={onNoClick}>
        {keys && <KeyChip>X</KeyChip>}
        {no}
      </Button>
    </div>
  );

  return (
    <div className="cc-appear mt-4 space-y-4 rounded-xl border border-stone-200 bg-stone-50 p-3 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 pt-2 text-xs text-stone-600">
          <MicIcon className="h-3.5 w-3.5" />
          <span>
            Tap, say yes or no<span className="hidden sm:inline">, or press P or X</span>
          </span>
        </p>
        <Menu
          label="More options for this draft"
          items={[
            { label: "Copy", icon: <CopyIcon />, onSelect: () => void copyText(getText()).catch(() => undefined) },
            {
              label: actions.busy === `generate:${kind}` ? "Writing…" : "Write it again",
              icon: <RetryIcon />,
              disabled: busy,
              onSelect: () => void actions.generate(kind),
            },
            { label: "Review part by part", icon: <PartsIcon />, disabled: busy, onSelect: onMore },
          ]}
        />
      </div>

      <div className="space-y-2">
        {v.writing === "yes" || v.writing === "no" ? (
          answered("writing", v.writing)
        ) : (
          <>
            <CompanionLine>
              {narrative ? (
                <>
                  Here&apos;s the story. <b className="font-medium text-violet-700">Does it read right?</b>
                </>
              ) : (
                <b className="font-medium text-violet-700">Does this sound like you?</b>
              )}
            </CompanionLine>
            {pair(
              narrative ? yesLabel : "Yes, sounds like me",
              "Not quite",
              () => void (writingOnly ? yesAll() : yesTo("writing")),
              () => setWritingNo(true),
              "the writing",
              reviewActive && keyTarget === "writing",
            )}
          </>
        )}
      </div>

      {v.photos !== null && (
        <div className="cc-rise space-y-2">
          {v.photos === "yes" || v.photos === "no" ? (
            answered("photos", v.photos)
          ) : (
            <>
              <CompanionLine>
                <b className="font-medium text-violet-700">Do these photos tell the story?</b>
              </CompanionLine>
              {pair("Yes, keep them", "Try other photos", () => void yesTo("photos"), () => void noToPhotos(), "the photos", reviewActive && keyTarget === "photos")}
            </>
          )}
        </div>
      )}

      {askBox.mounted && (
        <div className={`${askBox.leaving ? "cc-sink" : "cc-rise"} space-y-2 rounded-md border border-stone-200 bg-surface p-3`}>
          <label className="block" htmlFor={`why-${kind}`}>
            <CompanionLine className="text-sm">
              What should change? <span className="text-stone-600">(optional)</span>
            </CompanionLine>
          </label>
          <GrowingTextarea
            id={`why-${kind}`}
            autoFocus
            className={`${inputClass} min-h-14`}
            placeholder="Say it or type it. For example: shorter, and mention the vows."
            value={reason}
            maxLength={1000}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CHANGES.map((quick) => (
              <button
                key={quick}
                type="button"
                className="min-h-11 rounded-md border border-stone-300 bg-surface px-3 text-sm text-stone-700 hover:bg-stone-100 sm:min-h-8 sm:text-xs"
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
    </div>
  );
}

/* ----------------------------------------------------------------- story */

/**
 * The short story of the shoot. Everything else is written from it, so it is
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
  const hasContext = hasMaterial(project);
  const generating = actions.busy === "generate:narrative";
  const approved = !!draft?.approved;
  const expanded = !approved || open;
  // The story folds away (when approved, or on Hide) and unfolds (on View) instead of snapping.
  const story = usePresence(expanded, 400);
  const [quietOpen, setQuietOpen] = useState(expanded);
  if (!expanded && quietOpen) setQuietOpen(false);

  return (
    <section className="glass rounded-2xl p-4 sm:p-5" aria-label="The story">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-medium text-stone-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-violet-50 text-violet-700">
            <StoryIcon />
          </span>
          The story
        </h2>
        {draft && (
          <span key={approved ? "approved" : "waiting"} className="cc-rise flex items-center gap-1.5 text-xs text-stone-500">
            <StatusDot status={statusOf(project, "narrative")} />
            {approved ? "Approved" : "Waiting for you"}
          </span>
        )}
      </div>

      {!draft && !generating && (
        <div className="cc-rise mt-3 space-y-3">
          <Hint>
            Everything is written from a short story of the shoot, built from your photos and notes. You check it once,
            then the social post, blog post and reel script are written from it.
          </Hint>
          {!hasContext && (
            <p className="cc-rise text-sm text-stone-700">
              Start by adding photos and a note or two about the shoot.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!hasContext ? (
              <Button variant="primary" onClick={onOpenSheet}>
                <PhotoStackIcon /> Add photos and notes
              </Button>
            ) : (
              <Button variant="primary" disabled={actions.busy !== null} onClick={() => actions.generate("narrative")}>
                Write the story
              </Button>
            )}
          </div>
        </div>
      )}

      {generating && (
        <div className="cc-rise mt-3">
          <Writing what="story" />
        </div>
      )}

      {draft && !generating && (
        <>
          {!story.mounted ? (
            <button
              type="button"
              className="cc-appear mt-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50 px-3 text-left text-sm text-stone-600 hover:bg-stone-100 sm:min-h-10"
              aria-expanded={false}
              onClick={() => setOpen(true)}
            >
              <span>
                <span className="font-medium text-stone-900">Story</span> · approved
              </span>
              <span className="font-medium text-violet-700">View</span>
            </button>
          ) : (
            <div className={story.leaving ? "cc-fold" : quietOpen ? "cc-rise" : "cc-unfold"} aria-hidden={story.leaving || undefined}>
              <div>
              {!approved && (
                <p className="cc-rise mt-2 text-sm text-stone-600">
                  Check it reads right. Saying yes writes your social post, blog post and reel script from it.
                </p>
              )}
              <GrowingTextarea
                className={`${inputClass} mt-3 min-h-40 text-base leading-[26px] sm:text-base`}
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
              <Disclosure label="What the companion first wrote, and what it drew on">
                <ul className="mt-2 space-y-3 border-l-2 border-stone-200 pl-3">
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
              </Disclosure>
              {approved && (
                <Button variant="quiet" className="cc-rise mt-2" onClick={() => setOpen(false)}>
                  Hide the story
                </Button>
              )}
              <ReviewCard
                project={project}
                actions={actions}
                kind="narrative"
                yesLabel={approved ? "Yes" : "Yes, write the drafts"}
                onYes={approved ? undefined : onApprove}
                onMore={() => setSuggesting(true)}
                getText={() => draft.text}
              />
              </div>
            </div>
          )}
          <Collapsible open={suggesting}>
            <FeedbackPanel project={project} actions={actions} kind="narrative" open onOpenChange={setSuggesting} />
          </Collapsible>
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
            className="h-24 w-24 rounded-xs bg-[var(--photo-mat)] object-cover sm:h-28 sm:w-28"
          />
          <span className="absolute left-1.5 top-1.5 rounded-sm bg-black/55 px-1.5 text-[11px] font-medium text-white">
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
      <PostPreview
        caption={draft.postCaption}
        photoIds={draft.slides.map((s) => s.photoId).filter((id): id is string => !!id)}
        photoSrc={(id) => thumbUrl(project, id)}
        author={actions.creatorName ?? "You"}
      />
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
      <details className="rounded-xl border border-stone-200 bg-surface p-3">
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
              <li key={index} className="flex gap-3 rounded-xl border border-stone-200 bg-surface p-3">
                <div className="w-20 shrink-0 space-y-1 sm:w-24">
                  {slide.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(project, slide.photoId)}
                      alt={`Slide ${index + 1}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-square w-full rounded-xs object-cover"
                    />
                  ) : (
                    <div className="cc-rise flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-stone-300 text-xs text-stone-500">
                      No photo
                    </div>
                  )}
                  <select
                    className="min-h-11 w-full rounded-lg border border-stone-300 bg-surface px-1 text-sm sm:min-h-8 sm:text-xs"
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
      <details className="rounded-xl border border-stone-200 bg-surface p-3">
        <summary className="min-h-8 cursor-pointer text-sm font-medium text-stone-800 sm:min-h-0">
          Edit the shots ({draft.shots.length}, about {Math.round(total)} seconds)
        </summary>
        <ol className="mt-3 space-y-3">
          {draft.shots.map((shot, index) => {
            const setShot = (next: Partial<ReelShot>) =>
              setShots(draft.shots.map((s, i) => (i === index ? { ...s, ...next } : s)));
            return (
              <li key={index} className="flex gap-3 rounded-xl border border-stone-200 bg-surface p-3">
                <div className="w-20 shrink-0 space-y-1">
                  {shot.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(project, shot.photoId)}
                      alt={`Shot ${index + 1}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[9/16] w-full rounded-xs object-cover"
                    />
                  ) : (
                    <div className="cc-rise flex aspect-[9/16] w-full items-center justify-center rounded-lg border border-dashed border-stone-300 text-xs text-stone-500">
                      No photo
                    </div>
                  )}
                  <select
                    className="min-h-11 w-full rounded-lg border border-stone-300 bg-surface px-1 text-sm sm:min-h-8 sm:text-xs"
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
          Write the {tab.noun}
        </Button>
        {kind !== "blog" && project.photos.length === 0 && <Hint>Add at least one photo first.</Hint>}
      </div>
    );
  }
  const getText = () =>
    kind === "carousel" ? carouselToText(project) : kind === "reel" ? reelToText(project) : blogToMarkdown(project);
  return (
    <div className="cc-appear">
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
      <Collapsible open={suggesting}>
        <FeedbackPanel project={project} actions={actions} kind={kind} open onOpenChange={setSuggesting} />
      </Collapsible>
    </div>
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
  const active = chosen ?? defaultTab(project);
  const setChosen = onChoose;
  const locked = !project.narrative?.approved;
  const tabList = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  // The highlight sits under the chosen tab and glides when you switch. It
  // jumps into place the first time, so nothing moves when the page opens.
  useLayoutEffect(() => {
    const list = tabList.current;
    const highlight = pill.current;
    if (!list || !highlight || locked) return;
    const place = () => {
      const tab = list.querySelector<HTMLElement>(`[data-kind="${active}"]`);
      if (!tab) return;
      highlight.style.width = `${tab.offsetWidth}px`;
      highlight.style.transform = `translateX(${tab.offsetLeft}px)`;
    };
    place();
    const glide = setTimeout(() => highlight.setAttribute("data-glide", ""), 50);
    window.addEventListener("resize", place);
    return () => {
      clearTimeout(glide);
      window.removeEventListener("resize", place);
    };
  }, [active, locked]);

  return (
    <section className="glass rounded-2xl p-3 sm:p-4" aria-label="Drafts">
      <div ref={tabList} role="tablist" aria-label="Drafts" className="relative flex gap-1">
        <span
          ref={pill}
          aria-hidden
          className={`absolute top-0 bottom-0 left-0 rounded-md bg-violet-50 ${locked ? "hidden" : ""}`}
          style={{ width: 0 }}
        />
        {DRAFT_TABS.map(({ kind, label, Icon }) => {
          const selected = kind === active;
          const status = statusOf(project, kind);
          return (
            <button
              key={kind}
              type="button"
              role="tab"
              data-kind={kind}
              aria-selected={selected}
              aria-controls={`panel-${kind}`}
              disabled={locked}
              onClick={() => startTransition(() => setChosen(kind))}
              className={`relative inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm transition-colors duration-500 disabled:opacity-50 sm:min-h-9 ${
                selected && !locked ? "font-semibold text-violet-700" : "font-medium text-stone-600 hover:bg-stone-100"
              }`}
            >
              <Icon className="h-[17px] w-[17px]" />
              {label}
              {status === "approved" && <CheckIcon className="cc-pop h-3.5 w-3.5 text-violet-600" />}
              <span className="sr-only">
                {status === "approved" ? " (approved)" : status === "review" ? " (waiting for you)" : " (not written yet)"}
              </span>
            </button>
          );
        })}
      </div>

      {locked ? (
        <p className="cc-rise mt-3 px-1 text-sm text-stone-600">Your drafts are written once you say yes to the story.</p>
      ) : (
        <div id={`panel-${active}`} role="tabpanel" className="cc-rise mt-3 px-1 pb-1">
          {/* The old draft fades out as the new one slides in after the highlight. */}
          <ViewTransition key={active} enter="cc-pane" exit="cc-pane" default="none">
            <div>
              <DraftBody project={project} actions={actions} kind={active} />
            </div>
          </ViewTransition>
        </div>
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
