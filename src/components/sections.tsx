"use client";

import { startTransition, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PaneSwap } from "./PaneSwap";
import { ApiError, api, copyText, downloadText, jsonRequest, resizeImage, sendDirect, snapshotFiles } from "@/lib/client";
import { verdicts } from "@/lib/components";
import { keyContextFromEvent, verdictKey } from "@/lib/verdictKeys";
import { reduceMotion, singleKeys } from "@/lib/access";
import { useAccess } from "@/lib/useAccess";
import { approvedCount, blogToMarkdown, buildExportMarkdown, carouselToText, checkTextOf, hasMaterial, isStale, postsToWrite, reelToText } from "@/lib/drafts";
import { minutesBetween } from "@/lib/recording";
import { BEAT_ROLES, CAMERA_MOVES, POST_FRAMES, playableFailure, type PhotoFocus, type DraftKind, type OutputKind, type NoteTranscription, type Project, type ReelContent, type ReelShot } from "@/lib/types";
import { contextOf, findUnconfirmedInProject, type Flag } from "@/lib/verify";
import { PLATFORM_RULES, cleanPlatforms, mediaProblems, type MediaItem, type Platform } from "@/lib/platforms";
import { FRAME_CSS, FRAME_NAMES, FRAME_RATIO, fitCaption, focusOf, frameOf, needsOwnCaption } from "@/lib/postFrame";
import { isVideoItem, photoUrl, socialPostOf } from "@/lib/socialPost";
import { collaboratorsOf, creditsLine } from "@/lib/credits";
import { STORY_APPS, STORY_RATIO, type PostFormat } from "@/lib/postTo";
import { learnedFromEdits } from "@/lib/lessonView";
import { squareAdded, squareAdding } from "@/lib/yourSquare";
import type { WorkspaceActions } from "./Workspace";
import { FeedbackPanel } from "./FeedbackPanel";
import { BlogIcon, CheckIcon, EditIcon, LearnIcon, PhotoStackIcon, ReelIcon, RetryIcon, SocialIcon, StoryIcon, ThinkingFrame } from "./icons";
import { Collapsible, CompanionLine, Disclosure } from "./brand";
import { CopyForWebsite } from "./DraftPreviews";
import { SeoPack } from "./SeoPack";
import { PlaceExtras } from "./PlaceExtras";
import { SitePreview } from "./site/SitePreview";
import { TikTokPreview, type TikTokJump } from "./TikTokPreview";
import { beatStarts, CAMERA_NAMES, coverPhotoOf, isCamera, splitOldCover, isRole, ROLE_NAMES } from "@/lib/beats";
import { PLATFORMS_EVENT, PostPreview } from "./PostPreview";
import { VideoTile, type PlayableResult, type PreviewMediaMeta } from "./PlayableVideo";
import { SchedulePost } from "./SchedulePost";
import { CopyCaption, PostToApp } from "./PostToApp";
import { RESUME_VOICE_EVENT, openFilePicker } from "./VoiceBar";
import { isVideoFile, prepareVideoPoster } from "@/lib/videoClient";
import { isZipFile, photosFromZip, zipNote } from "@/lib/zip";
import { mayPost } from "@/lib/okToPost";
import { useLeavingList, usePresence } from "./usePresence";
import { Badge, Button, Card, GrowingTextarea, Hint, Seg, inputClass } from "./ui";
import { VoiceNote } from "./VoiceNote";
import { Marked } from "./companion/TipMarks";
import { startWork, toast } from "@/lib/companion/status";

/**
 * The pieces of the shoot page, laid out by Workspace.tsx. Each one gets the shoot and the
 * WorkspaceActions it may use. In the order they appear in this file:
 *
 * - photos / context: step 1, Photos and notes (adding photos, notes, confirmed details); see ShootMaterial.tsx
 * - shared draft UI: status dots, copy buttons, the "not in your details" list, the review card
 *   with Yes / Change / Skip for a draft's writing and photos, suggested details
 * - start: the card that writes the first drafts
 * - story: the story of the shoot, which every post is written from
 * - carousel: the social post's photos, crop and cover, and its caption per platform
 * - desk: the two sides every draft shares: how it will look, and its words with the decision
 * - blog, reel: the blog post's fields and the TikTok's beats and cover
 * - tabs: which draft is on screen and how far along each is
 * - export: copying or downloading the approved posts
 */

/** Must match MAX_PHOTOS in lib/store. */
export const MAX_PHOTOS = 12;

interface SectionProps {
  project: Project;
  actions: WorkspaceActions;
}


/** For sharing/posting: videos use the untouched original clip; photos use the working image for cropping. */
const shareMediaUrl = (project: Project, photoId: string) => {
  const item = project.photos.find((p) => p.id === photoId);
  return isVideoItem(item) ? `${photoUrl(project, photoId)}/original` : photoUrl(project, photoId);
};
/**
 * Asks the server for a video's copy that plays in every browser. One
 * request per video at a time, however many previews ask.
 */
const making = new Map<string, Promise<PlayableResult>>();
export function requestPlayable(project: Project, photoId: string, retry = false): Promise<PlayableResult> {
  const key = `${project.id}/${photoId}`;
  const running = making.get(key);
  if (running) return running;
  const request = api<{ project: Project }>(`${photoUrl(project, photoId)}/playable`, jsonRequest("POST", { retry }))
    .then(({ project: saved }): PlayableResult => {
      const playable = saved.photos.find((p) => p.id === photoId)?.playable;
      if (playable && "bytes" in playable) return { src: playableUrl(project, photoId, playable.madeAt) };
      return { failed: playableFailure(playable) ?? "unavailable" };
    })
    .catch((error: unknown): PlayableResult => ({ failed: "unavailable", message: error instanceof ApiError ? error.message : undefined }))
    .finally(() => making.delete(key));
  making.set(key, request);
  return request;
}
const playableUrl = (project: Project, photoId: string, madeAt: string) =>
  `${photoUrl(project, photoId)}/playable?v=${encodeURIComponent(madeAt)}`;

/** Media info for every previewer (social, TikTok, blog) so uploaded videos play inline. */
const mediaInfoFor =
  (project: Project) =>
  (photoId: string): PreviewMediaMeta | null => {
    const item = project.photos.find((p) => p.id === photoId);
    if (!item) return null;
    if (isVideoItem(item)) {
      const playable = item.playable;
      return {
        kind: "video",
        videoSrc: item.original ? `${photoUrl(project, photoId)}/original?inline=1` : undefined,
        playableSrc: playable && "bytes" in playable ? playableUrl(project, photoId, playable.madeAt) : undefined,
        playableFailed: playableFailure(playable),
        makePlayable: item.original ? (retry) => requestPlayable(project, photoId, retry) : undefined,
        downloadSrc: item.original ? `${photoUrl(project, photoId)}/original` : undefined,
        durationSeconds: item.durationSeconds,
        name: item.original?.name || item.originalName,
      };
    }
    return { kind: "image", name: item.originalName };
  };
/** The small on-screen version; the server falls back to the full photo for older uploads. */
const thumbUrl = (project: Project, photoId: string) => `${photoUrl(project, photoId)}?size=thumb`;
/** The sharpest version for the post previews (the original when the browser can show it). */
const displayUrl = (project: Project, photoId: string) => `${photoUrl(project, photoId)}?size=display`;

/** Must stay under MAX_THUMB_BYTES in lib/store. */
const THUMB_EDGE = 640;
const THUMB_LIMIT = 300 * 1024;

/** Where the post buttons would be, on a shoot the client said not to post. */
function NotOkToPost() {
  return <Hint>This shoot is set to Don&apos;t post, so there&apos;s no posting from it. Change OK to post? under Photos and notes if the client agrees.</Hint>;
}

/* ---------------------------------------------------------------- photos */

export function PhotosSection({
  project,
  actions,
  onError,
}: SectionProps & { onError: (message: string) => void }) {
  // Photos you remove fade out instead of vanishing.
  const photoRows = useLeavingList(project.photos, (photo) => photo.id);
  const input = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const remaining = MAX_PHOTOS - project.photos.length;

  async function upload(files: FileList | File[] | null) {
    await uploadPhotos(project, actions, files, onError);
    if (input.current) input.current.value = "";
    if (videoInput.current) videoInput.current.value = "";
    window.dispatchEvent(new CustomEvent(RESUME_VOICE_EVENT));
  }

  return (
    <Card guide="photos-card" title="Photos & videos" aside={<Badge tone="neutral">{project.photos.length} of {MAX_PHOTOS}</Badge>}>
      <Hint>
        Photos or videos from the shoot (all camera &amp; phone formats supported). Type or say who&apos;s in each one so I get their names right.
      </Hint>
      {project.photos.length > 0 && (
        <ul className="cc-rise mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photoRows.map(({ item: photo, key, leaving }, index) => (
            <li
              key={key}
              className={`${leaving ? "cc-sink pointer-events-none" : "cc-slide-in"} space-y-2`}
              style={{ animationDelay: leaving ? undefined : `${Math.min(index % 8, 7) * 140}ms` }}
            >
              <div className="relative overflow-hidden rounded-xs bg-stone-900">
                {isVideoItem(photo) && photo.original && mediaInfoFor(project)(photo.id) ? (
                  <div className="aspect-[4/3] w-full">
                    <VideoTile media={mediaInfoFor(project)(photo.id)!} poster={thumbUrl(project, photo.id)} />
                  </div>
                ) : (
                  <>
                    {/* Local, user-uploaded images served by this app's own API. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={thumbUrl(project, photo.id)}
                      alt={photo.description || `${isVideoItem(photo) ? "Video" : "Photo"} ${index + 1}: ${photo.originalName}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[4/3] w-full rounded-xs object-cover"
                    />
                    {isVideoItem(photo) && (
                      <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 fs-10 font-semibold uppercase tracking-wider text-white">
                        Video{photo.durationSeconds ? ` · ${photo.durationSeconds}s` : ""}
                      </span>
                    )}
                  </>
                )}
              </div>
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
                    delete draft.photos[index].descriptionFrom;
                  });
                }}
              />
              {photo.descriptionFrom && photo.description && (
                <p className="cc-rise text-xs text-stone-500">
                  From your {photo.descriptionFrom === "resolve" ? "Resolve" : "Lightroom"} tags. Edit it if it&apos;s wrong.
                </p>
              )}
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
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <input
          ref={input}
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          className="hidden"
          onChange={(event) => {
            const chosen = Array.from(event.target.files ?? []);
            void snapshotFiles(chosen).then(upload);
          }}
        />
        <Button
          variant={project.photos.length === 0 ? "primary" : "secondary"}
          disabled={remaining <= 0 || actions.busy !== null}
          data-file-picker
          onClick={() => openFilePicker(input.current)}
        >
          <PhotoStackIcon /> {actions.busy === "upload" ? "Adding media…" : "Add photos"}
        </Button>
        <input
          ref={videoInput}
          type="file"
          accept={VIDEO_ACCEPT}
          multiple
          className="hidden"
          onChange={(event) => {
            const chosen = Array.from(event.target.files ?? []);
            void snapshotFiles(chosen).then(upload);
          }}
        />
        <Button
          variant="secondary"
          disabled={remaining <= 0 || actions.busy !== null}
          data-file-picker
          onClick={() => openFilePicker(videoInput.current)}
        >
          Add videos
        </Button>
        <span className="text-sm text-stone-600">
          {remaining <= 0 ? `That's the most a shoot can have (${MAX_PHOTOS}).` : "or drop them anywhere on this page"}
        </span>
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
  const saveVoiceNote = async (text: string, transcription: NoteTranscription) => {
    await actions.run("voice:save", () =>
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
  };
  const used = new Set(project.details.map((d) => d.label.trim().toLowerCase()));

  return (
    <Card guide="notes-card" title="Your notes and details">
      <div className="space-y-6">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="font-medium text-stone-900">Your notes</h3>
          </div>
          <Hint>What you remember that the photos don’t show. Write it like you’d tell a friend.</Hint>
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
            <p className="cc-rise mt-3 rounded-md bg-violet-50 px-3 py-2 text-sm text-violet-900">
              A few sentences in your own words make the biggest difference.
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
            review
          />
        </div>

        <div>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="font-medium text-stone-900">Facts to get right</h3>
          </div>
          <Hint>Names, the venue, the date. I only state something as fact when it’s here.</Hint>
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
                {detail.source === "lightroom" && (
                  <span className="shrink-0 text-xs text-stone-500 sm:self-center">From Lightroom</span>
                )}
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
      </div>
    </Card>
  );
}

/* ------------------------------------------------------- shared draft UI */

export type { OutputKind } from "@/lib/types";

export const DRAFT_TABS: { kind: OutputKind; label: string; noun: string; Icon: typeof SocialIcon; tint: string }[] = [
  { kind: "carousel", label: "Post", noun: "social post", Icon: SocialIcon, tint: "bg-stone-100 text-stone-700" },
  { kind: "blog", label: "Blog", noun: "blog post", Icon: BlogIcon, tint: "bg-stone-100 text-stone-700" },
  { kind: "reel", label: "TikTok", noun: "TikTok", Icon: ReelIcon, tint: "bg-stone-100 text-stone-700" },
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
    <svg viewBox="0 0 12 12" fill="none" strokeWidth={1.6} strokeLinecap="round" aria-hidden className="cc-icon h-3 w-3 shrink-0">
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

/**
 * Names and numbers in a draft that aren't in the photographer's details or
 * notes, so the AI may have got them wrong. Shown as one clear box, each with
 * the sentence it's in, to settle before approving.
 */
function UnconfirmedList({
  project,
  actions,
  flags,
  source,
  id,
}: SectionProps & { flags: Flag[]; source: string; id?: string }) {
  // Names you confirm or dismiss fade out of the list.
  const rows = useLeavingList(flags, (flag) => `${flag.kind}:${flag.phrase}`);
  const box = usePresence(flags.length > 0, 280);
  if (!box.mounted || rows.length === 0) return null;
  const count = flags.length;
  const confirm = (phrase: string) => {
    const details = [
      ...project.details,
      { id: crypto.randomUUID(), label: "Confirmed in review", value: phrase, source: "manual" as const },
    ];
    actions.edit({ details: details.map(({ id: d, label, value }) => ({ id: d, label, value })) }, (draft) => {
      draft.details = details;
    });
  };
  const dismiss = (phrase: string) => {
    const ignoredFlags = [...(project.ignoredFlags ?? []), phrase];
    actions.edit({ ignoredFlags }, (draft) => {
      draft.ignoredFlags = ignoredFlags;
    });
  };
  return (
    <section
      id={id}
      aria-label="Details to check"
      className={`${box.leaving ? "cc-sink" : "cc-rise"} mt-4 scroll-mt-24 rounded-xl border-2 border-[var(--peri)] bg-[var(--peri-tint)] p-3 sm:p-4`}
    >
      <p className="text-sm font-semibold text-stone-900">
        {count === 0 ? "All checked" : `Check ${count === 1 ? "this" : `these ${count}`} before you approve`}
      </p>
      <p className="mt-0.5 text-sm text-stone-700">
        {count === 1 ? "It isn't" : "They aren't"} in your notes or details, so I may have got{" "}
        {count === 1 ? "it" : "them"} wrong.
      </p>
      <ul className="mt-3 space-y-2">
        {rows.map(({ item: flag, key, leaving }) => {
          const context = contextOf(source, flag.phrase);
          return (
            <li
              key={key}
              className={`${leaving ? "cc-sink pointer-events-none" : "cc-rise"} rounded-lg border border-stone-200 bg-surface p-3`}
            >
              <p className="text-sm text-stone-700">
                {context ? (
                  <>
                    {context.before}
                    <mark className="rounded-xs bg-amber-100 px-0.5 font-semibold text-stone-900">{flag.phrase}</mark>
                    {context.after}
                  </>
                ) : (
                  <mark className="rounded-xs bg-amber-100 px-0.5 font-semibold text-stone-900">{flag.phrase}</mark>
                )}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button onClick={() => confirm(flag.phrase)}>
                  <CheckIcon className="h-4 w-4" /> It&apos;s right
                </Button>
                <Button variant="quiet" onClick={() => dismiss(flag.phrase)}>
                  Not a {flag.kind === "number" ? "fact" : "name"}
                </Button>
                <span className="text-xs text-stone-500">Wrong? Edit it out of the text above.</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function StaleNotice({ project, actions, kind }: SectionProps & { kind: OutputKind }) {
  if (!isStale(project, kind)) return null;
  return (
    <div className="cc-rise mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-700">
      <span>You changed the story since this was written.</span>
      <Button variant="quiet" disabled={actions.busy !== null} onClick={() => void actions.generate(kind)}>
        <RetryIcon /> Rewrite from it
      </Button>
    </div>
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
  /** Approve even with a typo left (he already said so once). */
  anyway?: boolean;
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
): Promise<boolean> {
  // True when it went through: the rewrite came back, or the draft was approved.
  const v = verdicts(project, kind);
  const photos = v.photos === null ? undefined : decision.photos;
  // About to approve with a typo still in it: he stops you once, with the fix and Approve anyway.
  // Only when this answer approves the whole draft (a yes to the photos alone, with the writing still waiting, doesn't).
  const rejecting = decision.writing === "no" || photos === "no";
  const approves = (decision.writing === "yes" || v.writing === "yes") && (v.photos === null || photos === "yes" || v.photos === "yes");
  if (!rejecting && approves && !decision.anyway && kind !== "narrative" && actions.holdApproval?.(kind, () => void decide(project, actions, kind, { ...decision, anyway: true }, onYes))) {
    return false;
  }
  const feedback = (group: "writing" | "photos", verdict: "approve" | "reject", text = "") =>
    actions.run(`feedback:${kind}`, () =>
      api<{ project: Project }>(`/api/projects/${project.id}/feedback`, jsonRequest("POST", { kind, component: group, verdict, text })),
    );
  if (decision.writing === "yes") await feedback("writing", "approve");
  if (photos === "yes") await feedback("photos", "approve");
  if (decision.writing === "no") await feedback("writing", "reject", decision.reason ?? "");
  if (photos === "no") await feedback("photos", "reject");
  if (decision.writing === "no" || photos === "no") {
    return actions.run(`revise:${kind}`, () =>
      api<{ project: Project }>(`/api/projects/${project.id}/revise`, jsonRequest("POST", { kind })),
    );
  }
  const writingYes = decision.writing === "yes" || v.writing === "yes";
  const photosYes = v.photos === null || photos === "yes" || v.photos === "yes";
  if (!writingYes || !photosYes) return false;
  await (onYes ? onYes() : actions.setApproved(kind, true));
  return true;
}


/**
 * Just after approving an edited draft: what the edits taught, in one line,
 * with a way to forget it. It is already in use for the next draft.
 */
function LessonNote({ kind, actions }: { kind: DraftKind; actions: WorkspaceActions }) {
  const lesson = actions.lessons[kind] ?? null;
  const box = usePresence(lesson !== null, 280);
  const [shown, setShown] = useState(lesson);
  if (lesson && lesson !== shown) setShown(lesson);
  if (!box.mounted || !shown) return null;
  return (
    <p
      role="status"
      className={`${box.leaving ? "cc-sink" : "cc-rise"} flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-violet-50 px-3 py-2 text-sm text-stone-800`}
    >
      <LearnIcon className="h-4 w-4 shrink-0 text-violet-700" />
      <span>
        Learned from your edits: <span className="font-medium">“{shown.text}”</span> I&apos;ll use it from now on.
      </span>
      <button
        type="button"
        className="min-h-11 font-medium text-violet-700 underline sm:min-h-0"
        onClick={() => void actions.undoLesson(kind)}
      >
        Undo
      </button>
    </p>
  );
}

/**
 * On a draft written with lessons from earlier edits: says so quietly, with
 * a way to stop using one for this shoot (a lesson still being tried is
 * then dropped altogether).
 */
function UsingLessons({ project, actions, kind }: SectionProps & { kind: DraftKind }) {
  const excluded = new Set(project.excludedPreferences ?? []);
  const used = new Set(project[kind]?.usedPreferences ?? []);
  const lessons = actions.preferences.filter((p) => used.has(p.id) && !excluded.has(p.id) && learnedFromEdits(p));
  if (lessons.length === 0) return null;
  const drop = (id: string) =>
    actions.run(`feedback:${kind}`, () =>
      api<{ project: Project }>(`/api/projects/${project.id}/feedback`, jsonRequest("POST", { kind, contradict: id })),
    ).then(() => actions.refreshLearning());
  return (
    <ul className="cc-rise space-y-1 px-1 text-xs text-stone-600">
      {lessons.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center gap-x-2">
          <LearnIcon className="h-3.5 w-3.5 shrink-0 text-violet-700" />
          <span>Using what I learned from your edits: “{p.text}”</span>
          <button
            type="button"
            className="min-h-11 font-medium text-violet-700 underline sm:min-h-0"
            disabled={actions.busy !== null}
            onClick={() => void drop(p.id)}
          >
            Don&apos;t use this
          </button>
        </li>
      ))}
    </ul>
  );
}

/** After approving: the next draft waiting for the photographer, if any. */
function nextStep(
  project: Project,
  kind: OutputKind,
  onChoose?: (kind: OutputKind) => void,
): { label: string; go: () => void } | null {
  if (!onChoose) return null;
  const waiting = DRAFT_TABS.find((t) => t.kind !== kind && statusOf(project, t.kind) === "review");
  return waiting ? { label: `Next: the ${waiting.noun}`, go: () => onChoose(waiting.kind) } : null;
}

/** The A, C or S hint on a review button. Desktop only: phones have no keys. Gone when the keys are turned off. */
function KeyChip({ children }: { children: ReactNode }) {
  const { keys } = useAccess();
  if (!keys) return null;
  return (
    <kbd aria-hidden className="hidden sm:inline">
      {children}
    </kbd>
  );
}

/**
 * The decision, as in the prototype: Approve (A), Change (C) and Skip for
 * now (S). Change asks what should change and offers to rewrite the words or
 * to try other photos. Copy, write again and part-by-part review are in the
 * menu. Spoken commands ("yes to the writing, no to the photos") still answer
 * the writing and photos separately, through decide().
 */
function ReviewCard({
  project,
  actions,
  kind,
  onMore,
  getText,
  next,
  skip,
  toCheck,
}: SectionProps & {
  kind: DraftKind;
  /** Opens the part-by-part panel. */
  onMore: () => void;
  getText: () => string;
  /** Where to go once this draft is approved. */
  next: { label: string; go: () => void } | null;
  /** Leaves this draft for later: the next one waiting, or the list. */
  skip: () => void;
  /** Names or numbers still to check in the box above. */
  toCheck: number;
}) {
  const draft = project[kind];
  const [changing, setChanging] = useState(false);
  const askBox = usePresence(changing, 280);
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState<"photos" | "writing" | null>(null);
  const v = verdicts(project, kind);
  const busy = actions.busy !== null;
  const hasPhotos = v.photos !== null;
  const looksGood = async () => {
    const approved = await decide(project, actions, kind, { writing: v.writing === "yes" ? undefined : "yes", photos: hasPhotos && v.photos !== "yes" ? "yes" : undefined });
    // He becomes a little "Approved · Undo" toast above your bar (Lively).
    if (approved) toast("Approved", () => void actions.setApproved(kind, false));
  };
  const otherPhotos = async () => {
    setWorking("photos");
    setChanging(false);
    // He becomes a work bar above your bar while he picks (Lively).
    const done = startWork("Picking other photos…");
    const ok = await decide(project, actions, kind, { photos: "no" }).catch(() => false);
    done(ok ? "Done. Here are the new photos." : null);
    setWorking(null);
  };
  const rewriteWriting = async () => {
    setWorking("writing");
    const done = startWork("Rewriting the words…");
    const ok = await decide(project, actions, kind, { writing: "no", reason: reason.trim() }).catch(() => false);
    done(ok ? "Done. Here's the new version." : null);
    setWorking(null);
    setChanging(false);
    setReason("");
  };
  const reviewActive = !!draft && !draft.approved && !working && !busy;

  // A, C and S (and the older P and X), re-attached on every render so they always act on what is on screen.
  useEffect(() => {
    // Settings > Accessibility can turn the one-letter keys off.
    if (!reviewActive || !singleKeys()) return;
    const onKey = (event: KeyboardEvent) => {
      const intent = verdictKey(keyContextFromEvent(event, true));
      if (!intent || (changing && intent !== "no")) return;
      event.preventDefault();
      if (intent === "yes") void looksGood();
      else if (intent === "skip") skip();
      else setChanging(!changing);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!draft) return null;

  if (draft.approved) {
    return (
      <div className="grid gap-3">
        <div className="cc-appear cc-actions">
          <span className="cc-pop mr-auto inline-flex min-h-[46px] items-center gap-2 rounded-[13px] bg-violet-50 px-4 fs-15 font-semibold text-violet-700">
            <CheckIcon className="h-4 w-4" /> Approved
          </span>
          <Button variant="quiet" disabled={busy} onClick={() => actions.setApproved(kind, false)}>
            Undo approval
          </Button>
          <CopyButton getText={getText} />
          {next && (
            <Button variant="primary" size="lg" onClick={next.go}>
              {next.label}
            </Button>
          )}
        </div>
        <LessonNote kind={kind} actions={actions} />
      </div>
    );
  }

  if (working) return <Writing what={working === "photos" ? "new photo choice" : "changes"} />;

  return (
    <div data-guide="review" className="cc-appear grid gap-3">
      {toCheck > 0 && (
        <p className="cc-rise m-0 text-sm text-stone-700">
          <a href={`#check-${kind}`} className="font-medium text-violet-700 underline">
            {toCheck === 1 ? "1 detail" : `${toCheck} details`} to check
          </a>{" "}
          before you approve.
        </p>
      )}
      {/* One row, as in the Dec 9 preview: Skip, then Change, then Approve last (the way forward).
          On phones Change and Approve share the rest of the line. */}
      <div className="flex items-center gap-2">
        <Button variant="quiet" size="lg" disabled={busy} aria-keyshortcuts={reviewActive ? "S" : undefined} onClick={skip}>
          Skip
          {reviewActive && <KeyChip>S</KeyChip>}
        </Button>
        <span className="flex items-center gap-2 max-sm:flex-1 max-sm:[&>*]:flex-1">
        <Button
          size="lg"
          disabled={busy}
          aria-expanded={changing}
          aria-keyshortcuts={reviewActive ? "C" : undefined}
          onClick={() => setChanging(!changing)}
        >
          Change
          {reviewActive && <KeyChip>C</KeyChip>}
        </Button>
        <Button variant="yes" size="lg" data-approve="" disabled={busy} aria-keyshortcuts={reviewActive ? "A" : undefined} onClick={() => void looksGood()}>
          Approve
          {reviewActive && <KeyChip>A</KeyChip>}
        </Button>
        </span>
      </div>
      <UsingLessons project={project} actions={actions} kind={kind} />

      {askBox.mounted && (
        <div className={`${askBox.leaving ? "cc-sink" : "cc-rise"} grid gap-2.5`}>
          <label className="cc-mono" htmlFor={`why-${kind}`}>
            What should change?
          </label>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CHANGES.map((quick) => (
              <button
                key={quick}
                type="button"
                className="cc-chip"
                onClick={() => setReason((r) => (r.trim() ? `${r.replace(/\.?\s*$/, ".")} ${quick}.` : `${quick}.`))}
              >
                {quick}
              </button>
            ))}
          </div>
          <GrowingTextarea
            id={`why-${kind}`}
            autoFocus
            className={`${inputClass} min-h-14`}
            placeholder="Say it or type it. For example: shorter, and mention the vows."
            value={reason}
            maxLength={1000}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="cc-actions">
            <Button variant="quiet" onClick={() => setChanging(false)}>
              Cancel
            </Button>
            {hasPhotos && (
              <Button disabled={busy} onClick={() => void otherPhotos()}>
                Try other photos
              </Button>
            )}
            <Button variant="primary" disabled={busy} onClick={() => void rewriteWriting()}>
              Rewrite the words
            </Button>
          </div>
          {/* What the row's old ··· menu held: a fresh draft, or a look part by part. */}
          <p className="cc-hint m-0 flex flex-wrap gap-x-3 gap-y-1">
            <span>Or type or say it in the bar below. You can also just edit the words.</span>
            <button type="button" className="underline underline-offset-2" disabled={busy} onClick={() => void actions.generate(kind)}>
              Write it again from scratch
            </button>
            <button type="button" className="underline underline-offset-2" disabled={busy} onClick={onMore}>
              Review part by part
            </button>
            <button type="button" className="underline underline-offset-2" onClick={() => void copyText(getText()).catch(() => undefined)}>
              Copy it all
            </button>
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Facts found in the photographer's notes (Venue, Date, Client…), offered
 * as one-tap details. Nothing is a confirmed detail until Add is tapped.
 */
const NO_SUGGESTIONS: NonNullable<Project["suggestedDetails"]> = [];

export function SuggestedDetails({ project, actions }: SectionProps) {
  // A stable empty list: a new [] each render would make the list hook re-render forever.
  const list = project.suggestedDetails ?? NO_SUGGESTIONS;
  const rows = useLeavingList(list, (d) => d.id);
  const box = usePresence(list.length > 0, 280);
  if (!box.mounted || rows.length === 0) return null;
  const without = (id: string) => list.filter((d) => d.id !== id);
  const add = (item: (typeof list)[number]) => {
    const details = [...project.details, { id: crypto.randomUUID(), label: item.label, value: item.value, source: "conversation" as const }];
    const rest = without(item.id);
    actions.edit(
      { details: details.map(({ id, label, value }) => ({ id, label, value })), suggestedDetails: rest },
      (draft) => {
        draft.details = details;
        draft.suggestedDetails = rest;
      },
    );
  };
  const dismiss = (item: (typeof list)[number]) => {
    const rest = without(item.id);
    const dismissedSuggestions = [...(project.dismissedSuggestions ?? []), item.value];
    actions.edit({ suggestedDetails: rest, dismissedSuggestions }, (draft) => {
      draft.suggestedDetails = rest;
      draft.dismissedSuggestions = dismissedSuggestions;
    });
  };
  return (
    <section
      aria-label="Details from your notes"
      className={`${box.leaving ? "cc-sink" : "cc-rise"} cc-panel rounded-[18px] p-3 sm:p-4`}
    >
      <CompanionLine>
        <b className="font-medium text-violet-700">From your notes.</b> Add these as details?
      </CompanionLine>
      <ul className="mt-3 space-y-2">
        {rows.map(({ item, key, leaving }) => (
          <li
            key={key}
            className={`${leaving ? "cc-sink pointer-events-none" : "cc-rise"} flex flex-wrap items-center gap-2 rounded-lg border border-stone-200 bg-surface px-3 py-2`}
          >
            <span className="min-w-0 flex-1 text-sm text-stone-800">
              <span className="text-stone-500">{item.label}:</span> <span className="font-medium">{item.value}</span>
            </span>
            <Button onClick={() => add(item)}>
              <CheckIcon className="h-4 w-4" /> Add
            </Button>
            <Button variant="quiet" aria-label={`Don't add ${item.label}`} onClick={() => dismiss(item)}>
              Not right
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The kinds of photo the photo picker takes. Keep this image-only: mixing
 * video types into the same picker makes iOS stop converting iPhone HEIC
 * photos to JPEG (and on some browsers hides the photo library), which broke
 * photo uploads. Videos get their own picker (VIDEO_ACCEPT).
 */
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,image/x-adobe-dng,.dng";

/** The kinds of video the video picker takes. Drag-and-drop takes both. */
export const VIDEO_ACCEPT =
  "video/*,.mp4,.mov,.qt,.m4v,.webm,.mkv,.avi,.mts,.m2ts,.ts,.mxf,.3gp,.3g2,.wmv,.flv,.mpg,.mpeg,.ogv,.dv,.insv,.lrv,.braw,.r3d";

/** A file that is a photo: by type, or by name when the browser sends no type. */
export const isPhotoFile = (f: File) =>
  f.type.startsWith("image/") || /\.(jpe?g|png|webp|hei[cf]|dng)$/i.test(f.name);

/**
 * Adds photos and videos to a shoot. Photos get a resized working copy and
 * thumbnail; videos get a poster frame + thumbnail (in-browser when playable,
 * or server-side via ffmpeg) and their full-quality original is kept untouched
 * in storage, then transcribed/summarized for TikTok & social posts.
 */
export async function uploadPhotos(
  project: Project,
  actions: WorkspaceActions,
  files: FileList | File[] | null,
  onError: (message: string) => void,
): Promise<void> {
  const all = [...(files ?? [])];
  const list = all.filter((f) => isPhotoFile(f) || isVideoFile(f));
  const remaining = MAX_PHOTOS - project.photos.length;
  // A client gallery download (lib/zip.ts): its photos join the rest, spread from first to last when there are many.
  for (const zip of all.filter(isZipFile)) {
    if (list.length >= remaining) break;
    try {
      const { files: photos, total } = await photosFromZip(zip, remaining - list.length);
      list.push(...photos);
      if (total > photos.length) onError(zipNote(total, photos.length));
    } catch (error) {
      onError((error as Error).message);
    }
  }
  if (list.length === 0) return;
  if (remaining <= 0) return onError(`A shoot holds up to ${MAX_PHOTOS} items.`);
  if (list.length > remaining) {
    onError(`Only ${remaining} more ${remaining === 1 ? "item fits" : "items fit"}; the rest were skipped.`);
  }
  // Your tab in the bar fills as they go in (lib/yourSquare.ts).
  const batch = list.slice(0, remaining);
  let done = 0;
  squareAdding(0, batch.length);
  try {
    for (const file of batch) {
      await addOne(file);
      squareAdding(++done, batch.length);
    }
  } finally {
    squareAdded();
  }
  // He has a look at what's in the new media, quietly (shown next time the shoot opens).
  void api(`/api/projects/${project.id}/seen`, { method: "POST" }).catch(() => undefined);

  /** One photo or video: its working copy, then its untouched original. */
  async function addOne(file: File): Promise<void> {
    const isVideo = !isPhotoFile(file) && isVideoFile(file);
    await actions.run("upload", async () => {
      const form = new FormData();
      if (isVideo) {
        const prepared = await prepareVideoPoster(file);
        form.append("photo", prepared.working, `${file.name}.jpg`);
        if (prepared.thumb) form.append("thumb", prepared.thumb, "thumb.jpg");
        form.append("mediaKind", "video");
        if (prepared.durationSeconds) form.append("durationSeconds", String(prepared.durationSeconds));
      } else {
        const resized = await resizeImage(file);
        form.append("photo", resized, file.name);
        // A small copy for the screen. If it cannot be made, the full photo is shown instead.
        const thumb = await resizeImage(resized, THUMB_EDGE, 0.8).catch(() => null);
        if (thumb && thumb.size <= THUMB_LIMIT) form.append("thumb", thumb, "thumb.jpg");
      }
      const before = new Set(project.photos.map((p) => p.id));
      const added = await api<{ project: Project }>(`/api/projects/${project.id}/photos`, { method: "POST", body: form });
      project = added.project;
      const photo = added.project.photos.find((p) => !before.has(p.id));
      if (!photo) return added;
      try {
        const kept = await keepOriginal(added.project.id, photo.id, file);
        project = kept.project;
        if (isVideo) {
          const processed = await api<{ project: Project }>(
            `/api/projects/${added.project.id}/videos/process`,
            jsonRequest("POST", { photoId: photo.id }),
          ).catch(() => kept);
          project = processed.project;
          // The copy every browser can play is made in the background, so the upload isn't held up.
          void requestPlayable(processed.project, photo.id);
          return processed;
        }
        return kept;
      } catch (error) {
        // The poster/photo is in; only its full-quality copy is missing. Say so once, plainly.
        onError(originalProblem(file, error));
        return added;
      }
    });
  }
}

/** Sends a photo's untouched original straight to storage and records it. */
export async function keepOriginal(projectId: string, photoId: string, file: File): Promise<{ project: Project }> {
  const base = `/api/projects/${projectId}/photos/${photoId}/original`;
  const { target, mimeType } = await api<{ target: { url: string; headers: Record<string, string> }; mimeType: string }>(
    base,
    jsonRequest("POST", { name: file.name, type: file.type, size: file.size }),
  );
  await sendDirect(target, file);
  return api<{ project: Project }>(base, jsonRequest("PATCH", { name: file.name, type: mimeType }));
}

export function originalProblem(file: File, error: unknown): string {
  const name = `"${file.name}"`;
  if (error instanceof Error && error.message === "too-large") {
    return `${name} was added, but it's bigger than your storage plan takes in one file, so only the app's copy was kept.`;
  }
  if (error instanceof Error && error.message === "offline") {
    return `${name} was added, but the connection dropped before its full-quality original was kept.`;
  }
  return `${name} was added, but its full-quality original couldn't be kept.`;
}

/* ----------------------------------------------------------------- start */

/** What the companion is doing right now, while it writes the posts, and how far along it is. */
function writingStep(project: Project, actions: WorkspaceActions): { what: string; step: number; of: number } {
  const kinds = postsToWrite(project);
  const of = kinds.length + 1;
  if (actions.busy === "generate:narrative") return { what: "notes on the shoot", step: 1, of };
  const kind = DRAFT_TABS.find((t) => actions.busy === `generate:${t.kind}`)?.kind ?? kinds[0];
  const at = kinds.indexOf(kind);
  return { what: DRAFT_TABS.find((t) => t.kind === kind)?.noun ?? "post", step: (at < 0 ? 0 : at) + 2, of };
}

/** "your social post and blog post", for what this shoot will get. */
function postsPhrase(project: Project): string {
  const nouns = postsToWrite(project).map((k) => DRAFT_TABS.find((t) => t.kind === k)?.noun ?? k);
  if (nouns.length === 1) return `your ${nouns[0]}`;
  return `your ${nouns.slice(0, -1).join(", ")} and ${nouns.at(-1)}`;
}

/**
 * Step 2 of every shoot, under Photos and notes: one button writes the
 * posts. No story to approve first; the photographer checks the finished
 * posts instead.
 */
export function StartCard({
  project,
  actions,
  onOpenSheet,
}: SectionProps & { onOpenSheet: () => void }) {
  const ready = hasMaterial(project);
  const writing = actions.writingPosts || (actions.busy?.startsWith("generate:") ?? false);
  const { what, step, of } = writingStep(project, actions);
  const posts = postsPhrase(project);
  const first = DRAFT_TABS.find((t) => t.kind === postsToWrite(project)[0])?.noun ?? "post";
  const photos = project.photos.length;
  return (
    <section className="cc-card !block" aria-labelledby="start-title" data-guide="write-posts">
      <h2 id="start-title" className="m-0 mb-3 flex items-center gap-3 font-display fs-17 font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
        <span className="grid h-7 w-7 place-items-center rounded-[9px] bg-[var(--raised)] font-mono text-xs font-semibold text-[var(--ink)]" aria-hidden>
          2
        </span>
        <span>
          <span className="sr-only">Step 2: </span>Write your posts
        </span>
      </h2>
      {writing ? (
        <div className="cc-rise space-y-2">
          <Writing what={what} />
          <p className="px-1 text-xs text-stone-500" aria-live="polite">
            Step {step} of {of}. Your {first} shows here as soon as it&apos;s ready.
          </p>
        </div>
      ) : (
        <div className="cc-rise space-y-3">
          <CompanionLine>
            {ready ? (
              <>
                <b className="font-medium text-violet-700">Ready when you are.</b> I&apos;ll write {posts} from your photos and notes.
              </>
            ) : photos > 0 ? (
              <>
                <b className="font-medium text-violet-700">
                  {photos} {photos === 1 ? "photo" : "photos"} in.
                </b>{" "}
                Now add a line or two about the shoot in Photos and notes, like who it was for or a moment you loved. Then I&apos;ll write {posts}.
              </>
            ) : (
              <>Add your photos and a line or two about the shoot in Photos and notes. Then I&apos;ll write {posts}.</>
            )}
          </CompanionLine>
          <div className="flex flex-wrap items-center gap-2">
            {!ready && (
              <Button variant="quiet" onClick={onOpenSheet}>
                <PhotoStackIcon /> Go to Photos and notes
              </Button>
            )}
            <Button
              variant="primary"
              disabled={actions.busy !== null || !ready}
              aria-describedby={ready ? undefined : "start-needs"}
              onClick={() => void actions.writePosts()}
            >
              Write my posts
            </Button>
          </div>
          {!ready && (
            <p id="start-needs" className="m-0 text-right text-xs text-stone-600">
              Needs a note, a detail, or who&apos;s in a photo first.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- story */

/**
 * The story the posts were written from: the facts and moments the companion
 * understood. Folded away under the drafts; open it to check or correct a
 * fact, then rewrite the posts from it.
 */
/** Fired by "The story behind these posts" in the shoot's ··· menu. */
export const OPEN_STORY_EVENT = "cc-open-story";

export function StoryCard({ project, actions }: SectionProps) {
  const draft = project.narrative;
  const [open, setOpen] = useState(false);
  const flags = useMemo(() => (draft ? findUnconfirmedInProject(project, draft.text) : []), [project, draft]);
  const body = usePresence(open, 400);
  const card = useRef<HTMLElement>(null);
  // Opened from the ··· menu: it unfolds here and comes into view.
  useEffect(() => {
    const show = () => {
      setOpen(true);
      requestAnimationFrame(() => card.current?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" }));
    };
    addEventListener(OPEN_STORY_EVENT, show);
    return () => removeEventListener(OPEN_STORY_EVENT, show);
  }, []);
  // Folded, it waits in the menu (Dec 9 preview): no card on the page.
  if (!draft || !body.mounted) return null;
  const stale = (["carousel", "blog", "reel"] as const).filter((kind) => project[kind] && isStale(project, kind));
  const busy = actions.busy !== null;
  const rewrite = async () => {
    for (const kind of stale) {
      if (!(await actions.generate(kind))) return;
    }
  };

  return (
    <section ref={card} className="cc-panel cc-rise scroll-mt-24 rounded-[18px] p-3 sm:p-4" aria-label="The story behind these posts">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-1 text-left text-sm sm:min-h-9"
      >
        <span className="flex items-center gap-2 text-stone-700">
          <StoryIcon className="h-4 w-4 text-violet-700" />
          <span>
            <span className="font-medium text-stone-900">The story behind these posts</span>
            {flags.length > 0 && <span className="text-stone-500"> · {flags.length} to check</span>}
          </span>
        </span>
        <span className="font-medium text-violet-700">{open ? "Hide" : "View"}</span>
      </button>
      {body.mounted && (
        <div className={body.leaving ? "cc-fold" : "cc-unfold"} aria-hidden={body.leaving || undefined}>
          <div>
            <p className="mt-2 px-1 text-sm text-stone-600">
              What I understood about the shoot. Fix anything wrong here, then rewrite the posts.
            </p>
            <GrowingTextarea
              className={`${inputClass} mt-2 min-h-40 text-base leading-[26px] sm:text-base`}
              aria-label="The story behind these posts"
              value={draft.text}
              maxLength={20000}
              onChange={(event) => {
                const text = event.target.value;
                actions.edit({ narrative: { text } }, (next) => {
                  if (next.narrative) next.narrative.text = text;
                });
              }}
            />
            <UnconfirmedList project={project} actions={actions} flags={flags} source={draft.text} />
            {stale.length > 0 && (
              <div className="cc-rise mt-3 flex flex-wrap items-center gap-2">
                <Button variant="primary" disabled={busy} onClick={() => void rewrite()}>
                  <RetryIcon /> Rewrite the posts from this
                </Button>
              </div>
            )}
            <Disclosure label="What I drew on">
              <ul className="mt-2 space-y-3 border-l-2 border-stone-200 pl-3">
                {draft.generated.paragraphs.map((paragraph, index) => (
                  <li key={index}>
                    <p>{paragraph.text}</p>
                    <p className="mt-1 text-xs text-stone-500">
                      {paragraph.basis.length > 0 ? `Drew on: ${paragraph.basis.join(", ")}` : "No source given for this part."}
                    </p>
                  </li>
                ))}
              </ul>
            </Disclosure>
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- photos */

/** The photos chosen for a draft, in order, as a strip. */
/* -------------------------------------------------------------- carousel */

/**
 * How TikTok takes this TikTok's photos and videos. A TikTok post is one
 * video, or a photo post of photos only, so a mix goes up as one video
 * (TikTok joins the photos and clips when they're picked together), and a
 * clip longer than TikTok takes is refused.
 */
function TikTokMediaNote({ project, shots }: { project: Project; shots: ReelShot[] }) {
  const ids = [...new Set(shots.map((s) => s.photoId).filter((id): id is string => !!id))];
  const items = ids.map((id) => mediaItem(project, id));
  const videos = items.filter((i) => i.kind === "video").length;
  const tooLong = items.filter((i) => i.kind === "video").flatMap((i) => mediaProblems("tiktok", [i]));
  if (tooLong.length > 0) {
    return (
      <p role="alert" className="m-0 rounded-md border border-red-300 bg-red-50 px-3 py-2 fs-13 text-red-800">
        {tooLong[0]} Pick a shorter clip for that shot.
      </p>
    );
  }
  if (videos === 0) return null;
  return (
    <p className="m-0 fs-12.5 leading-snug text-[var(--ink-muted)]">
      {videos === items.length && videos === 1
        ? "TikTok takes this as one video."
        : "TikTok posts this as one video: pick the photos and clips together in TikTok and it joins them. Its photo posts can't hold videos."}
    </p>
  );
}

/**
 * The platforms the photographer posts to (saved in settings), kept up to
 * date as they change them in the preview, for checking a post's photos and
 * videos against what each platform takes. Empty until loaded.
 */
function useSavedPlatforms(): Platform[] {
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  useEffect(() => {
    let alive = true;
    api<{ settings: { platforms?: unknown } }>("/api/settings")
      .then((r) => alive && setPlatforms(cleanPlatforms(r.settings.platforms)))
      .catch(() => undefined);
    const changed = (event: Event) => setPlatforms(cleanPlatforms((event as CustomEvent).detail));
    window.addEventListener(PLATFORMS_EVENT, changed);
    return () => {
      alive = false;
      window.removeEventListener(PLATFORMS_EVENT, changed);
    };
  }, []);
  return platforms;
}

/** A shoot item as the platforms' rules see it. */
function mediaItem(project: Project, photoId: string): MediaItem {
  const item = project.photos.find((p) => p.id === photoId);
  return { kind: isVideoItem(item) ? "video" : "image", seconds: item?.durationSeconds };
}

function CarouselFields({
  project,
  actions,
  part,
  platform = "instagram",
  onPlatform,
}: SectionProps & { part: DeskPart; platform?: Platform; onPlatform?: (platform: Platform) => void }) {
  // Instagram and Facebook can take the post as a story too; the phone asks which.
  const [format, setFormat] = useState<PostFormat>("post");
  const postsTo = useSavedPlatforms();
  /** Why the last photo or video picked for a slide wasn't put in. */
  const [refused, setRefused] = useState<string | null>(null);
  const draft = project.carousel;
  const social = socialPostOf(project);
  if (!draft || !social) return null;
  const change = (patch: Record<string, unknown>, apply: (c: NonNullable<Project["carousel"]>) => void) =>
    actions.edit({ carousel: patch }, (next) => {
      if (next.carousel) {
        apply(next.carousel);
        next.carousel.approved = false;
      }
    });
  const setSlides = (slides: { photoId: string | null; caption: string }[]) =>
    change({ slides }, (c) => {
      c.slides = slides;
    });
  const frame = frameOf(draft);
  /** The words that go to a platform: its caption with the vendor credits added (lib/credits.ts). */
  const postWords = social.wordsFor;
  const credited = creditsLine(project.credits, platform);
  const collabs = collaboratorsOf(project.credits);
  const photoIds = draft.slides.map((s) => s.photoId).filter((id): id is string => !!id);

  /**
   * Puts a photo or video on a slide, unless that makes the post something
   * a platform they post to won't take (photos with a video on LinkedIn or
   * Bluesky, say). Then it says why and leaves the slide as it was.
   * Clearing a slide is always allowed, and so is a pick that doesn't add a
   * new problem, so a post that's already off can still be fixed.
   */
  const pickMedia = (index: number, photoId: string | null) => {
    const slides = draft.slides.map((s, i) => (i === index ? { ...s, photoId } : s));
    if (photoId) {
      const items = (list: typeof slides) => list.flatMap((s) => (s.photoId ? [mediaItem(project, s.photoId)] : []));
      const broken = postsTo.flatMap((p) => {
        const before = new Set(mediaProblems(p, items(draft.slides).slice(0, PLATFORM_RULES[p].maxPhotos)));
        return mediaProblems(p, items(slides).slice(0, PLATFORM_RULES[p].maxPhotos))
          .filter((problem) => !before.has(problem))
          .map((problem) => ({ platform: p, problem }));
      });
      if (broken.length > 0) {
        const names = [...new Set(broken.map((b) => PLATFORM_RULES[b.platform].name))];
        const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
        const what = mediaItem(project, photoId).kind === "video" ? "video" : "photo";
        setRefused(
          `That ${what} wasn't added. ${broken.map((b) => b.problem).join(" ")} To use it, take ${list} off the platforms you post to (Edit, in the preview).`,
        );
        return;
      }
    }
    setRefused(null);
    setSlides(slides);
  };

  if (part === "preview") {
    return (
      <div className="space-y-4">
        <div data-guide="post-preview" data-tip-spot="carousel">
          <PostPreview
            caption={postWords}
            photoIds={photoIds}
            allMediaIds={project.photos.map((p) => p.id)}
            photoSrc={(id) => displayUrl(project, id)}
            mediaFor={mediaInfoFor(project)}
            author={actions.creatorName ?? "You"}
            onPlatform={onPlatform}
            look={{ aspect: FRAME_CSS[frame], focus: (id) => focusOf(draft, id) }}
            extras={{ pinTitle: draft.pin?.title, pinLink: draft.pin?.link, button: draft.local?.button, buttonLink: draft.local?.link }}
            editCaption={{
              onEditPhotos: () => {
                const fold = document.getElementById("photos-carousel");
                if (!(fold instanceof HTMLDetailsElement)) return;
                fold.open = true;
                fold.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
              },
              // A platform with its own caption edits that one; the rest share the main caption.
              value: (p) => draft.captions?.[p] ?? draft.postCaption,
              onChange: (p, text) => {
                if (draft.captions?.[p] !== undefined) {
                  const captions = { ...draft.captions, [p]: text };
                  change({ captions }, (c) => {
                    c.captions = captions;
                  });
                } else {
                  change({ postCaption: text }, (c) => {
                    c.postCaption = text;
                  });
                }
              },
            }}
          />
        </div>
        {draft.approved && <CopyCaption text={postWords(platform)} label={`Copy the ${PLATFORM_RULES[platform].name} caption`} />}
        {platform === "instagram" && collabs.length > 0 && (
          <Hint>
            To invite {collabs.map((h) => `@${h}`).join(", ")} as {collabs.length === 1 ? "a collaborator" : "collaborators"}: in Instagram, tap Tag people, then Invite collaborator.
          </Hint>
        )}
        {/* Post to the app through the share sheet: the caption is copied and the photos go to the app picked. */}
        {!mayPost(project) ? (
          <NotOkToPost />
        ) : draft.approved ? (
            <div data-guide="post-kit" className="space-y-3">
              {STORY_APPS.includes(platform) && (
                <Seg
                  label={`Post to ${PLATFORM_RULES[platform].name} as`}
                  value={format}
                  options={[
                    ["post", "Post"],
                    ["story", "Story"],
                  ]}
                  onChange={setFormat}
                  small
                />
              )}
              <PostToApp
                targets={[{ target: platform, caption: postWords(platform), as: STORY_APPS.includes(platform) ? format : "post" }]}
                photos={photoIds.map((id) => ({ url: shareMediaUrl(project, id), focus: focusOf(draft, id) }))}
                ratio={STORY_APPS.includes(platform) && format === "story" ? STORY_RATIO : FRAME_RATIO[frame]}
                qr={{ projectId: project.id, sample: project.sample }}
              />
            </div>
          ) : null}
        {/* Studio: once approved, it can go out on its own (or, while direct posting is off, come back as a reminder) at a time picked here. */}
        {draft.approved && mayPost(project) && (
          <SchedulePost projectId={project.id} post={social} platforms={postsTo} />
        )}
      </div>
    );
  }

  const own = draft.captions?.[platform];
  const name = PLATFORM_RULES[platform].name;
  const setOwn = (text: string | null) => {
    const captions = { ...(draft.captions ?? {}) };
    if (text === null) delete captions[platform];
    else captions[platform] = text;
    change({ captions }, (c) => {
      if (Object.keys(captions).length) c.captions = captions;
      else delete c.captions;
    });
  };
  const setFocus = (photoId: string, focus: PhotoFocus) => {
    const all = { ...(draft.focus ?? {}), [photoId]: focus };
    change({ focus: all }, (c) => {
      c.focus = all;
    });
  };

  return (
    <div className="grid gap-4">
      {/* Computers: the words sit here in their own card, beside the post (Dec 9 preview). Phones edit them in the post. */}
      <div className="cc-card !gap-2 max-[899px]:!hidden">
        <TextBox
          label={own !== undefined ? `Caption for ${name}` : "The words"}
          value={own ?? draft.postCaption}
          maxLength={4000}
          onChange={(text) =>
            own !== undefined
              ? setOwn(text)
              : change({ postCaption: text }, (c) => {
                  c.postCaption = text;
                })
          }
        />
      </div>
      {credited && (
        <Hint>
          Your vendor credits go at the end{platform === "x" || platform === "bluesky" ? ` when they fit ${PLATFORM_RULES[platform].name}` : ""}: {credited}
        </Hint>
      )}
      <PlaceExtras
        platform={platform}
        draft={draft}
        onPin={(pin) =>
          change({ pin }, (c) => {
            c.pin = pin;
          })
        }
        onLocal={(local) =>
          change({ local }, (c) => {
            c.local = local;
          })
        }
      />
      {own !== undefined ? (
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="cc-mono">{name} has its own caption</span>
            <Button variant="quiet" onClick={() => setOwn(null)}>
              Use the main caption
            </Button>
          </div>
          {needsOwnCaption(draft, platform) && (
            <Hint>
              {[...own.trim()].length} of {PLATFORM_RULES[platform].limit} characters. {name} won&apos;t take more.
            </Hint>
          )}
        </div>
      ) : (
        (platform !== "instagram" || needsOwnCaption(draft, platform)) && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${needsOwnCaption(draft, platform) ? "border-amber-300 bg-amber-50 text-amber-900" : "border-stone-200 text-stone-600"}`}
          >
            <span>
              {needsOwnCaption(draft, platform)
                ? `Too long for ${name} (${PLATFORM_RULES[platform].limit} characters at most).`
                : `${name} gets the main caption.`}
            </span>
            <Button
              variant="quiet"
              disabled={!draft.postCaption.trim()}
              onClick={() => setOwn(fitCaption(draft.postCaption, PLATFORM_RULES[platform].limit))}
            >
              Write one for {name}
            </Button>
          </div>
        )
      )}
      {/* Folded away until "Edit photos" on the post opens it (Dec 9 preview). */}
      <details id="photos-carousel" className="cc-more cc-photos-fold scroll-mt-24">
        <summary>Photos &amp; videos, crop and order ({draft.slides.length})</summary>
        <div className="mt-3 space-y-3">
          <div className="grid gap-1.5">
            <span className="cc-mono">Frame</span>
            <Seg
              label="Frame for every photo"
              small
              value={frame}
              options={POST_FRAMES.map((f) => [f, FRAME_NAMES[f]])}
              onChange={(next) =>
                change({ frame: next }, (c) => {
                  if (next === "portrait") delete c.frame;
                  else c.frame = next;
                })
              }
            />
            <Hint>Drag a photo to choose what stays in the frame. The photos go to the app cropped like this, in this order.</Hint>
          </div>
          <ol className="space-y-3">
            {draft.slides.map((slide, index) => (
              <li key={index} className="flex gap-3 rounded-xl border border-stone-200 bg-surface p-3">
                <div className="w-28 shrink-0 space-y-1 sm:w-32">
                  {slide.photoId ? (
                    <CropFrame
                      src={thumbUrl(project, slide.photoId)}
                      aspect={FRAME_CSS[frame]}
                      focus={focusOf(draft, slide.photoId)}
                      label={`Slide ${index + 1}${index === 0 ? ", the cover" : ""}`}
                      onChange={(focus) => setFocus(slide.photoId!, focus)}
                    />
                  ) : (
                    <div
                      className="cc-rise flex w-full items-center justify-center rounded-lg border border-dashed border-stone-300 text-xs text-stone-500"
                      style={{ aspectRatio: FRAME_CSS[frame] }}
                    >
                      No photo
                    </div>
                  )}
                  <select
                    className="min-h-11 w-full rounded-lg border border-[var(--field-edge)] bg-surface px-1 text-sm sm:min-h-8 sm:text-xs"
                    aria-label={`Photo for slide ${index + 1}`}
                    value={slide.photoId ?? ""}
                    onChange={(event) => pickMedia(index, event.target.value || null)}
                  >
                    <option value="">No media</option>
                    {project.photos.map((photo, photoIndex) => (
                      <option key={photo.id} value={photo.id}>
                        {isVideoItem(photo) ? "Video" : "Photo"} {photoIndex + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  {index === 0 && <span className="cc-mono">Cover</span>}
                  <GrowingTextarea
                    className={`${inputClass} min-h-20`}
                    aria-label={`Note for slide ${index + 1}`}
                    placeholder="What this slide shows"
                    value={slide.caption}
                    maxLength={600}
                    onChange={(event) =>
                      setSlides(draft.slides.map((s, i) => (i === index ? { ...s, caption: event.target.value } : s)))
                    }
                  />
                  <div className="flex flex-wrap gap-1">
                    {index > 0 && (
                      <Button
                        variant="quiet"
                        onClick={() => setSlides([draft.slides[index], ...draft.slides.filter((_, i) => i !== index)])}
                      >
                        Make it the cover
                      </Button>
                    )}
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
          {refused && (
            <p role="alert" className="cc-rise rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
              {refused}
            </p>
          )}
          <Button disabled={draft.slides.length >= 12} onClick={() => setSlides([...draft.slides, { photoId: null, caption: "" }])}>
            Add a slide
          </Button>
          <Field label="Idea behind the post">
            <GrowingTextarea
              className={`${inputClass} min-h-16`}
              value={draft.concept}
              maxLength={1000}
              onChange={(event) => {
                const concept = event.target.value;
                change({ concept }, (c) => {
                  c.concept = concept;
                });
              }}
            />
          </Field>
        </div>
      </details>
    </div>
  );
}

/**
 * A photo in the post's frame: drag it (or use the arrow keys) to choose
 * what the crop keeps. Saved when the finger lifts, not on every move.
 */
function CropFrame({
  src,
  aspect,
  focus,
  label,
  onChange,
}: {
  src: string;
  aspect: string;
  focus: PhotoFocus;
  label: string;
  onChange: (focus: PhotoFocus) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [moving, setMoving] = useState<PhotoFocus | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; from: PhotoFocus; spareX: number; spareY: number } | null>(null);
  const shown = moving ?? focus;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const round = (f: PhotoFocus) => ({ x: Math.round(f.x * 1000) / 1000, y: Math.round(f.y * 1000) / 1000 });
  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label={`${label}: drag to move the crop`}
      aria-valuetext={`${Math.round(shown.x * 100)}% across, ${Math.round(shown.y * 100)}% down`}
      aria-valuenow={Math.round(shown.x * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="relative w-full cursor-grab touch-none overflow-hidden rounded-xs bg-stone-200 outline-none focus-visible:ring-2 focus-visible:ring-[var(--comp-strong)] active:cursor-grabbing"
      style={{ aspectRatio: aspect }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.1 : 0.03;
        const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
        if (!by) return;
        event.preventDefault();
        onChange(round({ x: clamp(focus.x + by[0]), y: clamp(focus.y + by[1]) }));
      }}
      onPointerDown={(event) => {
        const frame = box.current?.getBoundingClientRect();
        const photo = img.current;
        if (!frame || !photo?.naturalWidth || drag.current) return;
        const scale = Math.max(frame.width / photo.naturalWidth, frame.height / photo.naturalHeight);
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          from: focus,
          spareX: photo.naturalWidth * scale - frame.width,
          spareY: photo.naturalHeight * scale - frame.height,
        };
        box.current?.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d || d.id !== event.pointerId) return;
        // Moving the photo right shows more of its left side.
        setMoving({
          x: d.spareX > 0.5 ? clamp(d.from.x - (event.clientX - d.x) / d.spareX) : d.from.x,
          y: d.spareY > 0.5 ? clamp(d.from.y - (event.clientY - d.y) / d.spareY) : d.from.y,
        });
      }}
      onPointerUp={(event) => {
        const d = drag.current;
        if (!d || d.id !== event.pointerId) return;
        drag.current = null;
        if (moving && (moving.x !== focus.x || moving.y !== focus.y)) onChange(round(moving));
        setMoving(null);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setMoving(null);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={img}
        src={src}
        alt=""
        draggable={false}
        decoding="async"
        className="pointer-events-none h-full w-full select-none object-cover"
        style={{ objectPosition: `${shown.x * 100}% ${shown.y * 100}%` }}
      />
    </div>
  );
}

/* ----------------------------------------------------------------- desk */

/** The review desk has two sides: how the draft will look, and its words with the decision. */
type DeskPart = "preview" | "edit";

/**
 * The draft's words in the prototype's text card. It reads with the
 * companion's marks on flagged words; a tap (or Tab) turns it into a text
 * box, and leaving the box shows the marks again, re-checked.
 */
function TextBox({
  label,
  value,
  maxLength,
  onChange,
  clamp = false,
}: {
  label: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  /** Long text (a blog post): shows the start until opened. */
  clamp?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <GrowingTextarea
        autoFocus
        aria-label={label}
        className="cc-text w-full"
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setEditing(false)}
      />
    );
  }
  return (
    <div
      role="textbox"
      tabIndex={0}
      aria-label={label}
      aria-multiline="true"
      aria-readonly="false"
      className={`cc-text cursor-text whitespace-pre-line ${clamp ? "max-h-[22rem] overflow-hidden [mask-image:linear-gradient(#000_80%,transparent)]" : ""}`}
      onClick={() => setEditing(true)}
      onFocus={() => setEditing(true)}
    >
      {value.trim() ? <Marked text={value} /> : <span className="text-stone-500">Nothing yet. Tap to write.</span>}
    </div>
  );
}

/** Why the draft is the way it is, beside a small square in your color. */
function Why({ children }: { children: ReactNode }) {
  return (
    <p className="cc-why">
      <i aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/* ------------------------------------------------------------------ blog */

function BlogFields({ project, actions, part }: SectionProps & { part: DeskPart }) {
  const draft = project.blog;
  if (!draft) return null;
  if (part === "preview") {
    const photos = (draft.photoIds ?? [])
      .filter((id) => project.photos.some((p) => p.id === id))
      .map((id, i) => ({ src: displayUrl(project, id), alt: draft.seo?.alt[id] || `Photo ${i + 1}`, media: mediaInfoFor(project)(id) }));
    return (
      <div data-tip-spot="blog">
        <SitePreview title={draft.title} body={draft.body} photos={photos} author={actions.creatorName ?? "You"} />
      </div>
    );
  }
  return (
    <div className="grid gap-4">
      <label className="block">
        <span className="cc-mono mb-1.5 block">Title</span>
        <input
          className="cc-text !min-h-0 w-full !py-2.5 font-semibold"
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
      </label>
      <TextBox
        label="Post text"
        value={draft.body}
        maxLength={20000}
        clamp
        onChange={(body) =>
          actions.edit({ blog: { body } }, (next) => {
            if (next.blog) {
              next.blog.body = body;
              next.blog.approved = false;
            }
          })
        }
      />
      <p className="cc-hint m-0">Start a line with ## for a heading, - for a list, and wrap words in **two stars** for bold.</p>
      <div>
        <CopyForWebsite title={draft.title} body={draft.body} />
      </div>
      <SeoPack project={project} actions={actions} photoSrc={(id) => displayUrl(project, id)} />
    </div>
  );
}

/* ------------------------------------------------------------------ reel */

/**
 * The TikTok beside its script: the 9:16 preview plays on the left, the
 * beats on the right (stacked on a phone). Each beat shows its time, photo,
 * role, on-screen text and voiceover, which you change right there, and the
 * camera move and sound cue. Tapping a beat jumps the preview to it.
 */
function TikTokBeats({
  project,
  draft,
  setShots,
  author,
}: {
  project: Project;
  draft: NonNullable<Project["reel"]>;
  author: string;
  setShots: (shots: ReelShot[]) => void;
}) {
  const [lit, setLit] = useState(0);
  const [jump, setJump] = useState<TikTokJump | null>(null);
  const starts = beatStarts(draft.shots);
  const total = draft.shots.reduce((sum, s) => sum + s.seconds, 0);
  const setShot = (index: number, next: Partial<ReelShot>) => setShots(draft.shots.map((s, i) => (i === index ? { ...s, ...next } : s)));
  const tc = (x: number) => `0:${x < 10 ? "0" : ""}${x.toFixed(1)}`;
  return (
    // Side by side when the card is wide enough, else the preview above its script.
    <div className="@container">
    <div className="grid items-start gap-4 @[38rem]:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="grid gap-2">
        <TikTokPreview
          hook={draft.hook}
          shots={draft.shots}
          caption={draft.caption}
          music={draft.music}
          captions={!!draft.captions}
          author={author}
          photoSrc={(id) => displayUrl(project, id)}
          mediaFor={mediaInfoFor(project)}
          onBeat={setLit}
          jump={jump}
        />
        <TikTokMediaNote project={project} shots={draft.shots} />
      </div>
      <div className="min-w-0 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <b className="text-sm font-semibold text-stone-900">Script</b>
          <span className="font-mono text-xs text-stone-500">
            {Math.round(total)} seconds · {draft.shots.length} beats
          </span>
        </div>
        <p className="text-xs text-stone-500">Tap a beat to jump to it. Change any line right here.</p>
        <ol className="space-y-1.5">
          {draft.shots.map((shot, index) => (
            <li
              key={index}
              className={`grid cursor-pointer grid-cols-[2.6rem_2.4rem_minmax(0,1fr)] gap-2 rounded-lg border p-2 transition-colors ${
                index === lit ? "border-[var(--comp)] bg-violet-50/60" : "border-stone-200 bg-surface"
              }`}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("input, textarea")) return;
                setJump((j) => ({ at: starts[index], key: (j?.key ?? 0) + 1 }));
              }}
            >
              <button
                type="button"
                className="self-start rounded-sm pt-0.5 text-left font-mono fs-11 text-stone-500 hover:text-stone-900"
                aria-label={`Play from beat ${index + 1}, at ${tc(starts[index])}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setJump((j) => ({ at: starts[index], key: (j?.key ?? 0) + 1 }));
                }}
              >
                {tc(starts[index])}
              </button>
              {shot.photoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbUrl(project, shot.photoId)} alt="" loading="lazy" className="aspect-[9/16] w-full rounded-sm object-cover" />
              ) : (
                <span className="aspect-[9/16] w-full rounded-sm border border-dashed border-stone-300" />
              )}
              <div className="min-w-0 space-y-0.5">
                {shot.role && (
                  <span className="inline-block rounded-sm bg-stone-100 px-1.5 py-px fs-10.5 font-semibold uppercase tracking-wide text-stone-600">
                    {ROLE_NAMES[shot.role]}
                  </span>
                )}
                <input
                  className="block w-full rounded-sm border-0 bg-transparent p-0.5 text-sm font-semibold text-stone-900 placeholder:font-normal placeholder:text-stone-500 hover:bg-stone-100 focus:bg-surface focus:outline focus:outline-1 focus:outline-stone-300"
                  aria-label={`On-screen text, beat ${index + 1}`}
                  placeholder={index === 0 && draft.hook ? draft.hook : "No on-screen text"}
                  value={shot.text}
                  maxLength={120}
                  onChange={(event) => setShot(index, { text: event.target.value })}
                />
                <label className="block text-xs text-stone-600">
                  <span className="block fs-10.5 text-stone-500">Voiceover</span>
                  <GrowingTextarea
                    className="min-h-0 w-full resize-none! rounded-sm border-0 bg-transparent p-0.5 text-xs text-stone-700 placeholder:text-stone-500 hover:bg-stone-100 focus:bg-surface focus:outline focus:outline-1 focus:outline-stone-300"
                    aria-label={`Voiceover, beat ${index + 1}`}
                    placeholder="No voiceover, music only"
                    rows={1}
                    value={shot.voiceover}
                    maxLength={400}
                    onChange={(event) => setShot(index, { voiceover: event.target.value })}
                  />
                </label>
                <p className="fs-11.5 text-stone-500">
                  {CAMERA_NAMES[shot.camera ?? "drift"]}
                  {shot.sound ? ` · ${shot.sound}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
    </div>
  );
}

/**
 * The reel's cover: the still people see on the profile grid. Pick its photo
 * from the shoot (saved by id, so adding or reordering photos keeps it) and
 * write the words on it.
 */
function ReelCover({
  project,
  draft,
  change,
}: {
  project: Project;
  draft: NonNullable<Project["reel"]>;
  change: (patch: Partial<ReelContent>, apply: (r: NonNullable<Project["reel"]>) => void) => void;
}) {
  const photoId = coverPhotoOf(draft);
  // Reels written before the cover had its own photo describe the whole cover in
  // its words ("P1 with “Fog lifted”"): shown as a note, not printed on the photo.
  const oldNote = !draft.coverPhotoId && !!splitOldCover(draft.cover);
  return (
    <div data-tip-spot="reel-cover" className="flex gap-3 rounded-xl border border-stone-200 bg-surface p-3">
      <div className="relative aspect-[9/16] w-24 shrink-0 overflow-hidden rounded-lg bg-stone-200">
        {photoId && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbUrl(project, photoId)} alt="Cover" className="h-full w-full object-cover" />
        )}
        {draft.cover && !oldNote && (
          <span className="absolute inset-x-1.5 bottom-3 text-center fs-12 font-extrabold leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,.7)]">
            {draft.cover}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <b className="text-sm font-semibold text-stone-900">Cover</b>
          {!draft.coverPhotoId && <span className="text-xs text-stone-500">First beat&apos;s photo</span>}
        </div>
        {oldNote && (
          <p className="text-xs text-stone-600">
            This cover was written as a note. Pick its photo below and keep only the words that go on it.
          </p>
        )}
        <input
          className={inputClass}
          aria-label="Words on the cover"
          placeholder="No words on the cover"
          value={draft.cover ?? ""}
          maxLength={200}
          onChange={(event) => {
            const cover = event.target.value;
            change({ cover }, (r) => (r.cover = cover));
          }}
        />
        <div role="radiogroup" aria-label="Cover photo" className="flex gap-1.5 overflow-x-auto pb-1">
          {project.photos.map((photo, index) => {
            const chosen = photo.id === photoId;
            return (
              <button
                key={photo.id}
                type="button"
                role="radio"
                aria-checked={chosen}
                aria-label={`Photo ${index + 1}`}
                className={`aspect-[9/16] w-9 shrink-0 overflow-hidden rounded-md border-2 ${chosen ? "border-[var(--comp)]" : "border-transparent opacity-80 hover:opacity-100"}`}
                onClick={() => change({ coverPhotoId: photo.id }, (r) => (r.coverPhotoId = photo.id))}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={thumbUrl(project, photo.id)} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ReelFields({ project, actions, part }: SectionProps & { part: DeskPart }) {
  const draft = project.reel;
  // The reel plays as it will look; the script editor opens on request.
  const [editing, setEditing] = useState(false);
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

  if (part === "preview") {
    return (
      <div className="space-y-4">
        <div data-tip-spot="reel">
          <TikTokBeats project={project} draft={draft} setShots={setShots} author={actions.creatorName ?? ""} />
        </div>
        <CopyCaption text={draft.caption} label="Copy the TikTok caption" />
        {!mayPost(project) ? (
          <NotOkToPost />
        ) : draft.approved ? (
            // TikTok takes the media in shot order; the sound and text are added in the app.
            <PostToApp
              targets={[{ target: "tiktok", caption: draft.caption }]}
              photos={draft.shots.filter((s) => s.photoId && project.photos.some((p) => p.id === s.photoId)).map((s) => ({ url: shareMediaUrl(project, s.photoId!) }))}
              ratio={null}
              qr={{ projectId: project.id, sample: project.sample }}
            />
          ) : (
            <Hint>Approve the TikTok, and a button here opens TikTok with its media.</Hint>
          )}
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <TextBox label="Caption" value={draft.caption} maxLength={2200} onChange={(caption) => change({ caption }, (r) => (r.caption = caption))} />
      {draft.hook.trim() && <Why>Opens on “{draft.hook}”, so the first second stops the scroll.</Why>}
      <div className="grid gap-1 text-sm">
        {draft.music && (
          <p className="m-0 text-stone-600">
            <span className="font-medium text-stone-800">Sound to look for:</span> {draft.music}
          </p>
        )}
        <label className="flex min-h-9 items-center gap-2 text-stone-700">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--comp-strong)]"
            checked={!!draft.captions}
            onChange={(event) => {
              const captions = event.target.checked;
              change({ captions }, (r) => (r.captions = captions));
            }}
          />
          Burn the voiceover in as captions
        </label>
      </div>
      <ReelCover project={project} draft={draft} change={change} />
      {!editing && (
        <Button variant="quiet" className="justify-self-start" onClick={() => setEditing(true)}>
          <EditIcon /> Edit the script
        </Button>
      )}
      <Collapsible open={editing}>
      <div className="space-y-4">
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
      <details className="cc-more">
        <summary>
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
                    className="min-h-11 w-full rounded-lg border border-[var(--field-edge)] bg-surface px-1 text-sm sm:min-h-8 sm:text-xs"
                    aria-label={`Photo for shot ${index + 1}`}
                    value={shot.photoId ?? ""}
                    onChange={(event) => setShot({ photoId: event.target.value || null })}
                  >
                    <option value="">No media</option>
                    {project.photos.map((photo, photoIndex) => {
                      // TikTok won't take a video longer than this, so it can't be picked.
                      const tooLong = mediaProblems("tiktok", [mediaItem(project, photo.id)]).length > 0;
                      return (
                        <option key={photo.id} value={photo.id} disabled={tooLong && photo.id !== shot.photoId}>
                          {isVideoItem(photo) ? "Video" : "Photo"} {photoIndex + 1}
                          {tooLong ? " (too long for TikTok)" : ""}
                        </option>
                      );
                    })}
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
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      className="min-h-11 rounded-lg border border-[var(--field-edge)] bg-surface px-2 text-sm sm:min-h-9"
                      aria-label={`What shot ${index + 1} does`}
                      value={shot.role ?? ""}
                      onChange={(event) => setShot({ role: isRole(event.target.value) ? event.target.value : undefined })}
                    >
                      <option value="">No role</option>
                      {BEAT_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_NAMES[role]}
                        </option>
                      ))}
                    </select>
                    <select
                      className="min-h-11 rounded-lg border border-[var(--field-edge)] bg-surface px-2 text-sm sm:min-h-9"
                      aria-label={`Camera move for shot ${index + 1}`}
                      value={shot.camera ?? "drift"}
                      onChange={(event) => setShot({ camera: isCamera(event.target.value) ? event.target.value : undefined })}
                    >
                      {CAMERA_MOVES.map((move) => (
                        <option key={move} value={move}>
                          {CAMERA_NAMES[move]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    className={inputClass}
                    aria-label={`Sound cue for shot ${index + 1}`}
                    placeholder="Sound cue (optional), like a record scratch on the cut"
                    value={shot.sound ?? ""}
                    maxLength={160}
                    onChange={(event) => setShot({ sound: event.target.value })}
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
          onClick={() => setShots([...draft.shots, { photoId: null, seconds: 2.5, text: "", voiceover: "", camera: "drift" }])}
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
      <div className="flex">
        <Button variant="quiet" onClick={() => setEditing(false)}>
          Done editing
        </Button>
      </div>
      </div>
      </Collapsible>
    </div>
  );
}

/* ----------------------------------------------------------------- tabs */

function DraftBody({
  project,
  actions,
  kind,
  onChoose,
  onSkip,
  after,
}: SectionProps & { kind: OutputKind; onChoose?: (kind: OutputKind) => void; onSkip: () => void; after?: ReactNode }) {
  const draft = project[kind];
  const [suggesting, setSuggesting] = useState(false);
  const [platform, setPlatform] = useState<Platform>("instagram");
  const tab = DRAFT_TABS.find((t) => t.kind === kind)!;
  const checkText = useMemo(() => checkTextOf(project, kind), [project, kind]);
  const flags = useMemo(() => (checkText ? findUnconfirmedInProject(project, checkText) : []), [project, checkText]);

  if (actions.busy === `generate:${kind}`) return <Writing what={tab.noun} />;
  if (!draft) {
    return (
      <div className="grid justify-items-start gap-3">
        <span className="cc-mono">{tab.noun}</span>
        <h2 className="cc-edit-h">Not written yet</h2>
        <Button
          variant="primary"
          size="lg"
          disabled={actions.busy !== null || !hasMaterial(project) || (kind !== "blog" && project.photos.length === 0)}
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
  const slides = project.carousel?.slides.filter((s) => s.photoId).length ?? 0;
  const label =
    kind === "carousel"
      ? `${PLATFORM_RULES[platform].name} ${slides > 1 && PLATFORM_RULES[platform].maxPhotos > 1 ? "carousel" : "post"}`
      : kind === "blog"
        ? "Blog post"
        : "TikTok";
  const title = kind === "carousel" ? "The post" : kind === "blog" ? "The blog" : "The TikTok";
  return (
    <div className="cc-appear cc-desk">
      <div className="min-w-0">
        {kind === "carousel" ? (
          <CarouselFields project={project} actions={actions} part="preview" platform={platform} onPlatform={setPlatform} />
        ) : kind === "reel" ? (
          <ReelFields project={project} actions={actions} part="preview" />
        ) : (
          <BlogFields project={project} actions={actions} part="preview" />
        )}
      </div>
      <div className="cc-desk-side grid min-w-0 content-start gap-4">
        {/* The social post is its own heading: its words are edited right in the preview. */}
        {kind === "carousel" ? (
          <h2 className="cc-mono m-0 max-[899px]:sr-only">{label}</h2>
        ) : (
          <div>
            <span className="cc-mono">{label}</span>
            <h2 className="cc-edit-h">{title}</h2>
          </div>
        )}
        <StaleNotice project={project} actions={actions} kind={kind} />
        <div className="cc-desk-fields min-w-0">
          {kind === "carousel" ? (
            <CarouselFields project={project} actions={actions} part="edit" platform={platform} />
          ) : kind === "reel" ? (
            <ReelFields project={project} actions={actions} part="edit" />
          ) : (
            <BlogFields project={project} actions={actions} part="edit" />
          )}
        </div>
        {/* On phones the decision comes right under the post (globals.css .cc-desk-decide). */}
        <div className="cc-desk-decide grid min-w-0 gap-4">
          <UnconfirmedList project={project} actions={actions} flags={flags} source={checkText} id={`check-${kind}`} />
          <ReviewCard
            project={project}
            actions={actions}
            kind={kind}
            onMore={() => setSuggesting(true)}
            getText={getText}
            next={nextStep(project, kind, onChoose)}
            skip={onSkip}
            toCheck={flags.length}
          />
          <Collapsible open={suggesting}>
            <FeedbackPanel project={project} actions={actions} kind={kind} open onOpenChange={setSuggesting} />
          </Collapsible>
        </div>
        {/* What comes after approving sits under the decision, in the side column on computers. */}
        {after && <div className="cc-desk-after min-w-0">{after}</div>}
      </div>
    </div>
  );
}

/** The tab to show when the photographer has not chosen one: the first draft waiting for them. */
export function defaultTab(project: Project): OutputKind {
  return DRAFT_TABS.find((t) => statusOf(project, t.kind) === "review")?.kind ?? "carousel";
}

/** The drafts' names on their tabs. */
const TAB_NAME: Record<OutputKind, string> = { carousel: "Social", blog: "Blog", reel: "TikTok" };

/**
 * The shoot's drafts as tabs: Social, Blog, TikTok, each with a small
 * square for where it stands (waiting for you in your color, approved in
 * the companion's, not written yet as an outline). It used to read "1 of 3"
 * with unnamed squares.
 */
export function DraftProgress({ project, active, onChoose }: { project: Project; active: OutputKind; onChoose: (kind: OutputKind) => void }) {
  return (
    <div className="cc-prog" role="tablist" aria-label="Drafts" data-guide="draft-tabs">
      {DRAFT_TABS.map(({ kind, label }) => {
        const status = statusOf(project, kind);
        return (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={kind === active}
            aria-controls="draft-desk"
            title={label}
            data-state={status === "approved" ? "ok" : status}
            onClick={() => startTransition(() => onChoose(kind))}
          >
            <i aria-hidden />
            {TAB_NAME[kind]}
            <span className="sr-only">{status === "approved" ? " (approved)" : status === "review" ? " (waiting for you)" : " (not written yet)"}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The draft on screen: its preview on the left and its words and the
 * decision on the right (stacked on phones). Which draft is chosen with
 * DraftProgress in the page header.
 */
export function DraftTabs({
  project,
  actions,
  chosen,
  onChoose,
  onDone,
  after,
}: SectionProps & { chosen: OutputKind | null; onChoose: (kind: OutputKind) => void; onDone: () => void; after?: ReactNode }) {
  const active = chosen ?? defaultTab(project);
  const setChosen = onChoose;
  // Approving keeps this draft on screen, with a button to the next one,
  // rather than jumping to whichever draft is waiting.
  const stayHere: WorkspaceActions = {
    ...actions,
    setApproved: async (kind, approved) => {
      if (chosen === null) setChosen(active);
      await actions.setApproved(kind, approved);
    },
  };
  // Skip for now: the next draft along that is still waiting, else back to the list.
  const skip = () => {
    const from = DRAFT_TABS.findIndex((t) => t.kind === active);
    const order = [...DRAFT_TABS.slice(from + 1), ...DRAFT_TABS.slice(0, from)];
    const waiting = order.find((t) => statusOf(project, t.kind) === "review");
    if (waiting) startTransition(() => setChosen(waiting.kind));
    else onDone();
  };

  return (
    <section id="draft-desk" role="tabpanel" aria-label={DRAFT_TABS.find((t) => t.kind === active)?.label} className="mt-6">
      {/* The old draft fades out, then the new one rises in. */}
      <PaneSwap id={active}>
        <DraftBody
          project={project}
          actions={stayHere}
          kind={active}
          onChoose={(kind) => startTransition(() => setChosen(kind))}
          onSkip={skip}
          after={after}
        />
      </PaneSwap>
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
    <section className="cc-panel flex flex-wrap items-center justify-between gap-2 rounded-[18px] p-3 sm:p-4" aria-label="Take your drafts">
      <p className="text-sm text-stone-700">
        Your approved posts, ready to use. Nothing is posted for you.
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
