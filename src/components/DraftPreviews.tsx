"use client";

import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { blogBlocks, blogHtml, blogPlain, inlineRuns } from "@/lib/blogFormat";
import type { ReelShot } from "@/lib/types";
import { CheckIcon, CopyIcon } from "./icons";
import { Button } from "./ui";
import { Marked } from "./companion/TipMarks";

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
export function BlogFlow({ body, photos, look }: { body: string; photos: { src: string; alt: string }[]; look?: BlogLook }) {
  const blocks = blogBlocks(body);
  const every = photos.length ? Math.max(1, Math.floor(blocks.length / (photos.length + 1))) : 0;
  const m = look ? { margin: `0 0 ${look.gap}px` } : undefined;
  const img = (photo: { src: string; alt: string }, key: string) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={key} src={photo.src} alt={photo.alt} loading="lazy" className={look ? "block w-full object-cover" : "w-full rounded-lg object-cover"} style={look ? { ...look.photo, ...m } : undefined} />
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
export function BlogPreview({ title, body, photos }: { title: string; body: string; photos: { src: string; alt: string }[] }) {
  const [lead, ...rest] = photos;
  return (
    <article aria-label="How the blog post will read" className="overflow-hidden rounded-xl border border-stone-200 bg-surface">
      {lead && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={lead.src} alt={lead.alt} className="aspect-[3/2] w-full object-cover" />
      )}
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

/* ------------------------------------------------------------------ reel */

/**
 * The reel as it would play: each photo for its seconds, with the hook and
 * on-screen text over it, and the voiceover as subtitles. Plays on request;
 * people who turn off motion step through it instead.
 */
export function ReelPreview({
  hook,
  shots,
  photoSrc,
}: {
  hook: string;
  shots: ReelShot[];
  photoSrc: (photoId: string) => string;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const shot = shots[Math.min(index, shots.length - 1)];
  const total = shots.reduce((sum, s) => sum + s.seconds, 0);

  useEffect(() => {
    if (!playing || !shot) return;
    const started = performance.now() - elapsed * 1000;
    const timer = setInterval(() => {
      const seconds = (performance.now() - started) / 1000;
      if (seconds >= shot.seconds) {
        setElapsed(0);
        if (index + 1 < shots.length) setIndex(index + 1);
        else {
          setPlaying(false);
          setIndex(0);
        }
      } else {
        setElapsed(seconds);
      }
    }, 100);
    return () => clearInterval(timer);
    // elapsed is read once when a shot starts; it must not restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, index, shot, shots.length]);

  if (!shot) return null;
  const go = (to: number) => {
    setElapsed(0);
    setIndex(Math.max(0, Math.min(shots.length - 1, to)));
  };
  const onScreen = index === 0 && hook ? hook : shot.text;

  return (
    <div className="flex flex-col items-center gap-3">
      <div
        className="relative aspect-[9/16] w-full max-w-[17rem] overflow-hidden rounded-[1.75rem] border-4 border-stone-900 bg-black shadow-[var(--shadow-float)]"
        aria-label={`Reel preview, shot ${index + 1} of ${shots.length}`}
        role="img"
      >
        {shot.photoId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={index} src={photoSrc(shot.photoId)} alt="" className="cc-rise absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-white/60">No photo for this shot</div>
        )}
        {/* Progress: one bar per shot, like stories. */}
        <div className="absolute inset-x-2 top-2 flex gap-1">
          {shots.map((s, i) => (
            <span key={i} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/35">
              <span
                className="block h-full bg-white"
                style={{ width: i < index ? "100%" : i === index ? `${Math.min(100, (elapsed / s.seconds) * 100)}%` : "0%" }}
              />
            </span>
          ))}
        </div>
        {onScreen && (
          <p
            key={`t${index}`}
            className="cc-rise absolute inset-x-4 top-[28%] text-center text-lg font-bold leading-snug text-white [text-shadow:0_1px_6px_rgb(0_0_0/0.8)]"
          >
            {onScreen}
          </p>
        )}
        {shot.voiceover && (
          <p
            key={`v${index}`}
            className="cc-rise absolute inset-x-3 bottom-6 rounded-md bg-black/60 px-2 py-1 text-center text-[13px] leading-snug text-white"
          >
            {shot.voiceover}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="quiet" aria-label="Previous shot" disabled={index === 0} onClick={() => go(index - 1)}>
          ‹
        </Button>
        <Button variant="primary" onClick={() => setPlaying(!playing)}>
          {playing ? "Pause" : index === 0 && elapsed === 0 ? "Play the reel" : "Play"}
        </Button>
        <Button variant="quiet" aria-label="Next shot" disabled={index === shots.length - 1} onClick={() => go(index + 1)}>
          ›
        </Button>
      </div>
      <p className="text-xs text-stone-500">
        Shot {index + 1} of {shots.length} · about {Math.round(total)} seconds
      </p>
    </div>
  );
}
