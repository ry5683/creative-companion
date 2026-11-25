"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { api, copyText, downloadText, jsonRequest, resizeImage } from "@/lib/client";
import {
  approvedCount,
  blogToMarkdown,
  buildExportMarkdown,
  carouselToText,
  isEdited,
  isStale,
} from "@/lib/drafts";
import { minutesBetween } from "@/lib/recording";
import type { DraftKind, NoteTranscription, Project } from "@/lib/types";
import { findUnconfirmedInProject, type Flag } from "@/lib/verify";
import type { WorkspaceActions } from "./Workspace";
import { FeedbackPanel } from "./FeedbackPanel";
import { STEP_IDS } from "./StepBar";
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
    <Card id={STEP_IDS.photos} step={1} title="Photos" aside={<Badge tone="neutral">{project.photos.length} of {MAX_PHOTOS}</Badge>}>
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
                placeholder={`Who is in photo ${index + 1}?`}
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
    <Card id={STEP_IDS.details} step={2} title="Wedding details and your notes">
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

function DraftStatus({ project, kind }: { project: Project; kind: DraftKind }) {
  const draft = project[kind];
  if (!draft) return null;
  return (
    <>
      {draft.approved ? (
        <Badge tone="approved">Approved by you</Badge>
      ) : isEdited(project, kind) ? (
        <Badge tone="yours">Edited by you</Badge>
      ) : (
        <Badge tone="ai">AI draft, not yet reviewed</Badge>
      )}
      {draft.provider === "mock" && <Badge tone="neutral">Placeholder writer</Badge>}
      {draft.usedVoice && <Badge tone="neutral">Brand voice</Badge>}
    </>
  );
}

function CopyButton({ getText, onCopied }: { getText: () => string; onCopied?: () => void }) {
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

function DraftActions({
  project,
  actions,
  kind,
  getText,
}: SectionProps & { kind: DraftKind; getText: () => string }) {
  const draft = project[kind];
  if (!draft) return null;
  const generating = actions.busy === `generate:${kind}`;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {draft.approved ? (
        <Button disabled={actions.busy !== null} onClick={() => actions.setApproved(kind, false)}>
          Withdraw approval
        </Button>
      ) : (
        <Button variant="primary" disabled={actions.busy !== null} onClick={() => actions.setApproved(kind, true)}>
          Approve
        </Button>
      )}
      <CopyButton getText={getText} />
      <Button variant="quiet" disabled={actions.busy !== null} onClick={() => actions.generate(kind)}>
        {generating ? "Writing…" : "Write again"}
      </Button>
    </div>
  );
}

function UnconfirmedList({ project, actions, flags }: SectionProps & { flags: Flag[] }) {
  if (flags.length === 0) return null;
  return (
    <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3">
      <p className="text-sm font-medium text-amber-900">
        Not in your confirmed details or notes ({flags.length})
      </p>
      <p className="mt-1 text-sm text-amber-900">
        Check these names and numbers. If the AI made one up, edit it out of the draft. If it is true, confirm it.
        If it is not a fact at all, ignore it.
      </p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {flags.map((flag) => (
          <li
            key={`${flag.kind}:${flag.phrase}`}
            className="flex items-center gap-2 rounded-md border border-amber-300 bg-white px-2 py-1 text-sm"
          >
            <span className="font-medium text-stone-900">{flag.phrase}</span>
            <button
              type="button"
              className="text-xs font-medium text-emerald-800 underline"
              onClick={() => {
                const details = [
                  ...project.details,
                  {
                    id: crypto.randomUUID(),
                    label: "Confirmed in review",
                    value: flag.phrase,
                    source: "manual" as const,
                  },
                ];
                actions.edit(
                  { details: details.map(({ id, label, value }) => ({ id, label, value })) },
                  (draft) => {
                    draft.details = details;
                  },
                );
              }}
            >
              True: add to confirmed details
            </button>
            <button
              type="button"
              className="text-xs font-medium text-stone-600 underline"
              onClick={() => {
                const ignoredFlags = [...(project.ignoredFlags ?? []), flag.phrase];
                actions.edit({ ignoredFlags }, (draft) => {
                  draft.ignoredFlags = ignoredFlags;
                });
              }}
            >
              Not a fact: ignore
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StaleNotice({ project, kind }: { project: Project; kind: "carousel" | "blog" }) {
  if (!isStale(project, kind)) return null;
  return (
    <p className="mb-3 rounded-md border border-stone-300 bg-stone-100 px-3 py-2 text-sm text-stone-700">
      The story has changed since this was written. Write it again to pick up the changes, or keep this version.
    </p>
  );
}

function GenerateBlock({
  actions,
  kind,
  label,
  blocked,
}: {
  actions: WorkspaceActions;
  kind: DraftKind;
  label: string;
  blocked: string | null;
}) {
  const generating = actions.busy === `generate:${kind}`;
  return (
    <div className="space-y-2">
      {blocked && <Hint>{blocked}</Hint>}
      <Button
        variant="primary"
        disabled={blocked !== null || actions.busy !== null}
        onClick={() => actions.generate(kind)}
      >
        {generating ? "Writing… this takes about a minute" : label}
      </Button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-stone-700">{label}</span>
      {children}
    </label>
  );
}

/* ------------------------------------------------------------- narrative */

export function NarrativeSection({ project, actions }: SectionProps) {
  const draft = project.narrative;
  const flags = useMemo(
    () => (draft ? findUnconfirmedInProject(project, draft.text) : []),
    [project, draft],
  );
  const hasContext =
    project.details.some((d) => d.value.trim()) || project.notes.some((n) => n.text.trim());

  return (
    <Card id={STEP_IDS.narrative} step={3} title="Wedding story" aside={<DraftStatus project={project} kind="narrative" />}>
      {!draft ? (
        <GenerateBlock
          actions={actions}
          kind="narrative"
          label="Write the story"
          blocked={hasContext ? null : "Add at least one confirmed detail or creative note in step 2 first."}
        />
      ) : (
        <>
          <Hint>
            The carousel and blog post are written from this story. Edit it until it is right, then approve it.
          </Hint>
          <GrowingTextarea
            className={`${inputClass} mt-3 min-h-56 leading-relaxed`}
            aria-label="Wedding story"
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
            <summary className="cursor-pointer font-medium">What the AI originally wrote, and what it drew on</summary>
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
          <DraftActions project={project} actions={actions} kind="narrative" getText={() => draft.text} />
          <FeedbackPanel project={project} actions={actions} kind="narrative" />
        </>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------- carousel */

export function CarouselSection({ project, actions }: SectionProps) {
  const draft = project.carousel;
  const flags = useMemo(
    () =>
      draft
        ? findUnconfirmedInProject(
            project,
            [draft.concept, ...draft.slides.map((s) => s.caption), draft.postCaption].join("\n"),
          )
        : [],
    [project, draft],
  );
  const blocked = !project.narrative?.approved
    ? "Approve the story in step 3 first."
    : project.photos.length === 0
      ? "Add at least one photo in step 1 first."
      : null;

  const setSlides = (slides: { photoId: string | null; caption: string }[]) =>
    actions.edit({ carousel: { slides } }, (next) => {
      if (next.carousel) {
        next.carousel.slides = slides;
        next.carousel.approved = false;
      }
    });

  return (
    <Card id={STEP_IDS.carousel} step={4} title="Instagram carousel" aside={<DraftStatus project={project} kind="carousel" />}>
      {!draft ? (
        <GenerateBlock actions={actions} kind="carousel" label="Write the carousel" blocked={blocked} />
      ) : (
        <>
          <StaleNotice project={project} kind="carousel" />
          <div className="space-y-4">
            <Field label="Concept">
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

            <div>
              <span className="mb-1 block text-sm font-medium text-stone-700">Slides, in posting order</span>
              <ol className="space-y-3">
                {draft.slides.map((slide, index) => (
                  <li key={index} className="flex gap-3 rounded-md border border-stone-200 p-3">
                    <div className="w-24 shrink-0 space-y-1">
                      {slide.photoId ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumbUrl(project, slide.photoId)}
                          alt={`Slide ${index + 1}`}
                          loading="lazy"
                          decoding="async"
                          className="aspect-square w-full rounded border border-stone-200 object-cover"
                        />
                      ) : (
                        <div className="flex aspect-square w-full items-center justify-center rounded border border-dashed border-stone-300 text-xs text-stone-500">
                          No photo
                        </div>
                      )}
                      <select
                        className="min-h-11 w-full rounded border border-stone-300 bg-white px-1 text-sm sm:min-h-8 sm:text-xs"
                        aria-label={`Photo for slide ${index + 1}`}
                        value={slide.photoId ?? ""}
                        onChange={(event) =>
                          setSlides(
                            draft.slides.map((s, i) =>
                              i === index ? { ...s, photoId: event.target.value || null } : s,
                            ),
                          )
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
                    <div className="flex-1 space-y-2">
                      <GrowingTextarea
                        className={`${inputClass} min-h-20`}
                        aria-label={`Caption for slide ${index + 1}`}
                        value={slide.caption}
                        maxLength={600}
                        onChange={(event) =>
                          setSlides(
                            draft.slides.map((s, i) => (i === index ? { ...s, caption: event.target.value } : s)),
                          )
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
              <Button
                className="mt-3"
                disabled={draft.slides.length >= 12}
                onClick={() => setSlides([...draft.slides, { photoId: null, caption: "" }])}
              >
                Add a slide
              </Button>
            </div>

            <Field label="Post caption">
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
          </div>
          <UnconfirmedList project={project} actions={actions} flags={flags} />
          <DraftActions project={project} actions={actions} kind="carousel" getText={() => carouselToText(project)} />
          <FeedbackPanel project={project} actions={actions} kind="carousel" />
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ blog */

export function BlogSection({ project, actions }: SectionProps) {
  const draft = project.blog;
  const flags = useMemo(
    () => (draft ? findUnconfirmedInProject(project, `# ${draft.title}\n${draft.body}`) : []),
    [project, draft],
  );

  return (
    <Card id={STEP_IDS.blog} step={5} title="Blog post" aside={<DraftStatus project={project} kind="blog" />}>
      {!draft ? (
        <GenerateBlock
          actions={actions}
          kind="blog"
          label="Write the blog post"
          blocked={project.narrative?.approved ? null : "Approve the story in step 3 first."}
        />
      ) : (
        <>
          <StaleNotice project={project} kind="blog" />
          <div className="space-y-4">
            <Field label="Title">
              <input
                className={inputClass}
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
                className={`${inputClass} min-h-96 leading-relaxed`}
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
          <UnconfirmedList project={project} actions={actions} flags={flags} />
          <DraftActions project={project} actions={actions} kind="blog" getText={() => blogToMarkdown(project)} />
          <FeedbackPanel project={project} actions={actions} kind="blog" />
        </>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------- export */

export function ExportSection({ project, actions }: SectionProps) {
  // Record the first export once, to time the whole session.
  const markExported = () => {
    if (project.firstExportedAt) return;
    const now = new Date().toISOString();
    actions.edit({ exported: true }, (draft) => {
      draft.firstExportedAt ??= now;
    });
  };
  const minutes = minutesBetween(project.createdAt, project.firstExportedAt);
  const count = approvedCount(project);
  const fileName = `${project.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "drafts"}.txt`;
  return (
    <Card id={STEP_IDS.export} step={6} title="Export" aside={<Badge tone="neutral">{count} of 3 approved</Badge>}>
      <Hint>
        Download everything you have approved as one text file, or copy it to paste somewhere else. Nothing is
        published or sent anywhere; you decide where it goes.
      </Hint>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={count === 0}
          onClick={() => {
            downloadText(fileName, buildExportMarkdown(project));
            markExported();
          }}
        >
          Download approved drafts
        </Button>
        {count > 0 && <CopyButton getText={() => buildExportMarkdown(project)} onCopied={markExported} />}
      </div>
      {/* Kept for measuring the trial; not shown, since it means nothing to the photographer. */}
      {minutes !== null && <span hidden data-elapsed-minutes={minutes} />}
      {count === 0 && <p className="mt-2 text-sm text-stone-500">Approve at least one draft to export it.</p>}
    </Card>
  );
}
