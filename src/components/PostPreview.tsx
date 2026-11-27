"use client";

import { ViewTransition, addTransitionType, startTransition, useEffect, useState, type ReactNode } from "react";
import { api, jsonRequest } from "@/lib/client";
import { PLATFORMS, PLATFORM_RULES, foldCaption, platformWarnings, type Platform } from "@/lib/platforms";
import { ChevronLeftIcon } from "./icons";

/**
 * The social post as it would look once posted, on each platform the
 * photographer chose. One preview shows at a time; arrows and dots move
 * between them. The choice of platforms is saved with their settings, so
 * the next shoot starts with the same ones.
 */
export function PostPreview({
  caption,
  photoIds,
  photoSrc,
  author,
}: {
  caption: string;
  photoIds: string[];
  photoSrc: (photoId: string) => string;
  /** The photographer's name, as it would show on the post. */
  author: string;
}) {
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  const [active, setActive] = useState<Platform>("instagram");
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ settings: { platforms?: Platform[] } }>("/api/settings")
      .then((result) => {
        if (cancelled) return;
        const chosen = result.settings.platforms?.length ? result.settings.platforms : (["instagram"] as Platform[]);
        setPlatforms(chosen);
        setActive(chosen[0]);
      })
      .catch(() => {
        if (!cancelled) setPlatforms(["instagram"]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!platforms) return <div className="min-h-[28rem]" aria-busy="true" />;

  const index = Math.max(0, platforms.indexOf(active));
  const current = platforms[index];

  const go = (to: number) => {
    const next = platforms[to];
    if (!next || next === current) return;
    startTransition(() => {
      addTransitionType(to > index ? "preview-next" : "preview-back");
      setActive(next);
    });
  };

  const toggle = (platform: Platform) => {
    const on = platforms.includes(platform);
    if (on && platforms.length === 1) return;
    const next = PLATFORMS.filter((p) => (p === platform ? !on : platforms.includes(p)));
    const previous = platforms;
    setPlatforms(next);
    setSaveError(null);
    if (!on) {
      // Show the one just added, so the choice has a visible result.
      startTransition(() => {
        addTransitionType(next.indexOf(platform) > index ? "preview-next" : "preview-back");
        setActive(platform);
      });
    } else if (platform === current) {
      setActive(next[Math.min(index, next.length - 1)]);
    }
    api("/api/settings", jsonRequest("PATCH", { platforms: next })).catch(() => {
      setPlatforms(previous);
      setSaveError("Couldn't save your platforms. Try again.");
    });
  };

  const warnings = platformWarnings(current, caption, photoIds.length);
  const shownPhotos = photoIds.slice(0, PLATFORM_RULES[current].maxPhotos);

  return (
    <div className="space-y-3">
      <div role="group" aria-labelledby="post-to-label" className="space-y-1.5">
        <p id="post-to-label" className="text-sm font-medium text-stone-800">
          Post to
        </p>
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
                className={`min-h-11 rounded-full border px-3.5 text-sm sm:min-h-9 ${
                  on
                    ? "border-[var(--peri)] bg-[var(--peri-tint)] font-medium text-stone-900"
                    : "border-stone-300 bg-surface text-stone-600 hover:border-stone-400 hover:text-stone-800"
                } ${last ? "cursor-default" : ""}`}
              >
                {PLATFORM_RULES[platform].name}
              </button>
            );
          })}
        </div>
        {saveError && (
          <p className="cc-rise text-sm text-red-700" role="alert">
            {saveError}
          </p>
        )}
      </div>

      <section aria-roledescription="carousel" aria-label="How the post will look" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <NavButton label={index > 0 ? `Previous: ${PLATFORM_RULES[platforms[index - 1]].name}` : "Previous"} disabled={index === 0} onClick={() => go(index - 1)} />
          <p className="text-center text-sm text-stone-600" aria-live="polite">
            <span className="font-medium text-stone-900">{PLATFORM_RULES[current].name}</span>
            {platforms.length > 1 && (
              <span>
                {" "}
                · {index + 1} of {platforms.length}
              </span>
            )}
          </p>
          <NavButton
            next
            label={index < platforms.length - 1 ? `Next: ${PLATFORM_RULES[platforms[index + 1]].name}` : "Next"}
            disabled={index === platforms.length - 1}
            onClick={() => go(index + 1)}
          />
        </div>

        <div className="overflow-hidden rounded-2xl bg-[var(--photo-mat)] p-2 sm:p-4">
          <ViewTransition
            key={current}
            enter={{ "preview-next": "cc-swipe-next", "preview-back": "cc-swipe-back", default: "cc-pane" }}
            exit={{ "preview-next": "cc-swipe-next", "preview-back": "cc-swipe-back", default: "cc-pane" }}
            default="none"
          >
            <div
              role="group"
              aria-roledescription="slide"
              aria-label={`${PLATFORM_RULES[current].name} preview`}
              className="mx-auto w-full max-w-[26rem] overflow-hidden rounded-xl border border-stone-200 bg-surface text-[15px] leading-snug text-stone-900 shadow-[var(--shadow-float)]"
            >
              <PlatformPost platform={current} caption={caption} photoIds={shownPhotos} photoSrc={photoSrc} author={author} />
            </div>
          </ViewTransition>
        </div>

        {platforms.length > 1 && (
          <div className="flex justify-center gap-1" role="group" aria-label="Choose a preview">
            {platforms.map((platform, i) => (
              <button
                key={platform}
                type="button"
                aria-label={`Show ${PLATFORM_RULES[platform].name}`}
                aria-current={i === index || undefined}
                onClick={() => go(i)}
                className="flex h-8 w-8 items-center justify-center"
              >
                <span
                  className={`block h-2 rounded-full transition-[width,background-color] duration-300 ${
                    i === index ? "w-5 bg-[var(--peri)]" : "w-2 bg-stone-300"
                  }`}
                />
              </button>
            ))}
          </div>
        )}

        {warnings.map((warning) => (
          <p key={warning} className="cc-rise rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {warning}
          </p>
        ))}
      </section>
    </div>
  );
}

function NavButton({ next, label, disabled, onClick }: { next?: boolean; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full border border-stone-300 bg-surface text-stone-700 hover:bg-stone-100 disabled:opacity-35 sm:h-9 sm:w-9"
    >
      <ChevronLeftIcon className={`h-5 w-5 ${next ? "rotate-180" : ""}`} />
    </button>
  );
}

/* ------------------------------------------------------------ the posts */

type PostProps = { caption: string; photoIds: string[]; photoSrc: (id: string) => string; author: string };

function PlatformPost({ platform, ...props }: PostProps & { platform: Platform }) {
  switch (platform) {
    case "instagram":
      return <InstagramPost {...props} />;
    case "facebook":
      return <GridPost {...props} platform="facebook" />;
    case "linkedin":
      return <GridPost {...props} platform="linkedin" />;
    case "x":
      return <XPost {...props} />;
    case "threads":
      return <ThreadsPost {...props} />;
  }
}

function Avatar({ name, size = "h-9 w-9" }: { name: string; size?: string }) {
  return (
    <span
      aria-hidden
      className={`${size} flex shrink-0 items-center justify-center rounded-full bg-[var(--peri-tint)] text-sm font-semibold text-stone-800`}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

const handleOf = (name: string) => `@${name.toLowerCase().replace(/[^a-z0-9_]/g, "") || "you"}`;

/** The caption, cut where the platform cuts it, with its "more" to open the rest. */
function Caption({ platform, text, lead }: { platform: Platform; text: string; lead?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { shown, cut } = foldCaption(text, platform);
  const more = PLATFORM_RULES[platform].more;
  if (!text.trim()) return <p className="text-stone-400">No caption yet.</p>;
  return (
    <p className="whitespace-pre-line break-words">
      {lead}
      {open || !cut ? text.trim() : shown}
      {cut && !open && (
        <>
          {"… "}
          <button type="button" onClick={() => setOpen(true)} className="text-stone-500 hover:underline">
            {more}
          </button>
        </>
      )}
    </p>
  );
}

function Photo({ src, className = "" }: { src: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" decoding="async" className={`h-full w-full bg-stone-200 object-cover ${className}`} />;
}

function NoPhotos() {
  return <div className="flex aspect-[4/5] items-center justify-center bg-stone-100 text-sm text-stone-500">No photos chosen</div>;
}

function InstagramPost({ caption, photoIds, photoSrc, author }: PostProps) {
  const [slide, setSlide] = useState(0);
  const at = Math.min(slide, Math.max(0, photoIds.length - 1));
  return (
    <div>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <Avatar name={author} size="h-8 w-8" />
        <span className="text-sm font-semibold">{author}</span>
      </div>
      {photoIds.length === 0 ? (
        <NoPhotos />
      ) : (
        <div className="relative aspect-[4/5] bg-stone-200">
          <div key={photoIds[at]} className="cc-appear-now h-full w-full">
            <Photo src={photoSrc(photoIds[at])} />
          </div>
          {photoIds.length > 1 && (
            <>
              <span className="absolute right-2.5 top-2.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
                {at + 1}/{photoIds.length}
              </span>
              {at > 0 && <PhotoArrow label="Previous photo" onClick={() => setSlide(at - 1)} />}
              {at < photoIds.length - 1 && <PhotoArrow next label="Next photo" onClick={() => setSlide(at + 1)} />}
            </>
          )}
        </div>
      )}
      <div className="flex items-center gap-3.5 px-3 pt-2.5 text-stone-800">
        <HeartIcon />
        <CommentIcon />
        <SendIcon />
        {photoIds.length > 1 && (
          <span className="flex flex-1 justify-center gap-1" aria-hidden>
            {photoIds.map((id, i) => (
              <span key={`${id}:${i}`} className={`h-1.5 w-1.5 rounded-full ${i === at ? "bg-[var(--peri)]" : "bg-stone-300"}`} />
            ))}
          </span>
        )}
        <span className={photoIds.length > 1 ? "" : "ml-auto"}>
          <SaveIcon />
        </span>
      </div>
      <div className="px-3 pb-3 pt-2 text-sm">
        <Caption platform="instagram" text={caption} lead={<span className="font-semibold">{author} </span>} />
      </div>
    </div>
  );
}

function PhotoArrow({ next, label, onClick }: { next?: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`absolute top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#1a1a1a] shadow ${
        next ? "right-2" : "left-2"
      }`}
    >
      <ChevronLeftIcon className={`h-4 w-4 ${next ? "rotate-180" : ""}`} />
    </button>
  );
}

/** Facebook and LinkedIn: words first, then the photos as a grid. */
function GridPost({ caption, photoIds, photoSrc, author, platform }: PostProps & { platform: "facebook" | "linkedin" }) {
  return (
    <div>
      <div className="flex items-center gap-2.5 px-3 pt-3">
        <Avatar name={author} size="h-10 w-10" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{author}</p>
          <p className="text-xs text-stone-500">{platform === "facebook" ? "Just now" : "Now"}</p>
        </div>
      </div>
      <div className="px-3 py-2.5 text-sm">
        <Caption platform={platform} text={caption} />
      </div>
      {photoIds.length === 0 ? <NoPhotos /> : <PhotoGrid photoIds={photoIds} photoSrc={photoSrc} />}
      <div className="flex justify-around border-t border-stone-200 px-2 py-2 text-xs font-medium text-stone-600">
        {(platform === "facebook" ? ["Like", "Comment", "Share"] : ["Like", "Comment", "Repost", "Send"]).map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </div>
  );
}

/** Up to five photos in the grid, with "+N" on the last when there are more. */
function PhotoGrid({ photoIds, photoSrc }: { photoIds: string[]; photoSrc: (id: string) => string }) {
  const n = photoIds.length;
  if (n === 1) {
    return (
      <div className="aspect-[4/5]">
        <Photo src={photoSrc(photoIds[0])} />
      </div>
    );
  }
  if (n === 2) {
    return (
      <div className="grid grid-cols-2 gap-0.5">
        {photoIds.map((id, i) => (
          <div key={`${id}:${i}`} className="aspect-[1/1.3]">
            <Photo src={photoSrc(id)} />
          </div>
        ))}
      </div>
    );
  }
  if (n <= 4) {
    const rest = photoIds.slice(1);
    return (
      <div className="space-y-0.5">
        <div className="aspect-[4/3]">
          <Photo src={photoSrc(photoIds[0])} />
        </div>
        <div className={`grid gap-0.5 ${rest.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
          {rest.map((id, i) => (
            <div key={`${id}:${i}`} className="aspect-square">
              <Photo src={photoSrc(id)} />
            </div>
          ))}
        </div>
      </div>
    );
  }
  const extra = n - 5;
  return (
    <div className="space-y-0.5">
      <div className="grid grid-cols-2 gap-0.5">
        {photoIds.slice(0, 2).map((id, i) => (
          <div key={`${id}:${i}`} className="aspect-square">
            <Photo src={photoSrc(id)} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-0.5">
        {photoIds.slice(2, 5).map((id, i) => (
          <div key={`${id}:${i}`} className="relative aspect-square">
            <Photo src={photoSrc(id)} />
            {i === 2 && extra > 0 && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-2xl font-semibold text-white">+{extra}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function XPost({ caption, photoIds, photoSrc, author }: PostProps) {
  const n = photoIds.length;
  return (
    <div className="flex gap-2.5 p-3">
      <Avatar name={author} size="h-10 w-10" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="truncate text-sm">
          <span className="font-semibold">{author}</span> <span className="text-stone-500">{handleOf(author)} · now</span>
        </p>
        <div className="text-sm">
          <Caption platform="x" text={caption} />
        </div>
        {n > 0 && (
          <div
            className={`grid overflow-hidden rounded-2xl border border-stone-200 gap-0.5 ${
              n === 1 ? "aspect-[4/5]" : "aspect-[16/10] grid-cols-2"
            } ${n >= 3 ? "grid-rows-2" : ""}`}
          >
            {photoIds.map((id, i) => (
              <div key={`${id}:${i}`} className={`min-h-0 ${n === 3 && i === 0 ? "row-span-2" : ""}`}>
                <Photo src={photoSrc(id)} />
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-between pr-6 pt-0.5 text-stone-500">
          <CommentIcon small />
          <RepostIcon />
          <HeartIcon small />
          <SaveIcon small />
        </div>
      </div>
    </div>
  );
}

function ThreadsPost({ caption, photoIds, photoSrc, author }: PostProps) {
  return (
    <div className="flex gap-2.5 p-3">
      <Avatar name={author} />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm">
          <span className="font-semibold">{handleOf(author).slice(1)}</span> <span className="text-stone-500">now</span>
        </p>
        <div className="text-sm">
          <Caption platform="threads" text={caption} />
        </div>
        {photoIds.length > 0 && (
          <div className="-mr-3 flex gap-1.5 overflow-x-auto pb-1 pr-3 [scrollbar-width:none]" tabIndex={0} aria-label="Photos, scroll sideways">
            {photoIds.map((id, i) => (
              <div key={`${id}:${i}`} className={`shrink-0 overflow-hidden rounded-lg ${photoIds.length === 1 ? "aspect-[4/5] w-full" : "aspect-[4/5] w-[62%]"}`}>
                <Photo src={photoSrc(id)} />
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-4 text-stone-700">
          <HeartIcon small />
          <CommentIcon small />
          <RepostIcon />
          <SendIcon small />
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------- reaction glyphs */

const glyph = (small?: boolean) => ({
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  viewBox: "0 0 24 24",
  "aria-hidden": true,
  className: small ? "h-[18px] w-[18px]" : "h-6 w-6",
});

function HeartIcon({ small }: { small?: boolean }) {
  return (
    <svg {...glyph(small)}>
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </svg>
  );
}
function CommentIcon({ small }: { small?: boolean }) {
  return (
    <svg {...glyph(small)}>
      <path d="M20 12a8 8 0 1 1-3.2-6.4A8 8 0 0 1 20 12zM20 20l-2.6-1.6" />
    </svg>
  );
}
function SendIcon({ small }: { small?: boolean }) {
  return (
    <svg {...glyph(small)}>
      <path d="M21 4L10 14M21 4l-6.5 16-4.5-6-6-4.5L21 4z" />
    </svg>
  );
}
function SaveIcon({ small }: { small?: boolean }) {
  return (
    <svg {...glyph(small)}>
      <path d="M6 4h12v16l-6-4-6 4V4z" />
    </svg>
  );
}
function RepostIcon() {
  return (
    <svg {...glyph(true)}>
      <path d="M7 7h10l-2.5-2.5M17 17H7l2.5 2.5M17 7v4M7 17v-4" />
    </svg>
  );
}
