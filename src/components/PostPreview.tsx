"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { PaneSwap } from "./PaneSwap";
import { ApiError, api, jsonRequest } from "@/lib/client";
import { askUpgrade } from "@/lib/planClient";
import { PAID_PLATFORMS } from "@/lib/plans";
import { notePlatforms } from "@/lib/companion/readContext";
import { GOOGLE_BUTTON_WORDS, PLATFORMS, PLATFORM_RULES, foldCaption, mediaProblems, platformWarnings, type GoogleButton, type Platform } from "@/lib/platforms";
import type { PhotoFocus } from "@/lib/types";
import { Collapsible } from "./brand";
import { VideoTile, type PreviewMediaMeta } from "./PlayableVideo";
import { ChevronLeftIcon, PlusIcon } from "./icons";
import { Marked } from "./companion/TipMarks";
import { GrowingTextarea } from "./ui";
import { useProfile } from "@/lib/companion/store";
import {
  BrandMark,
  brandMarkFits,
  BookmarkGlyph,
  FacebookCommentGlyph,
  FacebookShareGlyph,
  GlobeGlyph,
  HeartGlyph,
  InstagramCommentGlyph,
  LinkedInCommentGlyph,
  MoreGlyph,
  PaperPlaneGlyph,
  RoundRepostGlyph,
  ThreadsReplyGlyph,
  ThumbsUpGlyph,
  XReplyGlyph,
  XRepostGlyph,
  XShareGlyph,
  XViewsGlyph,
} from "./platformIcons";

/** Whether the platform chips can carry logos at 16px (each platform's smallest-size rule); if one can't, none do. */
const LOGOS_IN_CHIPS = PLATFORMS.every((p) => brandMarkFits(p, 16));

/**
 * The social post as it would look once posted, on each platform the
 * photographer chose. One preview shows at a time; arrows and dots move
 * between them. The choice of platforms is saved with their settings, so
 * the next shoot starts with the same ones.
 */
export type { PreviewMediaMeta } from "./PlayableVideo";

/** Sent on window with the platforms chosen (detail: Platform[]) whenever they load or change. */
export const PLATFORMS_EVENT = "cc:platforms";

/** How the post's photos are framed: the Instagram frame's shape, and where each photo is cropped. */
export interface PhotoLook {
  /** CSS aspect-ratio of Instagram's frame. */
  aspect: string;
  focus: (photoId: string) => PhotoFocus;
}

const Look = createContext<PhotoLook | null>(null);
/** What a pin and a Google update carry besides words and photos. */
export interface PostExtras {
  /** The pin's title. */
  pinTitle?: string;
  /** Where a tap on the pin goes. */
  pinLink?: string;
  /** Where the Google update's button goes. */
  buttonLink?: string;
  /** The Google update's button. */
  button?: GoogleButton;
}
const Extras = createContext<PostExtras>({});
/** The post's own words, editable right in the preview: tap them to change them. */
export interface CaptionEdit {
  /** The words as written for a platform (without the vendor credits added at the end). */
  value: (platform: Platform) => string;
  onChange: (platform: Platform, text: string) => void;
  /** Opens the photos, crop and order: an "Edit photos" chip takes the post's ··· place. */
  onEditPhotos?: () => void;
}
const EditWords = createContext<CaptionEdit | null>(null);
const MediaLookup = createContext<((photoId: string) => PreviewMediaMeta | null) | null>(null);

export function PostPreview({
  caption,
  photoIds,
  photoSrc,
  author,
  onPlatform,
  look = null,
  mediaFor,
  allMediaIds,
  extras = {},
  editCaption = null,
}: {
  /** A pin's title and link, and a Google update's button. */
  extras?: PostExtras;
  /** When given, the words in the post can be tapped and edited in place. */
  editCaption?: CaptionEdit | null;
  /** The words, or the words for each platform when some have their own. */
  caption: string | ((platform: Platform) => string);
  /** How the photos are framed. Without it: portrait, centered. */
  look?: PhotoLook | null;
  photoIds: string[];
  photoSrc: (photoId: string) => string;
  /** Optional media info (kind, inline video URL, duration) so videos play in the preview. */
  mediaFor?: (photoId: string) => PreviewMediaMeta | null;
  /** Optional full list of uploaded media IDs in the shoot so videos/all files can be previewed too. */
  allMediaIds?: string[];
  /** The photographer's name, as it would show on the post. */
  author: string;
  /** Told which platform's preview is on screen. */
  onPlatform?: (platform: Platform) => void;
}) {
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  /** How many platforms the plan previews at once; null for all. */
  const [limit, setLimit] = useState<number | null>(null);
  const [active, setActive] = useState<Platform>("instagram");
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The platform choice is saved and rarely changes, so it stays folded away until asked for. */
  const [choosing, setChoosing] = useState(false);
  /** The post in the feed, or on your profile among your other posts. */
  const [view, setView] = useState<"post" | "profile">("post");

  /** Which uploaded files to preview: the post's chosen media, all uploaded files, or uploaded videos only. */
  const [mediaScope, setMediaScope] = useState<"post" | "all" | "videos">("post");

  /** True when the saved platforms couldn't be read; nothing is changed until they are. */
  const [loadFailed, setLoadFailed] = useState(false);
  /** Bumped by "Try again" to load the saved platforms once more. */
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    api<{ settings: { platforms?: Platform[] }; platformLimit?: number | null }>("/api/settings")
      .then((result) => {
        if (cancelled) return;
        setLimit(typeof result.platformLimit === "number" ? result.platformLimit : null);
        const chosen = result.settings.platforms?.length ? result.settings.platforms : (["instagram"] as Platform[]);
        setPlatforms(chosen);
        setActive(chosen[0]);
        window.dispatchEvent(new CustomEvent(PLATFORMS_EVENT, { detail: chosen }));
        setLoadFailed(false);
      })
      .catch(() => {
        if (cancelled) return;
        // Still show the post, but say why the other platforms aren't there.
        setPlatforms((now) => now ?? ["instagram"]);
        setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The companion checks the caption fits the platforms you post to.
  useEffect(() => {
    if (platforms) notePlatforms(platforms);
  }, [platforms]);
  const index = platforms ? Math.max(0, platforms.indexOf(active)) : 0;
  const current = platforms ? platforms[index] : active;
  return (
    <Look.Provider value={look}>
      <Extras.Provider value={extras}>
      <MediaLookup.Provider value={mediaFor ?? null}>
      <EditWords.Provider value={editCaption}>
        <PostPreviewBody
          {...{
            caption: typeof caption === "function" ? caption(current) : caption,
            photoIds,
            allMediaIds: allMediaIds ?? photoIds,
            mediaScope,
            setMediaScope,
            photoSrc,
            author,
            onPlatform,
            platforms,
            setPlatforms,
            limit,
            index,
            current,
            setActive,
            saveError,
            setSaveError,
            loadFailed,
            retry: () => setAttempt((n) => n + 1),
            choosing,
            setChoosing,
            view,
            setView,
          }}
        />
      </EditWords.Provider>
      </MediaLookup.Provider>
      </Extras.Provider>
    </Look.Provider>
  );
}

function PostPreviewBody({
  caption,
  photoIds,
  allMediaIds,
  mediaScope,
  setMediaScope,
  photoSrc,
  author,
  onPlatform,
  platforms,
  setPlatforms,
  limit,
  index,
  current,
  setActive,
  saveError,
  setSaveError,
  loadFailed,
  retry,
  choosing,
  setChoosing,
  view,
  setView,
}: {
  caption: string;
  photoIds: string[];
  allMediaIds: string[];
  mediaScope: "post" | "all" | "videos";
  setMediaScope: (s: "post" | "all" | "videos") => void;
  photoSrc: (photoId: string) => string;
  author: string;
  onPlatform?: (platform: Platform) => void;
  platforms: Platform[] | null;
  setPlatforms: (p: Platform[]) => void;
  limit: number | null;
  index: number;
  current: Platform;
  setActive: (p: Platform) => void;
  saveError: string | null;
  setSaveError: (e: string | null) => void;
  loadFailed: boolean;
  /** Loads the saved platforms again after a failed load. */
  retry: () => void;
  choosing: boolean;
  setChoosing: (c: boolean) => void;
  view: "post" | "profile";
  setView: (v: "post" | "profile") => void;
}) {
  const mediaLookup = useContext(MediaLookup);
  /** The platforms not previewed yet, shown only after "+ N more places". */
  const [morePlaces, setMorePlaces] = useState(false);
  useEffect(() => {
    onPlatform?.(current);
  }, [current, onPlatform]);
  if (!platforms) return <div className="min-h-[28rem]" aria-busy="true" />;

  const go = (to: number) => {
    const next = platforms[to];
    if (!next || next === current) return;
    setActive(next);
  };

  /** On Free, once the plan's platforms are chosen, adding one asks to upgrade. */
  const full = limit !== null && platforms.length >= limit;
  const toggle = (platform: Platform) => {
    // Saving now would overwrite platforms that were saved but never loaded.
    if (loadFailed) return;
    const on = platforms.includes(platform);
    if (on && platforms.length === 1) return;
    if (!on && limit !== null && PAID_PLATFORMS.includes(platform)) {
      askUpgrade({ plan: "creator", message: `${PLATFORM_RULES[platform].name} comes with Creator.` });
      return;
    }
    if (!on && limit !== null && platforms.length >= limit) {
      askUpgrade({ plan: "creator", message: `Free previews ${limit} platforms at a time. Every platform comes with Creator.` });
      return;
    }
    const next = PLATFORMS.filter((p) => (p === platform ? !on : platforms.includes(p)));
    const previous = platforms;
    setPlatforms(next);
    setSaveError(null);
    if (!on) {
      // Show the one just added, so the choice has a visible result.
      setActive(platform);
    } else if (platform === current) {
      setActive(next[Math.min(index, next.length - 1)]);
    }
    // The photo and video picker checks the post against these.
    window.dispatchEvent(new CustomEvent(PLATFORMS_EVENT, { detail: next }));
    api("/api/settings", jsonRequest("PATCH", { platforms: next })).catch((error) => {
      setPlatforms(previous);
      window.dispatchEvent(new CustomEvent(PLATFORMS_EVENT, { detail: previous }));
      // A plan refusal opens the upgrade sheet on its own; anything else is a real failure.
      if (!(error instanceof ApiError && error.status === 402)) setSaveError("Couldn't save your platforms. Try again.");
    });
  };

  const videoIds = allMediaIds.filter((id) => mediaLookup?.(id)?.kind === "video");
  const hasExtraUploads = allMediaIds.some((id) => !photoIds.includes(id));
  const activeScope: "post" | "all" | "videos" =
    mediaScope === "videos" && videoIds.length === 0
      ? "post"
      : mediaScope === "all" && !hasExtraUploads
        ? "post"
        : mediaScope;
  const scopedIds = activeScope === "videos" ? videoIds : activeScope === "all" ? allMediaIds : photoIds;
  const warnings = platformWarnings(current, caption, scopedIds.length);
  // What the platform would refuse outright (photos with a video on LinkedIn, a long video in an Instagram carousel...).
  const refusals =
    activeScope === "post"
      ? mediaProblems(
          current,
          scopedIds.slice(0, PLATFORM_RULES[current].maxPhotos).map((id) => {
            const media = mediaLookup?.(id);
            return { kind: media?.kind ?? "image", seconds: media?.durationSeconds };
          }),
        )
      : [];
  const shownPhotos = activeScope === "post" ? scopedIds.slice(0, PLATFORM_RULES[current].maxPhotos) : scopedIds;

  const others = PLATFORMS.filter((p) => !platforms.includes(p));
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Platforms" className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {platforms.map((platform, i) => (
            <button
              key={platform}
              type="button"
              aria-pressed={i === index}
              onClick={() => go(i)}
              className="cc-chip"
            >
              <BrandMark brand={platform} size={16} tooSmall="hide" row={PLATFORMS} />
              {PLATFORM_RULES[platform].name}
            </button>
          ))}
          {/* The rest wait behind one chip, so the post comes first; one tap shows them all. */}
          {!loadFailed && others.length > 0 && (
            <button type="button" aria-expanded={morePlaces} onClick={() => setMorePlaces(!morePlaces)} className="cc-chip border-dashed text-stone-600">
              {morePlaces ? "Fewer places" : `+ ${others.length} more ${others.length === 1 ? "place" : "places"}`}
            </button>
          )}
          {!loadFailed && (platforms.length > 1 || choosing) && (
            <button
              type="button"
              aria-expanded={choosing}
              onClick={() => setChoosing(!choosing)}
              className="cc-b cc-b-sm cc-b-ghost !text-stone-600"
            >
              {choosing ? "Done" : "Edit"}
            </button>
          )}
          {/* In the feed, or on your profile among your other posts: two quiet words at the row's end (Dec 9 preview). */}
          <span role="group" aria-label="Show" className="ml-auto flex items-center gap-1 fs-13 text-[var(--ink-muted)]">
            {(["post", "profile"] as const).map((v, i) => (
              <span key={v} className="contents">
                {i > 0 && <span aria-hidden>·</span>}
                <button
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={`min-h-8 px-0.5 ${view === v ? "text-[var(--ink-muted)]" : "font-medium text-[var(--ink)] underline underline-offset-2"}`}
                >
                  {v === "post" ? "Feed" : "Profile"}
                </button>
              </span>
            ))}
          </span>
        </div>
        <Collapsible open={morePlaces && !loadFailed && others.length > 0}>
          <div className="flex flex-wrap items-center gap-1.5">
            {others.map((platform) => (
              <button
                key={platform}
                type="button"
                onClick={() => toggle(platform)}
                aria-label={`Add ${PLATFORM_RULES[platform].name}`}
                title={full ? `Free previews ${limit} platforms at a time` : `Preview on ${PLATFORM_RULES[platform].name} too`}
                className="cc-chip border-dashed text-stone-500 max-sm:gap-1 max-sm:px-2.5"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <BrandMark brand={platform} size={16} tooSmall="hide" row={PLATFORMS} />
                {/* On a phone the logo alone keeps the row short (the button's label still names it), when the logos can show. */}
                <span className={LOGOS_IN_CHIPS ? "max-sm:hidden" : undefined}>{PLATFORM_RULES[platform].name}</span>
              </button>
            ))}
          </div>
        </Collapsible>
        <Collapsible open={choosing && !loadFailed}>
          <div className="space-y-1.5 rounded-[14px] border border-stone-200 bg-surface p-3">
            <p className="cc-mono">Where you post</p>
            <div className="flex flex-wrap gap-1.5">
              {PLATFORMS.map((platform) => {
                const on = platforms.includes(platform);
                const last = on && platforms.length === 1;
                return (
                  <button
                    key={platform}
                    type="button"
                    aria-pressed={on}
                    aria-disabled={last || undefined}
                    title={last ? "Keep at least one platform" : undefined}
                    onClick={() => toggle(platform)}
                    className={`cc-chip ${on ? "" : "text-stone-500"} ${last ? "cursor-default" : ""}`}
                  >
                    <BrandMark brand={platform} size={16} tooSmall="hide" row={PLATFORMS} />
                    {PLATFORM_RULES[platform].name}
                    {on && <span className="sr-only"> (on)</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </Collapsible>
        {loadFailed && (
          <p className="cc-rise flex flex-wrap items-center gap-2 text-sm text-red-700" role="alert">
            Couldn&apos;t load the platforms you post to.
            <button type="button" onClick={retry} className="cc-b cc-b-sm cc-b-ghost">
              Try again
            </button>
          </p>
        )}
        {saveError && !loadFailed && (
          <p className="cc-rise text-sm text-red-700" role="alert">
            {saveError}
          </p>
        )}
      </div>

      <section aria-roledescription="carousel" aria-label="How the post will look" className="space-y-3">
        <p className="sr-only" aria-live="polite">
          How it looks on {PLATFORM_RULES[current].name}, {view === "post" ? "in the feed" : "on your profile"}
        </p>
        {(videoIds.length > 0 || hasExtraUploads) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="Preview media" className="cc-seg">
              <button type="button" aria-pressed={activeScope === "post"} onClick={() => setMediaScope("post")}>
                Post ({photoIds.length})
              </button>
              {hasExtraUploads && (
                <button type="button" aria-pressed={activeScope === "all"} onClick={() => setMediaScope("all")}>
                  All uploads ({allMediaIds.length})
                </button>
              )}
              {videoIds.length > 0 && (
                <button type="button" aria-pressed={activeScope === "videos"} onClick={() => setMediaScope("videos")}>
                  Videos ({videoIds.length})
                </button>
              )}
            </div>
            {videoIds.length > 0 && (
              <span className="text-xs text-stone-500">Tap play on any video to watch it in the preview.</span>
            )}
          </div>
        )}

        {/* One platform's preview leaves, then the next slides in from its side. */}
        <PaneSwap id={`${current}:${view}`} order={index}>
          <div
            role="group"
            aria-roledescription="slide"
            aria-label={`${PLATFORM_RULES[current].name} ${view === "post" ? "preview" : "profile"}`}
            className="mx-auto w-full max-w-[30rem] overflow-hidden rounded-[20px] border border-stone-200 bg-surface fs-15 leading-snug text-stone-900 shadow-[var(--shadow-float)]"
          >
            {view === "post" ? (
              <PlatformPost platform={current} caption={caption} photoIds={shownPhotos} photoSrc={photoSrc} author={author} />
            ) : (
              <EditWords.Provider value={null}>
                <ProfileView platform={current} caption={caption} photoIds={shownPhotos} photoSrc={photoSrc} author={author} />
              </EditWords.Provider>
            )}
          </div>
        </PaneSwap>

        {refusals.map((problem) => (
          <p key={problem} role="alert" className="cc-rise rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            {problem} As it is, this post can&apos;t go to {PLATFORM_RULES[current].name}.
          </p>
        ))}
        {warnings.map((warning) => (
          <p key={warning} className="cc-rise rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {warning}
          </p>
        ))}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------ the posts */

type PostProps = { caption: string; photoIds: string[]; photoSrc: (id: string) => string; author: string };

function PlatformPost({ platform, ...props }: PostProps & { platform: Platform }) {
  switch (platform) {
    case "instagram":
      return <InstagramPost {...props} />;
    case "facebook":
      return <FacebookPost {...props} />;
    case "linkedin":
      return <LinkedInPost {...props} />;
    case "x":
      return <XPost {...props} />;
    case "threads":
      return <ThreadsPost {...props} />;
    case "bluesky":
      return <BlueskyPost {...props} />;
    case "pinterest":
      return <PinterestPin {...props} />;
    case "google":
      return <GooglePost {...props} />;
  }
}

/** Your photo from Settings, or your initial. */
function Avatar({ name, size = "h-9 w-9" }: { name: string; size?: string }) {
  const { photo } = useProfile();
  // eslint-disable-next-line @next/next/no-img-element -- a small data URL from this browser
  if (photo) return <img src={photo} alt="" aria-hidden className={`${size} shrink-0 rounded-full object-cover`} />;
  return (
    <span
      aria-hidden
      className={`${size} flex shrink-0 items-center justify-center rounded-full bg-[var(--peri-tint)] text-sm font-semibold text-stone-800`}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** A username made from the photographer's name, as Instagram, Threads and X show one. */
const usernameOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9_.]/g, "") || "you";

/** The "⋯" menu at the top right of every post. */
function MoreMenu() {
  const edit = useContext(EditWords);
  if (edit?.onEditPhotos) {
    return (
      <button type="button" onClick={edit.onEditPhotos} className="cc-chip ml-auto !min-h-7 shrink-0 !px-2.5 !text-xs">
        Edit photos
      </button>
    );
  }
  return (
    <span className="ml-auto shrink-0 text-stone-600" aria-hidden>
      <MoreGlyph />
    </span>
  );
}

/** The caption, cut where the platform cuts it, with its "more" to open the rest. */
function Caption({ platform, text, lead }: { platform: Platform; text: string; lead?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const edit = useContext(EditWords);
  const { shown, cut } = foldCaption(text, platform);
  const more = PLATFORM_RULES[platform].more;
  if (edit && editing) {
    return (
      <GrowingTextarea
        autoFocus
        aria-label={`The words for ${PLATFORM_RULES[platform].name}`}
        className="cc-text cc-appear w-full"
        value={edit.value(platform)}
        maxLength={4000}
        onChange={(event) => edit.onChange(platform, event.target.value)}
        onBlur={() => setEditing(false)}
      />
    );
  }
  if (edit) {
    // The post's words are the place to change them: a tap opens them as a text box.
    // Computers edit them in a card beside the post instead (sections.tsx), so the post shows the photos.
    return (
      <div className="grid gap-1.5 min-[900px]:hidden">
        <div
          role="button"
          tabIndex={0}
          aria-label={`Edit the words for ${PLATFORM_RULES[platform].name}`}
          onClick={() => setEditing(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setEditing(true);
            }
          }}
          className="-mx-1.5 cursor-text rounded-lg px-1.5 py-0.5 transition-colors hover:bg-stone-100 focus-visible:bg-stone-100"
        >
          {text.trim() ? (
            <p className="whitespace-pre-line break-words">
              {lead}
              <Marked text={text.trim()} />
            </p>
          ) : (
            <p className="text-stone-500">No caption yet. Tap to write one.</p>
          )}
        </div>
        <span className="fs-12 text-stone-500">Tap the words to edit them.</span>
      </div>
    );
  }
  if (!text.trim()) return <p className="text-stone-500">No caption yet.</p>;
  return (
    <p className="whitespace-pre-line break-words">
      {lead}
      <Marked text={open || !cut ? text.trim() : shown} />
      {cut && !open && (
        <>
          {"… "}
          <button type="button" onClick={() => setOpen(true)} className="font-medium text-stone-500 hover:underline">
            {more}
          </button>
        </>
      )}
    </p>
  );
}

function Photo({
  src,
  id,
  className = "",
  active = true,
  compact = false,
}: {
  src: string;
  id: string;
  className?: string;
  /** When false (an off-screen carousel slide), any playing video pauses automatically. */
  active?: boolean;
  /** Hides the center play button when covered by a "+N" overlay. */
  compact?: boolean;
}) {
  const look = useContext(Look);
  const mediaLookup = useContext(MediaLookup);
  const focus = look?.focus(id);
  const media = mediaLookup?.(id);
  const style = focus ? { objectPosition: `${focus.x * 100}% ${focus.y * 100}%` } : undefined;

  if (media?.kind === "video" && (media.videoSrc || media.playableSrc)) {
    return <VideoTile media={media} poster={src} className={className} style={style} active={active} compact={compact} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      className={`h-full w-full bg-stone-200 object-cover ${className}`}
      style={style}
    />
  );
}

function NoPhotos() {
  return <div className="flex aspect-[4/5] items-center justify-center bg-stone-100 text-sm text-stone-500">No photos or videos chosen</div>;
}

/* ---------------------------------------------------------- Instagram */

function InstagramPost({ caption, photoIds, photoSrc, author }: PostProps) {
  const [slide, setSlide] = useState(0);
  const at = Math.min(slide, Math.max(0, photoIds.length - 1));
  const username = usernameOf(author);
  return (
    <div>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <Avatar name={author} size="h-8 w-8" />
        <span className="text-sm font-semibold">{username}</span>
        <MoreMenu />
      </div>
      {photoIds.length === 0 ? (
        <NoPhotos />
      ) : (
        <SwipeCarousel photoIds={photoIds} photoSrc={photoSrc} at={at} onChange={setSlide} />
      )}
      {photoIds.length > 1 && (
        <div className="flex justify-center gap-1 pt-2.5" aria-hidden>
          {photoIds.map((id, i) => (
            <span key={`${id}:${i}`} className={`h-1.5 w-1.5 rounded-full ${i === at ? "bg-[var(--peri)]" : "bg-stone-300"}`} />
          ))}
        </div>
      )}
      <div className={`flex items-center gap-4 px-3 text-stone-900 ${photoIds.length > 1 ? "pt-1" : "pt-3"}`}>
        <HeartGlyph />
        <InstagramCommentGlyph />
        <RoundRepostGlyph />
        <PaperPlaneGlyph />
        <span className="ml-auto">
          <BookmarkGlyph />
        </span>
      </div>
      <div className="space-y-1 px-3 pb-3 pt-2.5 text-sm">
        <Caption platform="instagram" text={caption} lead={<span className="font-semibold">{username} </span>} />
        <p className="text-xs text-stone-500">Just now</p>
      </div>
    </div>
  );
}

/**
 * The post's photos, side by side: on a phone the strip follows your finger
 * and settles on the nearest photo (a quick flick is enough); the arrows and
 * the left and right keys work too. A vertical drag still scrolls the page.
 */
function SwipeCarousel({
  photoIds,
  photoSrc,
  at,
  onChange,
}: {
  photoIds: string[];
  photoSrc: (id: string) => string;
  at: number;
  onChange: (index: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  // `vx`/`vt`: the last bit of movement, so a flick after a pause still counts.
  const drag = useRef<{ x: number; y: number; w: number; dx: number; axis: "x" | "y" | null; id: number; vx: number; vt: number; v: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const count = photoIds.length;
  const go = (index: number) => onChange(Math.max(0, Math.min(count - 1, index)));

  const place = (dx: number) => {
    if (strip.current) strip.current.style.transform = `translateX(calc(${-at * 100}% + ${dx.toFixed(1)}px))`;
  };

  const look = useContext(Look);
  return (
    <div
      ref={box}
      style={look ? { aspectRatio: look.aspect } : undefined}
      className="relative aspect-[4/5] touch-pan-y touch-pinch-zoom overflow-hidden bg-stone-200 outline-none focus-visible:ring-2 focus-visible:ring-[var(--comp-strong)]"
      tabIndex={count > 1 ? 0 : undefined}
      role={count > 1 ? "region" : undefined}
      aria-roledescription={count > 1 ? "carousel" : undefined}
      aria-label={count > 1 ? `Photo ${at + 1} of ${count}` : undefined}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") go(at + 1);
        else if (event.key === "ArrowLeft") go(at - 1);
        else return;
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        if (count < 2 || (event.pointerType === "mouse" && event.button !== 0)) return;
        if ((event.target as HTMLElement).closest("button, video, a")) return;
        // One finger at a time: a second one doesn't take over the swipe.
        if (drag.current) return;
        drag.current = { x: event.clientX, y: event.clientY, w: box.current?.clientWidth ?? 1, dx: 0, axis: null, id: event.pointerId, vx: event.clientX, vt: performance.now(), v: 0 };
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d || d.id !== event.pointerId) return;
        const dx = event.clientX - d.x;
        const dy = event.clientY - d.y;
        if (!d.axis && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
          d.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
          if (d.axis === "x") {
            box.current?.setPointerCapture(event.pointerId);
            setDragging(true);
          }
        }
        if (d.axis !== "x") return;
        // Past the first or last photo it gives a little, like the real app.
        const edge = (at === 0 && dx > 0) || (at === count - 1 && dx < 0);
        d.dx = edge ? dx * 0.3 : dx;
        const now = performance.now();
        if (now - d.vt >= 16) {
          d.v = (event.clientX - d.vx) / (now - d.vt);
          d.vx = event.clientX;
          d.vt = now;
        }
        place(d.dx);
      }}
      onPointerUp={(event) => {
        const d = drag.current;
        if (!d || d.id !== event.pointerId) return;
        drag.current = null;
        if (d.axis !== "x") return;
        setDragging(false);
        // Speed of the last movement (px per ms); a finger that stopped before lifting has none.
        const speed = performance.now() - d.vt > 100 ? 0 : d.v;
        let next = at;
        if (d.dx < -d.w * 0.2 || speed < -0.5) next++;
        else if (d.dx > d.w * 0.2 || speed > 0.5) next--;
        place(0);
        go(next);
      }}
      onPointerCancel={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        drag.current = null;
        setDragging(false);
        place(0);
      }}
    >
      <div
        ref={strip}
        className={`flex h-full w-full ${dragging ? "" : "transition-transform duration-300 ease-out motion-reduce:transition-none"}`}
        style={{ transform: `translateX(${-at * 100}%)` }}
      >
        {photoIds.map((id, i) => (
          <div key={`${id}:${i}`} className="h-full w-full shrink-0" aria-hidden={i !== at}>
            <Photo src={photoSrc(id)} id={id} active={i === at} className="pointer-events-none select-none" />
          </div>
        ))}
      </div>
      {count > 1 && (
        <>
          <span className="absolute right-2.5 top-2.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
            {at + 1}/{count}
          </span>
          {at > 0 && <PhotoArrow label="Previous photo" onClick={() => go(at - 1)} />}
          {at < count - 1 && <PhotoArrow next label="Next photo" onClick={() => go(at + 1)} />}
        </>
      )}
    </div>
  );
}

function PhotoArrow({ next, label, onClick }: { next?: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`absolute top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#1a1a1a] shadow ${
        next ? "right-2" : "left-2"
      }`}
    >
      <ChevronLeftIcon className={`h-4 w-4 ${next ? "rotate-180" : ""}`} />
    </button>
  );
}

/* --------------------------------------------- Facebook and LinkedIn */

function FacebookPost({ caption, photoIds, photoSrc, author }: PostProps) {
  return (
    <div>
      <div className="flex items-center gap-2.5 px-3 pt-3">
        <Avatar name={author} size="h-10 w-10" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{author}</p>
          <p className="flex items-center gap-1 text-xs text-stone-500">
            Just now · <GlobeGlyph />
          </p>
        </div>
        <MoreMenu />
      </div>
      <div className="px-3 py-2.5 text-sm">
        <Caption platform="facebook" text={caption} />
      </div>
      {photoIds.length === 0 ? <NoPhotos /> : <PhotoGrid photoIds={photoIds} photoSrc={photoSrc} tiles={5} />}
      <ActionBar
        actions={[
          ["Like", <ThumbsUpGlyph key="like" />],
          ["Comment", <FacebookCommentGlyph key="comment" />],
          ["Share", <FacebookShareGlyph key="share" />],
        ]}
      />
    </div>
  );
}

function LinkedInPost({ caption, photoIds, photoSrc, author }: PostProps) {
  return (
    <div>
      <div className="flex items-start gap-2.5 px-3 pt-3">
        <Avatar name={author} size="h-12 w-12" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{author}</p>
          <p className="flex items-center gap-1 text-xs text-stone-500">
            Now · <GlobeGlyph />
          </p>
        </div>
        <MoreMenu />
      </div>
      <div className="px-3 py-2.5 text-sm">
        <Caption platform="linkedin" text={caption} />
      </div>
      {photoIds.length === 0 ? <NoPhotos /> : <PhotoGrid photoIds={photoIds} photoSrc={photoSrc} tiles={4} />}
      <ActionBar
        actions={[
          ["Like", <ThumbsUpGlyph key="like" />],
          ["Comment", <LinkedInCommentGlyph key="comment" />],
          ["Repost", <RoundRepostGlyph key="repost" className="h-5 w-5" />],
          ["Send", <PaperPlaneGlyph key="send" className="h-5 w-5" />],
        ]}
      />
    </div>
  );
}

/** The row of labelled buttons under a Facebook or LinkedIn post. */
function ActionBar({ actions }: { actions: [string, ReactNode][] }) {
  return (
    <div className="mx-3 flex justify-around border-t border-stone-200 py-1.5 text-stone-600">
      {actions.map(([label, icon]) => (
        <span key={label} className="flex items-center gap-1.5 px-1 py-1 text-xs font-semibold sm:fs-13">
          {icon}
          {label}
        </span>
      ))}
    </div>
  );
}

/**
 * Several photos as the feed lays them out: one large photo with smaller
 * ones beneath, and "+N" on the last tile when there are more than fit.
 * Facebook fits five (two over three); LinkedIn fits four (one over three).
 */
function PhotoGrid({ photoIds, photoSrc, tiles }: { photoIds: string[]; photoSrc: (id: string) => string; tiles: 4 | 5 }) {
  const n = photoIds.length;
  const tile = (id: string, i: number, className: string, extra = 0) => (
    <div key={`${id}:${i}`} className={`relative ${className}`}>
      <Photo src={photoSrc(id)} id={id} compact={extra > 0} />
      {extra > 0 && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 text-2xl font-semibold text-white">+{extra}</span>
      )}
    </div>
  );
  if (n === 1) return tile(photoIds[0], 0, "aspect-[4/5]");
  if (n === 2) {
    return <div className="grid grid-cols-2 gap-0.5">{photoIds.map((id, i) => tile(id, i, "aspect-[1/1.3]"))}</div>;
  }
  if (tiles === 5 && n >= 5) {
    const extra = n - 5;
    return (
      <div className="space-y-0.5">
        <div className="grid grid-cols-2 gap-0.5">{photoIds.slice(0, 2).map((id, i) => tile(id, i, "aspect-square"))}</div>
        <div className="grid grid-cols-3 gap-0.5">
          {photoIds.slice(2, 5).map((id, i) => tile(id, i + 2, "aspect-square", i === 2 ? extra : 0))}
        </div>
      </div>
    );
  }
  const rest = photoIds.slice(1, 4);
  const extra = n - 4;
  return (
    <div className="space-y-0.5">
      {tile(photoIds[0], 0, "aspect-[4/3]")}
      <div className={`grid gap-0.5 ${rest.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
        {rest.map((id, i) => tile(id, i + 1, "aspect-square", i === 2 ? extra : 0))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ X */

function XPost({ caption, photoIds, photoSrc, author }: PostProps) {
  const n = photoIds.length;
  return (
    <div className="flex gap-2.5 p-3">
      <Avatar name={author} size="h-10 w-10" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-1 text-sm">
          <p className="min-w-0 truncate">
            <span className="font-bold">{author}</span> <span className="text-stone-500">@{usernameOf(author)} · now</span>
          </p>
          <MoreMenu />
        </div>
        <div className="fs-15">
          <Caption platform="x" text={caption} />
        </div>
        {n > 0 && (
          <div
            className={`grid gap-0.5 overflow-hidden rounded-2xl border border-stone-200 ${
              n === 1 ? "aspect-[4/5]" : "aspect-[16/10] grid-cols-2"
            } ${n >= 3 ? "grid-rows-2" : ""}`}
          >
            {photoIds.map((id, i) => (
              <div key={`${id}:${i}`} className={`min-h-0 ${n === 3 && i === 0 ? "row-span-2" : ""}`}>
                <Photo src={photoSrc(id)} id={id} />
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between pt-0.5 text-stone-500">
          <XReplyGlyph />
          <XRepostGlyph />
          <HeartGlyph className="h-[18px] w-[18px]" />
          <XViewsGlyph />
          <span className="flex gap-3">
            <BookmarkGlyph className="h-[18px] w-[18px]" />
            <XShareGlyph />
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Threads */

function ThreadsPost({ caption, photoIds, photoSrc, author }: PostProps) {
  return (
    <div className="flex gap-2.5 p-3">
      <Avatar name={author} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center gap-1.5 text-sm">
          <span className="font-semibold">{usernameOf(author)}</span>
          <span className="text-stone-500">now</span>
          <MoreMenu />
        </div>
        <div className="fs-15">
          <Caption platform="threads" text={caption} />
        </div>
        {photoIds.length > 0 && (
          <div className="-mr-3 flex gap-1.5 overflow-x-auto pb-1 pr-3 pt-1 [scrollbar-width:none]" tabIndex={0} aria-label="Photos, scroll sideways">
            {photoIds.map((id, i) => (
              <div
                key={`${id}:${i}`}
                className={`shrink-0 overflow-hidden rounded-lg ${photoIds.length === 1 ? "aspect-[4/5] w-full" : "aspect-[4/5] w-[62%]"}`}
              >
                <Photo src={photoSrc(id)} id={id} />
              </div>
            ))}
          </div>
        )}
        <div className="-ml-0.5 flex gap-5 pt-1 text-stone-800">
          <HeartGlyph className="h-5 w-5" />
          <ThreadsReplyGlyph />
          <RoundRepostGlyph className="h-5 w-5" />
          <PaperPlaneGlyph className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Bluesky */

function BlueskyPost({ caption, photoIds, photoSrc, author }: PostProps) {
  const n = photoIds.length;
  return (
    <div className="flex gap-2.5 p-3">
      <Avatar name={author} size="h-10 w-10" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-1 text-sm">
          <p className="min-w-0 truncate">
            <span className="font-bold">{author}</span> <span className="text-stone-500">@{usernameOf(author)}.bsky.social · now</span>
          </p>
          <MoreMenu />
        </div>
        <div className="fs-15">
          <Caption platform="bluesky" text={caption} />
        </div>
        {n > 0 && (
          <div className={`grid gap-1 overflow-hidden rounded-xl ${n === 1 ? "aspect-[4/5]" : "aspect-[16/10] grid-cols-2"} ${n >= 3 ? "grid-rows-2" : ""}`}>
            {photoIds.map((id, i) => (
              <div key={`${id}:${i}`} className={`min-h-0 ${n === 3 && i === 0 ? "row-span-2" : ""}`}>
                <Photo src={photoSrc(id)} id={id} />
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between pr-6 pt-0.5 text-stone-500">
          <ThreadsReplyGlyph className="h-[18px] w-[18px]" />
          <RoundRepostGlyph className="h-[18px] w-[18px]" />
          <HeartGlyph className="h-[18px] w-[18px]" />
          <MoreGlyph className="h-[18px] w-[18px]" />
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- Pinterest */

/** "rosewoodphoto.com", for where a pin or button goes. */
function hostOf(link: string | undefined): string {
  if (!link) return "";
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** A pin as it opens: the photo (2:3, Pinterest's shape), the title, the words and where it leads. */
function PinterestPin({ caption, photoIds, photoSrc, author }: PostProps) {
  const { pinTitle, pinLink } = useContext(Extras);
  const host = hostOf(pinLink);
  return (
    <div className="space-y-3 p-3">
      <div className="aspect-[2/3] overflow-hidden rounded-[18px] bg-stone-100">
        {photoIds[0] ? <Photo src={photoSrc(photoIds[0])} id={photoIds[0]} /> : <NoPhotos />}
      </div>
      {photoIds.length > 1 && <p className="text-xs text-stone-500">+{photoIds.length - 1} more in this pin</p>}
      <div className="flex items-center justify-between gap-2">
        {host ? <span className="truncate text-sm font-semibold underline">{host}</span> : <span className="text-sm text-stone-500">No link yet</span>}
        <span className="shrink-0 rounded-full bg-[#E60023] px-4 py-2 text-sm font-semibold text-white">Save</span>
      </div>
      <p className="text-xl font-semibold leading-tight">{pinTitle?.trim() || <span className="text-stone-500">No title yet</span>}</p>
      <div className="fs-15">
        <Caption platform="pinterest" text={caption} />
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Avatar name={author} size="h-8 w-8" />
        <span className="font-semibold">{author}</span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------- Google Business */

/** An update on the Business Profile, as Search and Maps show it: the photo, the words and the button. */
function GooglePost({ caption, photoIds, photoSrc, author }: PostProps) {
  const { button, buttonLink } = useContext(Extras);
  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center gap-2.5">
        <Avatar name={author} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{author}</p>
          <p className="text-sm text-stone-500">Just now</p>
        </div>
      </div>
      <div className="aspect-[4/3] overflow-hidden rounded-xl bg-stone-100">
        {photoIds[0] ? <Photo src={photoSrc(photoIds[0])} id={photoIds[0]} /> : <NoPhotos />}
      </div>
      <div className="fs-15">
        <Caption platform="google" text={caption} />
      </div>
      {button && (
        <span className="inline-flex rounded-full border border-stone-300 px-4 py-1.5 text-sm font-semibold text-[var(--ink)]">
          {GOOGLE_BUTTON_WORDS[button]}
          {button !== "CALL" && hostOf(buttonLink) && <span className="sr-only"> (goes to {hostOf(buttonLink)})</span>}
        </span>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- profiles */

/** An earlier post on your profile: a soft blank, so only this post draws the eye. */
function EarlierPost({ lines = 2 }: { lines?: number }) {
  return (
    <div aria-hidden className="flex gap-2.5 border-t border-stone-200 p-3 opacity-60">
      <span className="h-10 w-10 shrink-0 rounded-full bg-stone-200" />
      <div className="flex-1 space-y-2 pt-1">
        <span className="block h-2.5 w-1/3 rounded bg-stone-200" />
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className={`block h-2.5 rounded bg-stone-100 ${i === lines - 1 ? "w-2/3" : "w-full"}`} />
        ))}
      </div>
    </div>
  );
}

/**
 * The post where people meet it a second time: on your profile, newest
 * first above your earlier posts. Instagram shows the grid (3:4 tiles,
 * cropped from the middle); the others show your header, then the post.
 */
function ProfileView({ platform, ...props }: PostProps & { platform: Platform }) {
  const { author, photoIds, photoSrc } = props;
  const handle = usernameOf(author);
  if (platform === "instagram") {
    return (
      <div>
        <div className="flex items-center gap-4 px-4 pb-3 pt-4">
          <Avatar name={author} size="h-[72px] w-[72px]" />
          <div className="min-w-0 space-y-1">
            <p className="truncate text-base font-semibold">{handle}</p>
            <p className="truncate text-sm text-stone-600">{author}</p>
            <span aria-hidden className="block h-2 w-28 rounded bg-stone-100" />
          </div>
        </div>
        <div className="flex border-t border-stone-200 text-stone-900" aria-hidden>
          <span className="flex-1 border-b-2 border-stone-900 py-2 text-center text-xs font-semibold uppercase tracking-wide">Posts</span>
          <span className="flex-1 py-2 text-center text-xs uppercase tracking-wide text-stone-400">Reels</span>
          <span className="flex-1 py-2 text-center text-xs uppercase tracking-wide text-stone-400">Tagged</span>
        </div>
        <div className="grid grid-cols-3 gap-0.5">
          {Array.from({ length: 9 }, (_, i) =>
            i === 0 && photoIds[0] ? (
              <div key="new" className="relative aspect-[3/4]">
                <Photo src={photoSrc(photoIds[0])} id={photoIds[0]} />
                {photoIds.length > 1 && <span className="absolute right-1.5 top-1.5 h-3 w-3 rounded-[3px] border-2 border-white shadow" aria-label="More than one photo" />}
              </div>
            ) : (
              <div key={i} aria-hidden className="aspect-[3/4] bg-stone-100" />
            ),
          )}
        </div>
        <p className="px-3 py-2 text-xs text-stone-500">Your new post leads the grid, cropped to 3:4.</p>
      </div>
    );
  }
  const banner = platform === "x" || platform === "bluesky" || platform === "linkedin" || platform === "facebook";
  const at =
    platform === "bluesky" ? `@${handle}.bsky.social` : platform === "linkedin" ? "Photographer" : platform === "facebook" ? "Page" : `@${handle}`;
  return (
    <div>
      {banner && <div aria-hidden className="h-20 bg-[linear-gradient(135deg,var(--raised),var(--photo-mat))]" />}
      <div className={`px-4 ${banner ? "-mt-8" : "pt-4"} pb-3`}>
        <div className={platform === "threads" ? "flex items-start justify-between gap-3" : ""}>
          <div className={platform === "threads" ? "order-2" : ""}>
            <span className={`inline-block rounded-full ${banner ? "ring-4 ring-[var(--surface-color)]" : ""}`}>
              <Avatar name={author} size="h-16 w-16" />
            </span>
          </div>
          <div className="mt-1.5 min-w-0">
            <p className="truncate text-lg font-bold">{author}</p>
            <p className="truncate text-sm text-stone-500">{platform === "threads" ? handle : at}</p>
          </div>
        </div>
        <span aria-hidden className="mt-2 block h-2 w-40 rounded bg-stone-100" />
      </div>
      <div className="flex border-b border-stone-200 text-sm" aria-hidden>
        <span className="flex-1 border-b-2 border-stone-900 py-2 text-center font-semibold">{platform === "threads" ? "Threads" : "Posts"}</span>
        <span className="flex-1 py-2 text-center text-stone-400">{platform === "linkedin" ? "Activity" : "Media"}</span>
      </div>
      <PlatformPost platform={platform} {...props} />
      <EarlierPost />
      <EarlierPost lines={1} />
    </div>
  );
}
