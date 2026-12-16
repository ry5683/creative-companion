"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { reduceMotion } from "@/lib/access";
import { BEAT_MAX, BEAT_MIN, bodyParts, bodyWith, captionCut, clock, reelSeconds, shotAt, withSeconds } from "@/lib/newHome";
import type { CameraMove, Project, ReelShot } from "@/lib/types";
import type { Patch } from "../Workspace";

/**
 * The three pieces as they will look where they go: the post as Instagram
 * or Facebook shows it, the blog as a page of your site, the Reel playing.
 * Words are changed where they stand. Used by the new Home (NewHome.tsx).
 */

type PostApp = "instagram" | "facebook";
type ReelApp = "instagram" | "tiktok";

export const full = (shoot: string, photo: string) => `/api/projects/${shoot}/photos/${photo}`;
export const thumb = (shoot: string, photo: string) => `${full(shoot, photo)}?size=thumb`;
export const FRAME_RATIO = { portrait: 4 / 5, square: 1, landscape: 1.91 } as const;
const MOVES: Record<CameraMove, "in" | "out" | "drift"> = { punch: "in", push: "in", pull: "out", panRight: "drift", panLeft: "drift", drift: "drift" };

/**
 * Words changed where they stand. Saved when you leave them; Escape puts
 * them back. `locked` (a signed piece) makes them plain text again.
 */
export function Editable({ value, label, locked, multiline, onSave }: { value: string; label: string; locked?: boolean; multiline?: boolean; onSave: (text: string) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const read = () => (ref.current?.innerText ?? "").replace(/ /g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return (
    <span
      ref={ref}
      className="nh-ed"
      role="textbox"
      aria-label={label}
      aria-multiline={!!multiline}
      aria-readonly={!!locked}
      tabIndex={locked ? undefined : 0}
      contentEditable={locked ? false : "plaintext-only"}
      suppressContentEditableWarning
      spellCheck
      onBlur={() => {
        const text = multiline ? read() : read().replace(/\s+/g, " ");
        if (!text) {
          if (ref.current) ref.current.innerText = value;
        } else if (text !== value) onSave(text);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (ref.current) ref.current.innerText = value;
          ref.current?.blur();
        } else if (e.key === "Enter" && !multiline) {
          e.preventDefault();
          ref.current?.blur();
        }
      }}
    >
      {value}
    </span>
  );
}

/** Which app the piece is shown as: two names, one pressed. */
export function Where<T extends string>({ label, options, value, onPick }: { label: string; options: [T, string][]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="nh-where" role="group" aria-label={label}>
      {options.map(([key, name]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onPick(key)}>
          {name}
        </button>
      ))}
    </div>
  );
}

export type PieceProps = { project: Project; handle: string; siteName: string; change: (patch: Patch, apply: (p: Project) => void) => void };

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
// Plain look-alikes on purpose: never a platform's own artwork.
const HEART = "M10 16.6s-6-3.8-6-8.1a3.3 3.3 0 0 1 6-2 3.3 3.3 0 0 1 6 2c0 4.3-6 8.1-6 8.1z";
const TALK = "M4 9.6a6 6 0 1 1 2.7 5L4 15.2l.7-2.6A5.9 5.9 0 0 1 4 9.6z";
const SEND = "M17 3L9 11M17 3l-5 14-3-6-6-3z";
const KEEP = "M6 3h8v14l-4-3-4 3z";

/** The social post as Instagram or Facebook shows it: swipe the photos, change the caption inside it. */
export function PostPiece({ project, handle, change }: PieceProps) {
  const post = project.carousel!;
  const [app, setApp] = useState<PostApp>("instagram");
  const [open, setOpen] = useState(false);
  const locked = post.approved;
  const photos = post.slides.flatMap((s) => (s.photoId && project.photos.some((p) => p.id === s.photoId) ? [s.photoId] : []));
  const own = app === "facebook" ? post.captions?.facebook : post.captions?.instagram;
  const text = own ?? post.postCaption;
  const cut = captionCut(text, app === "facebook" ? 280 : 125);
  const caption = (
    <Editable label="Your caption" multiline value={text} locked={locked || own !== undefined} onSave={(v) => change({ carousel: { postCaption: v } }, (p) => void (p.carousel!.postCaption = v))} />
  );
  const more = app === "facebook" ? "See more" : "more";
  const words =
    open || !cut.cut ? (
      caption
    ) : (
      <>
        {cut.shown}{" "}
        <button type="button" className="nh-more" aria-label={`${more}: open the whole caption${locked ? "" : " to change it"}`} onClick={() => setOpen(true)}>
          {more}
        </button>
      </>
    );
  return (
    <>
      <div className="nh-showas">
        <span>Showing it on</span>
        <Where label="Show the post as" value={app} onPick={(v) => (setApp(v), setOpen(false))} options={[["instagram", "Instagram"], ["facebook", "Facebook"]]} />
      </div>
      <div className="nh-card" data-app={app} style={{ "--nh-ratio": FRAME_RATIO[post.frame ?? "portrait"] } as CSSProperties} data-signed={locked ? "" : undefined} aria-label={`A close match of how the post will look on ${app === "facebook" ? "Facebook" : "Instagram"}`} role="group">
        {app === "instagram" ? (
          <>
            <Swipe shoot={project.id} photos={photos} ratio={FRAME_RATIO[post.frame ?? "portrait"]} head={(count) => (
              <div className="nh-phead">
                <span className="nh-sq" aria-hidden />
                {handle}
                <small>{count}</small>
              </div>
            )}>
              <div className="nh-acts" aria-hidden>
                <Icon d={HEART} />
                <Icon d={TALK} />
                <Icon d={SEND} />
                <Icon d={KEEP} />
              </div>
              <p className="nh-cap">
                <b>{handle}</b> {words}
              </p>
            </Swipe>
          </>
        ) : (
          <>
            <div className="nh-phead">
              <span className="nh-sq" aria-hidden />
              <span>
                {handle}
                <span>Just now</span>
              </span>
            </div>
            <div className="nh-scroll">
              <p className="nh-cap">{words}</p>
              <div className="nh-collage" data-n={Math.min(photos.length, 5)}>
                {photos.slice(0, 5).map((pid, i) => (
                  <span key={pid + i}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={full(project.id, pid)} alt={`Photo ${i + 1} of ${photos.length}`} decoding="async" />
                    {i === 4 && photos.length > 5 && <em>+{photos.length - 5}</em>}
                  </span>
                ))}
              </div>
              <div className="nh-acts" data-fb aria-hidden>
                <span>Like</span>
                <span>Comment</span>
                <span>Share</span>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** The post's photos, swiped like a follower would: touch, trackpad, mouse drag, the arrows or the arrow keys. */
function Swipe({ shoot, photos, ratio, head, children }: { shoot: string; photos: string[]; ratio: number; head: (count: string) => ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; at: number } | null>(null);
  const [at, setAt] = useState(0);
  const n = photos.length;
  const go = (to: number) => {
    const el = box.current;
    if (el) el.scrollTo({ left: Math.max(0, Math.min(n - 1, to)) * el.clientWidth, behavior: reduceMotion() ? "auto" : "smooth" });
  };
  return (
    <>
      {head(n ? `${at + 1} of ${n}` : "")}
      <div className="nh-scroll">
        <div className="nh-carwrap" style={{ aspectRatio: String(ratio) }}>
          <div
            ref={box}
            className="nh-car"
            role="group"
            tabIndex={0}
            aria-label={`The photos in this post, ${at + 1} of ${n}. Swipe or use the arrow keys.`}
            onScroll={(e) => {
              const el = e.currentTarget;
              const i = Math.max(0, Math.min(n - 1, Math.round(el.scrollLeft / Math.max(1, el.clientWidth))));
              if (i !== at) setAt(i);
            }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              go(at + (e.key === "ArrowRight" ? 1 : -1));
            }}
            onPointerDown={(e) => {
              if (e.pointerType !== "mouse") return;
              e.currentTarget.setPointerCapture(e.pointerId);
              e.currentTarget.style.scrollSnapType = "none";
              drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, at };
            }}
            onPointerMove={(e) => {
              if (drag.current) e.currentTarget.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              if (!d) return;
              drag.current = null;
              const moved = d.x - e.clientX;
              go(d.at + (moved > 30 ? 1 : moved < -30 ? -1 : 0));
              const el = e.currentTarget;
              setTimeout(() => (el.style.scrollSnapType = ""), 450);
            }}
            onPointerCancel={(e) => {
              drag.current = null;
              e.currentTarget.style.scrollSnapType = "";
            }}
          >
            {photos.map((pid, i) => (
              <div key={pid + i}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={full(shoot, pid)} alt={`Photo ${i + 1} of ${n}`} draggable={false} decoding="async" />
              </div>
            ))}
          </div>
          {at > 0 && (
            <button type="button" className="nh-arrow" style={{ left: 10 }} aria-label="Previous photo" onClick={() => go(at - 1)}>
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M11 4L6 9l5 5" /></svg>
            </button>
          )}
          {at < n - 1 && (
            <button type="button" className="nh-arrow" style={{ right: 10 }} aria-label="Next photo" onClick={() => go(at + 1)}>
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 4l5 5-5 5" /></svg>
            </button>
          )}
        </div>
        {n > 1 && (
          <div className="nh-dots" aria-hidden>
            {photos.map((pid, i) => (
              <i key={pid + i} data-on={i === at ? "" : undefined} />
            ))}
          </div>
        )}
        {children}
      </div>
    </>
  );
}

/** The blog post as a page of the person's own site: title, lead photo, and each paragraph changed in place. */
export function BlogPiece({ project, siteName, change }: PieceProps) {
  const blog = project.blog!;
  const locked = blog.approved;
  const lead = (blog.photoIds ?? []).find((pid) => project.photos.some((p) => p.id === pid)) ?? project.photos[0]?.id;
  const parts = bodyParts(blog.body);
  const saveBody = (index: number, text: string) => {
    const body = bodyWith(blog.body, index, text);
    change({ blog: { body } }, (p) => void (p.blog!.body = body));
  };
  return (
    <>
      <div className="nh-card nh-site" data-signed={locked ? "" : undefined} role="group" aria-label="How it will read on your website">
        <div className="nh-addr" aria-hidden>
          <i />
          Your website
        </div>
        <div className="nh-scroll" tabIndex={0} role="group" aria-label="The blog post. Scroll to read all of it.">
          <div className="nh-sitehead" aria-hidden>
            <b>{siteName}</b>
            <span>Journal</span>
          </div>
          <h3>
            <Editable label="Your blog title" value={blog.title} locked={locked} onSave={(v) => change({ blog: { title: v } }, (p) => void (p.blog!.title = v))} />
          </h3>
          {lead && (
            <div className="nh-hero">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={full(project.id, lead)} alt="The lead photo" decoding="async" />
            </div>
          )}
          <div className="nh-body">
            {parts.map((part, i) => {
              const words = <Editable label={part.heading ? "A heading in your blog" : `Paragraph ${i + 1} of your blog`} multiline={!part.heading} value={part.text} locked={locked} onSave={(v) => saveBody(i, v)} />;
              return part.heading ? <h4 key={i}>{words}</h4> : <p key={i}>{words}</p>;
            })}
          </div>
        </div>
      </div>
    </>
  );
}

/** The Reel playing its beats, with Instagram's or TikTok's buttons drawn over it, and its strip of photos under it. */
export function ReelPiece({ project, handle, change }: PieceProps) {
  const reel = project.reel!;
  const locked = reel.approved;
  const shots = reel.shots;
  const total = reelSeconds(shots);
  const [app, setApp] = useState<ReelApp>("instagram");
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [panel, setPanel] = useState<"beat" | "cover" | null>(null);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setT((now) => {
        if (now + 0.1 < total) return now + 0.1;
        setPlaying(false);
        return 0;
      });
    }, 100);
    return () => clearInterval(timer);
  }, [playing, total]);

  const now = playing || t > 0 ? shotAt(shots, t) : (sel ?? 0);
  const shot: ReelShot | undefined = shots[now];
  const play = () => {
    setPanel(null);
    setSel(null);
    setPlaying((p) => !p);
  };
  const saveShots = (next: ReelShot[], hook?: string) =>
    change({ reel: hook === undefined ? { shots: next } : { shots: next, hook } }, (p) => {
      p.reel!.shots = next;
      if (hook !== undefined) p.reel!.hook = hook;
    });
  const saveText = (index: number, text: string) => {
    const next = shots.map((s, i) => (i === index ? { ...s, text } : s));
    // The first beat's words are the Reel's opening line, kept as one.
    saveShots(next, index === 0 && reel.hook === shots[0].text ? text : undefined);
  };
  const pick = (i: number) => {
    setPlaying(false);
    setT(0);
    const same = panel === "beat" && sel === i;
    setSel(same ? null : i);
    setPanel(same ? null : "beat");
  };
  const covers = [...new Set(shots.flatMap((s) => (s.photoId ? [s.photoId] : [])))];
  const cover = reel.coverPhotoId ?? shots[0]?.photoId ?? null;
  const appName = app === "tiktok" ? "TikTok" : "Instagram";

  return (
    <>
      <div className="nh-showas">
        <span>Showing it on</span>
        <Where label="Show the Reel as" value={app} onPick={setApp} options={[["instagram", "Instagram"], ["tiktok", "TikTok"]]} />
      </div>
      <div className="nh-reelwrap">
        <div className="nh-reel" data-app={app} data-signed={locked ? "" : undefined} data-playing={playing ? "" : undefined} role="group" aria-label={`A close match of how the Reel will look on ${appName}`}>
          {shots.map((s, i) =>
            s.photoId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={full(project.id, s.photoId)} alt="" data-on={i === now ? "" : undefined} data-move={MOVES[s.camera ?? "drift"]} style={{ animationDuration: `${s.seconds}s` }} decoding="async" />
            ) : null,
          )}
          <div className="nh-reelshade" aria-hidden />
          <button type="button" className="nh-reelplay" aria-label={playing ? "Pause the Reel" : "Play the Reel"} aria-pressed={playing} onClick={play} />
          {shot?.text && (
            <p className="nh-reeltext" style={playing ? { pointerEvents: "none" } : undefined}>
              <Editable key={now} label={`The words on beat ${now + 1}`} value={shot.text} locked={locked || playing} onSave={(v) => saveText(now, v)} />
            </p>
          )}
          <span className="nh-rchip">{playing || t > 0 ? `${clock(t)} of ${clock(total)}` : clock(total)}</span>
          <div className="nh-rrail" aria-hidden>
            {app === "tiktok" && <i />}
            <Icon d={HEART} />
            <Icon d={TALK} />
            {app === "tiktok" && <Icon d={KEEP} />}
            <Icon d={SEND} />
          </div>
          <div className="nh-rmeta" aria-hidden>
            <b>
              {app === "instagram" && <i />}
              {handle}
            </b>
            <span>{reel.caption}</span>
            <small>Original audio</small>
          </div>
          {app === "tiktok" && (
            <div className="nh-rtabs" aria-hidden>
              <span>Home</span>
              <span>Friends</span>
              <i />
              <span>Inbox</span>
              <span>Profile</span>
            </div>
          )}
        </div>
      </div>
      <div className="nh-reeltools">
        {locked ? (
          <p className="nh-note">
            {total} seconds, {shots.length} {shots.length === 1 ? "photo" : "photos"}. Add the sound when you post it{reel.music ? `: ${reel.music}.` : "."}
          </p>
        ) : (
          <>
            <div className="nh-strip" role="group" aria-label="The Reel's photos, each as wide as its seconds">
              {shots.map((s, i) => (
                <button key={i} type="button" style={{ flex: `${s.seconds} 1 0` }} aria-pressed={panel === "beat" && sel === i} data-now={playing && i === now ? "" : undefined} aria-label={`Beat ${i + 1}, ${s.seconds} seconds. Change it.`} onClick={() => pick(i)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.photoId && <img src={thumb(project.id, s.photoId)} alt="" decoding="async" />}
                  <span aria-hidden>{s.seconds}s</span>
                </button>
              ))}
              {(playing || t > 0) && <span className="nh-head" aria-hidden style={{ left: `${(Math.min(t, total) / Math.max(total, 1)) * 100}%` }} />}
            </div>
            {panel === "beat" && sel !== null && shots[sel] && (
              <div className="nh-panel nh-in">
                <div className="nh-panelhead">
                  <h3>
                    Beat {sel + 1} of {shots.length}
                    {sel === 0 ? ", your opening" : ""}
                  </h3>
                  <button type="button" className="nh-text" onClick={() => (setPanel(null), setSel(null))}>Done</button>
                </div>
                <div className="nh-row">
                  <button type="button" className="nh-step" aria-label="One second less" disabled={shots[sel].seconds <= BEAT_MIN} onClick={() => saveShots(withSeconds(shots, sel, -1))}>&minus;</button>
                  <span className="nh-secs" aria-live="polite">
                    {shots[sel].seconds} {shots[sel].seconds === 1 ? "second" : "seconds"}
                  </span>
                  <button type="button" className="nh-step" aria-label="One second more" disabled={shots[sel].seconds >= BEAT_MAX} onClick={() => saveShots(withSeconds(shots, sel, 1))}>+</button>
                </div>
                <p className="nh-note">{shots[sel].seconds > 4 ? "More than 4 seconds on one photo loses people." : "Tap the words on the Reel to change them. Photos only move, nothing else is ever done to them."}</p>
              </div>
            )}
            {panel === "cover" && (
              <div className="nh-panel nh-in">
                <div className="nh-panelhead">
                  <h3>Cover and caption</h3>
                  <button type="button" className="nh-text" onClick={() => setPanel(null)}>Done</button>
                </div>
                <div className="nh-covers" role="group" aria-label="The cover photo">
                  {covers.map((pid, i) => (
                    <button key={pid} type="button" aria-pressed={cover === pid} aria-label={`Use photo ${i + 1} as the cover`} onClick={() => change({ reel: { coverPhotoId: pid } }, (p) => void (p.reel!.coverPhotoId = pid))}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumb(project.id, pid)} alt="" decoding="async" />
                    </button>
                  ))}
                </div>
                <span className="nh-lab">Caption</span>
                <p>
                  <Editable label="Your Reel caption" multiline value={reel.caption} onSave={(v) => change({ reel: { caption: v } }, (p) => void (p.reel!.caption = v))} />
                </p>
              </div>
            )}
            {panel === null && (
              <div className="nh-row">
                <button type="button" className="nh-small" onClick={() => (setPlaying(false), setPanel("cover"))}>Cover and caption</button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
