"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { copyText } from "@/lib/client";
import { isNativeApp } from "@/lib/nativeApp";
import { downloadFiles, handOffPost, isTouchDevice, type ShareTarget } from "@/lib/shareToApp";
import { CHANNEL_LABELS, textProblem, isPlatform, type ScheduledPost } from "@/lib/social/accounts";
import { whenWords } from "@/lib/social/bestTime";
import { ChannelMark } from "./ChannelMark";
import { BrandMark } from "./platformIcons";
import { CopyIcon, DownloadIcon } from "./icons";
import { FORWARD } from "./PageMotion";
import { Button, GrowingTextarea, inputClass } from "./ui";

/**
 * A post whose time came and that waits for the person, on the Calendar
 * ("Ready for you"). It shows the post as it will go out: its photos as
 * they were cropped, and its words.
 *
 * - Asks first: the words can still be changed, and Post it sends it.
 * - By hand (every post while direct posting is off, and always TikTok,
 *   the blog and accounts that aren't connected): Post to <platform>
 *   copies the words and opens the share sheet with the photos (on a
 *   computer, saves them and opens the site), then I posted it.
 */

export const photoSrc = (post: Pick<ScheduledPost, "id">, n: number, download = false) =>
  `/api/schedule/${post.id}/photos/${n}${download ? "?download=1" : ""}`;

/** The post's photos as files, fetched ahead so the Post tap can open the share sheet straight away. */
async function photoFiles(post: Pick<ScheduledPost, "id" | "photos" | "platform">): Promise<File[]> {
  return Promise.all(
    Array.from({ length: post.photos }, async (_, n) => {
      const response = await fetch(photoSrc(post, n));
      if (!response.ok) throw new Error("A photo couldn't be loaded. Reload to try again.");
      return new File([await response.blob()], `${CHANNEL_LABELS[post.platform]} ${n + 1}.jpg`, { type: "image/jpeg" });
    }),
  );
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
  /** The blog has no app to share to: its words and photos are saved and copied instead. */
  const target: ShareTarget | null = post.platform === "blog" ? null : post.platform;
  const [files, setFiles] = useState<File[] | null>(post.photos === 0 ? [] : null);
  const { id, photos, platform } = post;
  useEffect(() => {
    if (!hand || photos === 0) return;
    let alive = true;
    photoFiles({ id, photos, platform })
      .then((list) => alive && setFiles(list))
      .catch((error: Error) => alive && setSaving(error.message));
    return () => {
      alive = false;
    };
  }, [hand, id, photos, platform]);
  const postIt = () => {
    if (!target || !files) return;
    const { copied, done } = handOffPost({ target, files, text: post.text });
    void copied.then(setCopied);
    done
      .then((how) =>
        setSaving(
          how === "shared"
            ? `In ${name}, paste the words and post. Then press I posted it.`
            : how === "canceled"
              ? `The share sheet closed. Tap Post to ${name} again and pick ${name}.`
              : files.length
                ? `Saved to your downloads${isTouchDevice() ? "" : ` and opened ${name}`}. Add the photos, paste the words, and post.`
                : `Paste the words in ${name} and post.`,
        ),
      )
      .catch(() => setSaving("Your phone wanted a second tap. Tap the button again."));
  };
  const name = CHANNEL_LABELS[post.platform];
  const problem = !hand && isPlatform(post.platform) ? textProblem(post.platform, text, post.photos) : null;

  return (
    <article
      id={`ready-${post.id}`}
      aria-label={`${name} post from ${post.projectName}`}
      className={`grid gap-3 rounded-[16px] border p-3 sm:p-4 ${highlighted ? "border-[var(--ink)] shadow-[0_0_0_1px_var(--ink)]" : "border-[var(--line)]"}`}
    >
      <div className="flex flex-wrap items-center gap-2 fs-13.5">
        <ChannelMark channel={post.platform} size={20} tooSmall="hide" />
        <b className="font-semibold text-[var(--ink)]">{hand ? `Post it yourself on ${name}` : `Ready for ${name}`}</b>
        <span className="cc-mono !fs-11">Planned {whenWords(post.publishAt)}</span>
        <Link href={`/projects/${post.projectId}`} transitionTypes={FORWARD} className="ml-auto truncate fs-13 text-[var(--ink-muted)] underline-offset-2 hover:underline">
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
        <p className="m-0 whitespace-pre-wrap fs-15 leading-relaxed text-stone-800">{post.text || <em>No words, just the photos.</em>}</p>
      ) : (
        <label className="grid gap-1">
          <span className="sr-only">Words for {name}</span>
          <GrowingTextarea className={`${inputClass} fs-15`} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      {problem && <p className="m-0 fs-13 text-amber-800">{problem}</p>}
      {saving && (
        <p role="status" className="m-0 fs-13 text-[var(--ink-muted)]">
          {saving}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {hand ? (
          <>
            {target && (
              <Button variant="primary" size="lg" className="min-h-12 w-full justify-center text-base" disabled={!files} onClick={postIt}>
                <BrandMark brand={target} size={20} tooSmall="hide" />
                {files ? `Post to ${name}` : "Getting the photos ready…"}
              </Button>
            )}
            {post.photos > 0 && (
              <Button variant="quiet" disabled={!files} onClick={() => files && void downloadFiles(files).then(() => !isNativeApp() && setSaving("Saved to your downloads."))}>
                <DownloadIcon /> {post.photos === 1 ? "Save the photo" : `Save ${post.photos} photos`}
              </Button>
            )}
            {post.text && (
              <Button
                variant="quiet"
                onClick={() =>
                  void copyText(post.text)
                    .then(() => setCopied(true))
                    .catch(() => undefined)
                }
              >
                <CopyIcon /> {copied ? "Copied" : "Copy words"}
              </Button>
            )}
            <span className="ml-auto flex flex-wrap gap-2">
              <Button variant="quiet" disabled={busy} onClick={onSkip}>
                Skip it
              </Button>
              <Button disabled={busy} onClick={onPosted}>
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
