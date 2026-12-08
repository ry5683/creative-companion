"use client";

import { useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";

/**
 * Playing uploaded videos in the previews, whatever phone or camera made them.
 *
 * Each video has its untouched original, and, once the server has made it,
 * a copy every browser can play (lib/playableVideo.ts). The original is
 * tried first, so nothing is lost in quality. If this browser can't show it
 * (iPhone HEVC in Chrome or Firefox, ProRes, MKV, AVI...), the copy is used,
 * made there and then if it isn't ready yet.
 */

export type PlayableResult = { src: string } | { failed: "too-long" | "unreadable" | "unavailable"; message?: string };

/** Metadata about a shoot media item so previews can play uploaded videos inline. */
export interface PreviewMediaMeta {
  kind: "image" | "video";
  /** The original, served for playing in the page (e.g. `.../original?inline=1`). */
  videoSrc?: string;
  /** The copy that plays in every browser, once made. */
  playableSrc?: string;
  /** Why no copy could be made, when it was tried and failed. */
  playableFailed?: "too-long" | "unreadable";
  /** Asks the server for the copy (once; `retry` tries again after a failure). */
  makePlayable?: (retry?: boolean) => Promise<PlayableResult>;
  /** Downloads the original. */
  downloadSrc?: string;
  durationSeconds?: number;
  name?: string;
}

export type VideoPhase = "ready" | "making" | "failed";

const FAILED_WORDS: Record<"too-long" | "unreadable" | "unavailable", string> = {
  "too-long": "This video is too long to turn into a copy for the preview here.",
  unreadable: "This video's format couldn't be read, so there's no copy to play.",
  unavailable: "A copy this browser can play couldn't be made right now.",
};

/**
 * Which file a `<video>` should play, and what to do when it can't.
 * Spread `videoProps` onto the `<video>`.
 */
export function usePlayableVideo(media: PreviewMediaMeta | null | undefined) {
  const [made, setMade] = useState<string | null>(null);
  const [originalBroken, setOriginalBroken] = useState(false);
  const [phase, setPhase] = useState<VideoPhase>("ready");
  const [why, setWhy] = useState<string | null>(null);
  // The original first, at full quality; the copy (at most 1080p) only once
  // this browser has shown it can't play the original.
  const copy = originalBroken || !media?.videoSrc ? (made ?? media?.playableSrc ?? null) : null;
  const src = copy ?? (originalBroken ? null : (media?.videoSrc ?? null));
  // Stale answers (the shoot changed, or a newer try) are dropped.
  const attempt = useRef(0);

  const make = async (retry = false) => {
    const id = ++attempt.current;
    if (!media?.makePlayable) {
      setPhase("failed");
      setWhy(FAILED_WORDS.unavailable);
      return;
    }
    setPhase("making");
    setWhy(null);
    const result = await media.makePlayable(retry).catch((): PlayableResult => ({ failed: "unavailable" }));
    if (id !== attempt.current) return;
    if ("src" in result) {
      setMade(result.src);
      setPhase("ready");
    } else {
      setPhase("failed");
      setWhy(result.message ?? FAILED_WORDS[result.failed]);
    }
  };

  /** The file on screen can't be shown: switch to the copy, or say why there is none. */
  const broken = () => {
    if (phase === "making") return;
    if (copy) {
      setPhase("failed");
      setWhy(FAILED_WORDS.unavailable);
      return;
    }
    setOriginalBroken(true);
    // The copy is ready: the <video> switches to it.
    if (media?.playableSrc) return;
    if (media?.playableFailed) {
      setPhase("failed");
      setWhy(FAILED_WORDS[media.playableFailed]);
      return;
    }
    void make();
  };

  // Some browsers play only the sound of a video they can't decode, with no
  // error: no picture size, or no frames drawn once it's been playing a moment.
  const checkPicture = (event: SyntheticEvent<HTMLVideoElement>) => {
    const video = event.currentTarget;
    if (video.readyState >= 1 && video.videoWidth === 0) return broken();
    if (event.type === "timeupdate" && !video.paused && video.currentTime > 1 && typeof video.getVideoPlaybackQuality === "function") {
      if (video.getVideoPlaybackQuality().totalVideoFrames === 0) broken();
    }
  };

  return {
    src,
    phase,
    why,
    /** Tries making the copy again. */
    retry: () => {
      setOriginalBroken(true);
      void make(true);
    },
    videoProps: {
      src: src ?? undefined,
      onError: broken,
      onLoadedMetadata: checkPicture,
      onTimeUpdate: checkPicture,
    },
  };
}

/** The "getting it ready" and "couldn't" notices over a video. */
export function VideoNotice({
  phase,
  why,
  onRetry,
  downloadSrc,
  compact = false,
}: {
  phase: VideoPhase;
  why: string | null;
  onRetry: () => void;
  downloadSrc?: string;
  compact?: boolean;
}) {
  if (phase === "ready") return null;
  if (phase === "making") {
    return (
      <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 px-3 text-center text-xs text-white">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white motion-reduce:animate-none" aria-hidden />
        {!compact && (
          <span>
            Getting this video ready to play in your browser…
            <span className="block text-white/70">Long 4K clips can take a minute or two.</span>
          </span>
        )}
        {compact && <span className="sr-only">Getting this video ready to play</span>}
      </div>
    );
  }
  return (
    <div role="alert" className="absolute inset-x-2 bottom-2 rounded-md bg-black/80 px-2.5 py-1.5 text-center text-xs text-white">
      {why}{" "}
      <button type="button" onClick={onRetry} className="underline">
        Try again
      </button>
      {downloadSrc && (
        <>
          {" · "}
          <a href={downloadSrc} className="underline">
            Download original
          </a>
        </>
      )}
    </div>
  );
}

/**
 * A video in a preview: its poster with a play button, then the video
 * itself, playing whichever file this browser can show.
 *
 * `fit` "fill" fills a sized box (feeds, carousels); "natural" takes the
 * video's own shape (blog posts).
 */
export function VideoTile({
  media,
  poster,
  className = "",
  style,
  active = true,
  compact = false,
  fit = "fill",
}: {
  media: PreviewMediaMeta;
  poster: string;
  className?: string;
  style?: CSSProperties;
  /** When false (an off-screen carousel slide), a playing video pauses. */
  active?: boolean;
  /** Hides the play button and long notices (when covered by a "+N" overlay or tiny). */
  compact?: boolean;
  fit?: "fill" | "natural";
}) {
  const [playing, setPlaying] = useState(false);
  const { phase, why, retry, videoProps, src } = usePlayableVideo(media);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!active && videoRef.current && !videoRef.current.paused) videoRef.current.pause();
  }, [active]);

  const fill = fit === "fill";
  const box = `relative ${fill ? "h-full w-full" : "w-full"} bg-black`;
  const show = playing && phase !== "failed" && !!src;
  return (
    <div className={box}>
      {show ? (
        <video
          key={src}
          ref={videoRef}
          {...videoProps}
          poster={poster}
          controls
          autoPlay
          playsInline
          preload="metadata"
          className={fill ? "h-full w-full bg-black object-cover" : "block h-auto w-full bg-black"}
          style={style}
        />
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={poster}
            alt={media.name || ""}
            loading="lazy"
            decoding="async"
            className={`${fill ? "h-full w-full" : "block h-auto w-full"} bg-stone-200 object-cover ${className}`}
            style={style}
          />
          <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
            Video{media.durationSeconds ? ` · ${media.durationSeconds}s` : ""}
          </span>
          {!compact && phase === "ready" && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15">
              <button
                type="button"
                aria-label={`Play video${media.name ? `: ${media.name}` : ""}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setPlaying(true);
                }}
                className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full bg-black/65 text-white shadow-lg ring-2 ring-white/80 transition-transform hover:scale-105 hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden>
                  <path d="M8 5v14l11-7z" />
                </svg>
              </button>
            </div>
          )}
        </>
      )}
      <VideoNotice
        phase={phase}
        why={why}
        compact={compact}
        downloadSrc={media.downloadSrc}
        onRetry={() => {
          setPlaying(true);
          retry();
        }}
      />
    </div>
  );
}
