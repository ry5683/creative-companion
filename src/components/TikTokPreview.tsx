"use client";

import { useEffect, useRef, useState } from "react";
import { beatStarts, cameraAt } from "@/lib/beats";
import type { ReelShot } from "@/lib/types";
import { VideoNotice, usePlayableVideo, type PreviewMediaMeta } from "./PlayableVideo";

/** A jump asked for by the script: to `at` seconds; a new `key` each time. */
export type TikTokJump = { at: number; key: number };

/**
 * The TikTok as it will play, in 9:16: each beat's photo with its camera
 * move, the on-screen text, the voiceover as burned-in captions when
 * they're on, and the right-hand rail and caption like the real app. Tap
 * to pause, hold to peek (it pauses while you hold), swipe for the next or
 * previous beat, and scrub along the bar under it. With reduced motion it
 * starts paused and the photos hold still.
 */
export function TikTokPreview({
  hook,
  shots,
  caption,
  music,
  captions,
  author,
  photoSrc,
  mediaFor,
  onBeat,
  jump,
}: {
  hook: string;
  shots: ReelShot[];
  caption: string;
  music: string;
  /** Burned-in captions from the voiceover. */
  captions: boolean;
  author: string;
  photoSrc: (photoId: string) => string;
  /** Optional media metadata so video beats play their actual uploaded video clip. */
  mediaFor?: (photoId: string) => PreviewMediaMeta | null;
  /** The beat on screen changed (the script lights it). */
  onBeat?: (index: number) => void;
  /** Jump to a beat (tapping it in the script). */
  jump?: TikTokJump | null;
}) {
  const starts = beatStarts(shots);
  const total = shots.reduce((sum, s) => sum + s.seconds, 0) || 1;
  const [beat, setBeat] = useState(0);
  // Reduced motion: it starts paused. (Only shown once the shoot has loaded in the browser.)
  const [playing, setPlaying] = useState(() => typeof window === "undefined" || !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [held, setHeld] = useState(false);
  /** Videos start muted so browser autoplay works smoothly; the Sound button unmutes them. */
  const [muted, setMuted] = useState(true);
  const time = useRef(0);
  const screen = useRef<HTMLDivElement>(null);
  const bars = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);
  const press = useRef<{ id: number; x: number; y: number; moved: boolean; held: boolean; timer: ReturnType<typeof setTimeout> } | null>(null);
  // Read inside the animation loop without restarting it.
  const live = useRef({ shots, starts, total, playing, held, onBeat });
  useEffect(() => {
    live.current = { shots, starts, total, playing, held, onBeat };
  });
  const beatRef = useRef(0);

  const beatAt = (t: number) => {
    const { shots: list, starts: at } = live.current;
    const k = at.findIndex((s, i) => t < s + list[i].seconds);
    return k < 0 ? list.length - 1 : k;
  };

  const seek = (t: number) => {
    const { total: d } = live.current;
    time.current = ((t % d) + d) % d;
  };

  // A shorter script: the playhead stays inside it.
  useEffect(() => {
    if (time.current >= total) time.current = Math.max(0, total - 0.001);
  }, [total]);

  useEffect(() => {
    if (jump) seek(jump.at + 0.001);
    // A jump happens once, when its key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.key]);

  const step = (dir: 1 | -1) => {
    const { starts: at, shots: list } = live.current;
    const k = beatAt(time.current);
    // Back from partway through a beat goes to its start first.
    if (dir < 0 && time.current - at[k] > 0.4) return seek(at[k] + 0.001);
    seek(at[(k + dir + list.length) % list.length] + 0.001);
  };

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { shots: list, starts: at, total: d, playing: on, held: hold } = live.current;
      if (!list.length) return;
      if (on && !hold && !scrubbing.current) time.current = (time.current + dt) % d;
      const t = time.current;
      const k = beatAt(t);
      const u = Math.min(1, Math.max(0, (t - at[k]) / list[k].seconds));
      if (k !== beatRef.current) {
        beatRef.current = k;
        setBeat(k);
        live.current.onBeat?.(k);
      }
      // The photo's camera move, on this beat's photo (set before it fades in).
      const photo = list[k].photoId;
      const img = photo ? screen.current?.querySelector<HTMLImageElement>(`img[data-photo="${CSS.escape(photo)}"]`) : null;
      if (img) {
        const move = reduce ? { scale: 1.06, x: 0 } : cameraAt(list[k].camera, u);
        img.style.transform = `translateX(${move.x.toFixed(2)}%) scale(${move.scale.toFixed(4)})`;
      }
      bars.current?.querySelectorAll<HTMLElement>("b").forEach((bar, i) => {
        bar.style.width = `${i < k ? 100 : i > k ? 0 : u * 100}%`;
      });
      if (knob.current) knob.current.style.left = `${(t / d) * 100}%`;
      if (clock.current) clock.current.textContent = `${t.toFixed(1)} / ${d.toFixed(1)}s`;
    };
    frame = requestAnimationFrame(tick);
    // The loop reads everything it needs from refs.
    return () => cancelAnimationFrame(frame);
  }, []);

  const shot = shots.length ? shots[Math.min(beat, shots.length - 1)] : null;
  const uniqueIds = [...new Set(shots.map((s) => s.photoId).filter((id): id is string => !!id))];
  const hasVideo = uniqueIds.some((id) => {
    const m = mediaFor?.(id);
    return m?.kind === "video" && !!(m.videoSrc || m.playableSrc);
  });

  if (!shots.length || !shot) return null;
  // The first beat opens on the hook, with its own text under it when it has some.
  const onScreen = beat === 0 && hook ? hook : shot.text;
  const under = beat === 0 && hook ? shot.text : "";
  const handle = author.replace(/\s+/g, "").toLowerCase() || "yourstudio";

  const scrubTo = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    seek(Math.min(0.9999, Math.max(0, (clientX - r.left) / r.width)) * total);
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={screen}
        role="region"
        aria-label={`TikTok preview, beat ${beat + 1} of ${shots.length}. Tap to pause, hold to peek, swipe for the next beat.`}
        className="relative aspect-[9/16] w-full max-w-[17rem] touch-pan-y select-none overflow-hidden rounded-[1.75rem] border-4 border-stone-900 bg-black shadow-[var(--shadow-float)]"
        onPointerDown={(event) => {
          if (event.pointerType === "mouse" && event.button !== 0) return;
          // One finger at a time: a second tap doesn't take over a hold.
          if (press.current) return;
          // So letting go outside the preview still ends a hold.
          event.currentTarget.setPointerCapture(event.pointerId);
          const timer = setTimeout(() => {
            if (press.current && !press.current.moved) {
              press.current.held = true;
              setHeld(true);
            }
          }, 260);
          press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, held: false, timer };
        }}
        onPointerMove={(event) => {
          const p = press.current;
          if (p && p.id === event.pointerId && Math.hypot(event.clientX - p.x, event.clientY - p.y) > 10) p.moved = true;
        }}
        onPointerUp={(event) => {
          const p = press.current;
          if (!p || p.id !== event.pointerId) return;
          press.current = null;
          clearTimeout(p.timer);
          const dx = event.clientX - p.x;
          const dy = event.clientY - p.y;
          if (p.held) setHeld(false);
          else if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
            step(dx < 0 ? 1 : -1);
            setPlaying(true);
          } else if (!p.moved) setPlaying((on) => !on);
        }}
        onPointerCancel={(event) => {
          if (press.current?.id !== event.pointerId) return;
          clearTimeout(press.current.timer);
          press.current = null;
          setHeld(false);
        }}
      >
        {uniqueIds.map((id) => {
          const media = mediaFor?.(id);
          if (media?.kind === "video" && (media.videoSrc || media.playableSrc)) {
            return (
              <TikTokClip
                key={id}
                id={id}
                media={media}
                poster={photoSrc(id)}
                on={id === shot.photoId}
                play={id === shot.photoId && playing && !held}
                muted={muted}
              />
            );
          }
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={id}
              src={photoSrc(id)}
              alt=""
              draggable={false}
              data-on={id === shot.photoId ? "" : undefined}
              data-photo={id}
              className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-150 ${id === shot.photoId ? "opacity-100" : "opacity-0"}`}
            />
          );
        })}
        {!shot.photoId && <div className="absolute inset-0 flex items-center justify-center text-sm text-white/60">No photo for this beat</div>}
        {/* One bar per beat, like stories. */}
        <div ref={bars} className="absolute inset-x-2 top-2 flex gap-1" aria-hidden>
          {shots.map((s, i) => (
            <i key={i} className="h-0.5 overflow-hidden rounded-full bg-white/35" style={{ flex: s.seconds }}>
              <b className="block h-full w-0 bg-white" />
            </i>
          ))}
        </div>
        {onScreen && (
          <p
            key={`t${beat}`}
            className="cc-rise pointer-events-none absolute inset-x-4 top-[24%] text-center text-[17px] font-bold leading-snug text-white"
          >
            <span className="box-decoration-clone rounded-md bg-black/55 px-1.5 py-0.5">{onScreen}</span>
            {under && (
              <span className="mt-1.5 block text-[14px] font-semibold">
                <span className="box-decoration-clone rounded-md bg-black/55 px-1.5 py-0.5">{under}</span>
              </span>
            )}
          </p>
        )}
        {captions && shot.voiceover && (
          <p
            key={`v${beat}`}
            className="cc-rise pointer-events-none absolute inset-x-6 bottom-[30%] text-center text-[13px] font-semibold leading-snug text-white [text-shadow:0_1px_4px_rgb(0_0_0/0.9)]"
          >
            {shot.voiceover}
          </p>
        )}
        {/* The right-hand rail and caption, like the app. */}
        <div className="pointer-events-none absolute bottom-24 right-2 flex flex-col items-center gap-3 text-[10px] font-semibold text-white" aria-hidden>
          <span className="h-8 w-8 rounded-full border-2 border-white bg-[var(--you)]" />
          <RailIcon d="M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.5 5c2.1 0 3.5 1.2 5.5 3.2C14 6.2 15.4 5 17.5 5 21 5 23 8.6 21.6 11.8 19.5 16.4 12 21 12 21z" label="2.4K" />
          <RailIcon d="M12 3C6.5 3 2 6.8 2 11.5c0 2.6 1.4 4.9 3.6 6.5L5 21.5l4.1-2.2c.9.2 1.9.3 2.9.3 5.5 0 10-3.8 10-8.5S17.5 3 12 3z" label="86" />
          <RailIcon d="M6 2.5h12a1 1 0 0 1 1 1V22l-7-4.5L5 22V3.5a1 1 0 0 1 1-1z" label="312" />
          <RailIcon d="M13 4v4.5C6 9.5 3.5 14 3 20c2.2-3.3 5.1-4.9 10-5v4.5L21.5 12z" label="Share" />
        </div>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 space-y-0.5 pr-12 text-[11.5px] leading-snug text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.7)]">
          <b className="block text-[12.5px]">@{handle}</b>
          <span className="line-clamp-2">{caption}</span>
          {music && <span className="block truncate opacity-90">♪ {music}</span>}
        </div>
        {(!playing || held) && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/45">
              <svg viewBox="0 0 24 24" width="28" height="28" fill="#fff">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </span>
        )}
      </div>
      {/* Scrub: drag anywhere along it. */}
      <div
        role="slider"
        tabIndex={0}
        aria-label="Scrub through the TikTok"
        aria-valuemin={1}
        aria-valuemax={shots.length}
        aria-valuenow={beat + 1}
        aria-valuetext={`Beat ${beat + 1} of ${shots.length}`}
        className="relative flex h-6 w-full max-w-[17rem] cursor-pointer touch-none items-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--comp-strong)]"
        onPointerDown={(event) => {
          scrubbing.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          scrubTo(event.clientX, event.currentTarget);
        }}
        onPointerMove={(event) => {
          if (scrubbing.current) scrubTo(event.clientX, event.currentTarget);
        }}
        onPointerUp={() => (scrubbing.current = false)}
        onPointerCancel={() => (scrubbing.current = false)}
        onKeyDown={(event) => {
          // A slider: one beat each way, stopping at the ends.
          if (event.key === "ArrowRight" || event.key === "ArrowUp") seek(starts[Math.min(shots.length - 1, beat + 1)] + 0.001);
          else if (event.key === "ArrowLeft" || event.key === "ArrowDown") seek(starts[Math.max(0, beat - 1)] + 0.001);
          else if (event.key === "Home") seek(0.001);
          else if (event.key === "End") seek(starts[starts.length - 1] + 0.001);
          else return;
          event.preventDefault();
        }}
      >
        <span className="flex h-1 w-full gap-0.5 overflow-hidden rounded-full">
          {shots.map((s, i) => (
            <i key={i} className={`h-full ${i === beat ? "bg-[var(--comp)]" : "bg-stone-300"}`} style={{ flex: s.seconds }} />
          ))}
        </span>
        <span ref={knob} className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--comp-strong)] shadow" />
      </div>
      <div className="flex items-center gap-1.5 text-sm">
        <button type="button" className="min-h-9 whitespace-nowrap rounded-lg px-2.5 text-stone-700 hover:bg-stone-100" aria-label="Previous beat" onClick={() => step(-1)}>
          ‹ Beat
        </button>
        <button
          type="button"
          className="min-h-9 min-w-[4.5rem] rounded-lg border border-stone-300 px-3 font-semibold text-stone-900 hover:bg-stone-100"
          onClick={() => setPlaying((on) => !on)}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" className="min-h-9 whitespace-nowrap rounded-lg px-2.5 text-stone-700 hover:bg-stone-100" aria-label="Next beat" onClick={() => step(1)}>
          Beat ›
        </button>
        {hasVideo && (
          <button
            type="button"
            className="min-h-9 whitespace-nowrap rounded-lg border border-stone-300 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
            aria-pressed={!muted}
            onClick={() => setMuted((m) => !m)}
          >
            {muted ? "Unmute" : "Mute"}
          </button>
        )}
        <span ref={clock} className="ml-1 whitespace-nowrap font-mono text-xs text-stone-500" />
      </div>
    </div>
  );
}

function RailIcon({ d, label }: { d: string; label: string }) {
  return (
    <span className="flex flex-col items-center gap-0.5">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="#fff">
        <path d={d} />
      </svg>
      {label}
    </span>
  );
}

/**
 * One uploaded video in the TikTok preview: plays while its beat is on
 * screen, and switches to the copy every browser can play when this
 * browser can't show the original. While the copy is made, and if none can
 * be, the poster stands in, with a notice.
 */
function TikTokClip({
  id,
  media,
  poster,
  on,
  play,
  muted,
}: {
  id: string;
  media: PreviewMediaMeta;
  poster: string;
  on: boolean;
  play: boolean;
  muted: boolean;
}) {
  const { phase, why, retry, videoProps, src } = usePlayableVideo(media);
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = muted;
    if (play) void video.play().catch(() => undefined);
    else if (!video.paused) video.pause();
  }, [play, muted, src]);
  const fade = `transition-opacity duration-150 ${on ? "opacity-100" : "opacity-0"}`;
  return (
    <div className={`absolute inset-0 ${fade} ${on ? "" : "pointer-events-none"}`}>
      {src && phase !== "failed" ? (
        <video
          key={src}
          ref={ref}
          {...videoProps}
          poster={poster}
          playsInline
          muted={muted}
          loop
          preload="metadata"
          data-on={on ? "" : undefined}
          data-photo={id}
          className="pointer-events-none absolute inset-0 h-full w-full bg-black object-cover"
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt="" draggable={false} data-on={on ? "" : undefined} data-photo={id} className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
      )}
      {on && (
        // Taps on the notice stay with it, not the preview's play/pause.
        <div onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()}>
          <VideoNotice
            phase={phase}
            why={why}
            compact={false}
            downloadSrc={media.downloadSrc}
            onRetry={retry}
          />
        </div>
      )}
    </div>
  );
}
