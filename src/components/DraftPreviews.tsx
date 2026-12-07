"use client";

import { Fragment, useState, type CSSProperties, type ReactNode } from "react";
import { blogBlocks, blogHtml, blogPlain, inlineRuns } from "@/lib/blogFormat";
import { CheckIcon, CopyIcon } from "./icons";
import { Button } from "./ui";
import { Marked } from "./companion/TipMarks";
import { VideoTile, type PreviewMediaMeta } from "./PlayableVideo";

/** A photo or video placed in a blog post. `media` is there for videos, so they play in the preview. */
export type BlogPhoto = { src: string; alt: string; media?: PreviewMediaMeta | null };

/**
 * One photo or video in a blog post. A video shows its poster with a play
 * button and plays in place, in whatever form this browser can show.
 */
export function BlogMedia({ photo, className, style }: { photo: BlogPhoto; className?: string; style?: CSSProperties }) {
  const media = photo.media;
  if (media?.kind === "video" && (media.videoSrc || media.playableSrc)) {
    // The wrapper takes the spacing and any fixed shape (the lead's 3:2); otherwise the video keeps its own.
    return (
      <div className={`overflow-hidden ${className ?? ""}`} style={style}>
        <VideoTile media={media} poster={photo.src} fit={className?.includes("aspect-") ? "fill" : "natural"} />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={photo.src} alt={photo.alt} loading="lazy" className={className} style={style} />;
}

/* ------------------------------------------------------------------ blog */

function Inline({ text }: { text: string }) {
  return (
    <>
      {inlineRuns(text).map((run, i) =>
        run.bold ? (
          <strong key={i}>
            <Marked text={run.text} />
          </strong>
        ) : run.italic ? (
          <em key={i}>
            <Marked text={run.text} />
          </em>
        ) : (
          <Fragment key={i}>
            <Marked text={run.text} />
          </Fragment>
        ),
      )}
    </>
  );
}

/** How a blog's own page styles a post; without one, the app's simple page. */
export interface BlogLook {
  text: CSSProperties;
  heading: CSSProperties;
  photo: CSSProperties;
  /** Space between blocks, in px. */
  gap: number;
}

/**
 * The post's text with headings and lists, and the photos spread evenly
 * through it, after paragraphs, never before the first.
 */
export function BlogFlow({ body, photos, look }: { body: string; photos: BlogPhoto[]; look?: BlogLook }) {
  const blocks = blogBlocks(body);
  const every = photos.length ? Math.max(1, Math.floor(blocks.length / (photos.length + 1))) : 0;
  const m = look ? { margin: `0 0 ${look.gap}px` } : undefined;
  const img = (photo: BlogPhoto, key: string) => (
    <BlogMedia key={key} photo={photo} className={look ? "block w-full object-cover" : "w-full rounded-lg object-cover"} style={look ? { ...look.photo, ...m } : undefined} />
  );
  const placed: ReactNode[] = [];
  let next = 0;
  blocks.forEach((block, index) => {
    placed.push(
      block.type === "ul" ? (
        <ul key={`b${index}`} className={look ? "list-disc pl-[1.25em]" : "list-disc space-y-1 pl-5"} style={look ? { ...look.text, ...m } : undefined}>
          {block.items.map((item, i) => (
            <li key={i}>
              <Inline text={item} />
            </li>
          ))}
        </ul>
      ) : block.type === "p" ? (
        <p key={`b${index}`} style={look ? { ...look.text, ...m } : undefined}>
          <Inline text={block.text} />
        </p>
      ) : block.type === "h2" ? (
        <h2 key={`b${index}`} className={look ? undefined : "pt-2 text-xl font-semibold text-stone-900"} style={look ? { ...look.heading, fontSize: "1.45em", ...m } : undefined}>
          <Inline text={block.text} />
        </h2>
      ) : (
        <h3 key={`b${index}`} className={look ? undefined : "pt-1 text-lg font-semibold text-stone-900"} style={look ? { ...look.heading, fontSize: "1.2em", ...m } : undefined}>
          <Inline text={block.text} />
        </h3>
      ),
    );
    if (every && next < photos.length && (index + 1) % every === 0 && block.type === "p") placed.push(img(photos[next++], `i${index}`));
  });
  for (; next < photos.length; next++) placed.push(img(photos[next], `end${next}`));
  // A styled flow carries the page's body type, so headings in em scale from the page's own text size.
  return look ? <div style={look.text}>{placed}</div> : <>{placed}</>;
}

/**
 * The blog post as it would read once published: title, a lead photo, then
 * the text with headings, and the chosen photos placed between sections.
 */
export function BlogPreview({ title, body, photos }: { title: string; body: string; photos: BlogPhoto[] }) {
  const [lead, ...rest] = photos;
  return (
    <article aria-label="How the blog post will read" className="overflow-hidden rounded-xl border border-stone-200 bg-surface">
      {lead && <BlogMedia photo={lead} className="aspect-[3/2] w-full object-cover" />}
      <div className="space-y-4 p-4 text-[15px] leading-relaxed text-stone-800 sm:p-6">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title || "Untitled"}</h1>
        <BlogFlow body={body} photos={rest} />
      </div>
    </article>
  );
}

/**
 * Copies the post with its formatting (headings, lists, bold), so it pastes
 * into a website editor ready to publish. Falls back to plain text.
 */
export function CopyForWebsite({ title, body }: { title: string; body: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const html = blogHtml(title, body);
    const plain = blogPlain(title, body);
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([html], { type: "text/html" }),
            "text/plain": new Blob([plain], { type: "text/plain" }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(plain);
      }
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Button onClick={() => void copy()}>
      {copied ? <CheckIcon className="h-4 w-4" /> : <CopyIcon />} {copied ? "Copied for your website" : "Copy for your website"}
    </Button>
  );
}
