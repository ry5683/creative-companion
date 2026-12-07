"use client";

import Link from "next/link";
import { useState } from "react";
import { copyText } from "@/lib/client";
import { canShareFiles, isTouchDevice } from "@/lib/shareToApp";
import { CHANNEL_LABELS, UPLOAD_LINKS, textProblem, isPlatform, type ScheduledPost } from "@/lib/social/accounts";
import { whenWords } from "@/lib/social/bestTime";
import { ChannelMark } from "./ChannelMark";
import { CopyIcon, DownloadIcon, OpenIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { Button, GrowingTextarea, inputClass } from "./ui";

/**
 * A post whose time came and that waits for the person, on the Calendar
 * ("Ready for you"). It shows the post as it will go out: its photos as
 * they were cropped, and its words.
 *
 * - Asks first: the words can still be changed, and Post it sends it.
 * - By hand (TikTok, the blog, an account that isn't connected): the
 *   photos to save or share, the words to copy, a link to the platform,
 *   and I posted it.
 */

export const photoSrc = (post: Pick<ScheduledPost, "id">, n: number, download = false) =>
  `/api/schedule/${post.id}/photos/${n}${download ? "?download=1" : ""}`;

/** Saves the photos: on phones, through the share sheet (Save to Photos, or straight into the app); elsewhere, as downloads. */
async function savePhotos(post: ScheduledPost): Promise<"shared" | "downloaded"> {
  const count = post.photos;
  if (isTouchDevice() && canShareFiles()) {
    const files = await Promise.all(
      Array.from({ length: count }, async (_, n) => {
        const response = await fetch(photoSrc(post, n));
        if (!response.ok) throw new Error("A photo couldn't be loaded. Try again.");
        return new File([await response.blob()], `${CHANNEL_LABELS[post.platform]} ${n + 1}.jpg`, { type: "image/jpeg" });
      }),
    );
    try {
      await navigator.share({ files });
      return "shared";
    } catch (error) {
      if ((error as Error).name === "AbortError") return "shared";
      // Some browsers refuse several files at once: fall back to downloads.
    }
  }
  for (let n = 0; n < count; n++) {
    const link = document.createElement("a");
    link.href = photoSrc(post, n, true);
    link.download = "";
    document.body.append(link);
    link.click();
    link.remove();
    // Browsers drop downloads started all at once.
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return "downloaded";
}

export function ReadyPostCard({
  post,
  busy,
  highlighted,
  onPost,
  onPosted,
  onSkip,
  onMove,
}: {
  post: ScheduledPost;
  busy: boolean;
  highlighted: boolean;
  /** Post it, with the words as they are now. */
  onPost: (text: string) => void;
  /** A by-hand post was posted. */
  onPosted: () => void;
  onSkip: () => void;
  onMove: () => void;
}) {
  const [text, setText] = useState(post.text);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const hand = post.mode === "hand";
  const name = CHANNEL_LABELS[post.platform];
  const problem = !hand && isPlatform(post.platform) ? textProblem(post.platform, text, post.photos) : null;
  const upload = UPLOAD_LINKS[post.platform];

  return (
    <article
      id={`ready-${post.id}`}
      aria-label={`${name} post from ${post.projectName}`}
      className={`grid gap-3 rounded-[16px] border p-3 sm:p-4 ${highlighted ? "border-[var(--ink)] shadow-[0_0_0_1px_var(--ink)]" : "border-[var(--line)]"}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
        <ChannelMark channel={post.platform} className="h-5 w-5" />
        <b className="font-semibold text-[var(--ink)]">{hand ? `Post it yourself on ${name}` : `Ready for ${name}`}</b>
        <span className="cc-mono !text-[11px]">Planned {whenWords(post.publishAt)}</span>
        <Link href={`/projects/${post.projectId}`} transitionTypes={FORWARD} className="ml-auto truncate text-[13px] text-[var(--ink-muted)] underline-offset-2 hover:underline">
          {post.projectName}
        </Link>
      </div>

      {post.photos > 0 && (
        <div className="flex snap-x gap-2 overflow-x-auto pb-1" aria-label={post.photos === 1 ? "The photo" : `The ${post.photos} photos, in order`}>
          {Array.from({ length: post.photos }, (_, n) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={n}
              src={photoSrc(post, n)}
              alt={`Photo ${n + 1} of ${post.photos}, as it will be posted`}
              loading="lazy"
              className={`${post.photos === 1 ? "max-h-[360px] max-w-full" : "h-44 w-auto sm:h-56"} shrink-0 snap-start rounded-[12px] bg-[var(--ground)] object-contain`}
            />
          ))}
        </div>
      )}

      {hand ? (
        <p className="m-0 whitespace-pre-wrap text-[15px] leading-relaxed text-stone-800">{post.text || <em>No words, just the photos.</em>}</p>
      ) : (
        <label className="grid gap-1">
          <span className="sr-only">Words for {name}</span>
          <GrowingTextarea className={`${inputClass} text-[15px]`} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      {problem && <p className="m-0 text-[13px] text-amber-800">{problem}</p>}
      {saving && (
        <p role="status" className="m-0 text-[13px] text-[var(--ink-muted)]">
          {saving}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {hand ? (
          <>
            {post.photos > 0 && (
              <Button
                disabled={saving === "Getting the photos…"}
                onClick={() => {
                  setSaving("Getting the photos…");
                  savePhotos(post)
                    .then((how) => setSaving(how === "downloaded" ? "Saved to your downloads." : null))
                    .catch((error: Error) => setSaving(error.message));
                }}
              >
                <DownloadIcon /> {post.photos === 1 ? "Save the photo" : `Save ${post.photos} photos`}
              </Button>
            )}
            {post.text && (
              <Button
                onClick={() =>
                  void copyText(post.text)
                    .then(() => setCopied(true))
                    .catch(() => undefined)
                }
              >
                <CopyIcon /> {copied ? "Copied" : "Copy words"}
              </Button>
            )}
            {upload && (
              <a href={upload} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 px-1 text-[13.5px] text-[var(--ink-muted)] underline-offset-2 hover:underline">
                Open {name} <OpenIcon className="h-3.5 w-3.5" />
              </a>
            )}
            <span className="ml-auto flex flex-wrap gap-2">
              <Button variant="quiet" disabled={busy} onClick={onSkip}>
                Skip it
              </Button>
              <Button variant="primary" disabled={busy} onClick={onPosted}>
                I posted it
              </Button>
            </span>
          </>
        ) : (
          <>
            <Button variant="quiet" disabled={busy} onClick={onSkip}>
              Don&apos;t post
            </Button>
            <Button variant="quiet" disabled={busy} onClick={onMove}>
              Later
            </Button>
            <span className="ml-auto">
              <Button variant="primary" disabled={busy || !!problem} onClick={() => onPost(text)}>
                {busy ? "Sending…" : "Post it"}
              </Button>
            </span>
          </>
        )}
      </div>
    </article>
  );
}
