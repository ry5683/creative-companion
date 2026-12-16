"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { PLACES, type PlaceId } from "@/lib/places";
import type { OutputKind, PostFrame, Project } from "@/lib/types";
import { Face } from "./Lead";
import { FRAME_RATIO, full, thumb } from "./Pieces";

/**
 * The pop-ups behind each tile on Home: a sheet from the bottom on a phone
 * (swipe it down to close), a card in the middle on a wide screen. Done
 * saves; tapping outside, Escape or swiping down leaves it as it was.
 */
export function Sheet({ title, sub, done = "Done", onDone, onClose, doneDisabled, children }: { title: string; sub: string; done?: string; onDone: () => void; onClose: () => void; doneDisabled?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ y: number; at: number } | null>(null);
  const [pull, setPull] = useState(0);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="nh-sheet"
      aria-labelledby="nh-sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // A tap on the dimmed page around it (the dialog's own box, outside its card).
        if (e.target === e.currentTarget) onClose();
      }}
      style={pull ? { transform: `translateY(${pull}px)` } : undefined}
    >
      <div className="nh-sheetcard">
        <div
          className="nh-sheethandle"
          aria-hidden
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { y: e.clientY, at: Date.now() };
          }}
          onPointerMove={(e) => drag.current && setPull(Math.max(0, e.clientY - drag.current.y))}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            const moved = e.clientY - (d?.y ?? e.clientY);
            setPull(0);
            if (moved > 90 || (moved > 30 && Date.now() - (d?.at ?? 0) < 250)) onClose();
          }}
          onPointerCancel={() => ((drag.current = null), setPull(0))}
        >
          <i />
        </div>
        <header className="nh-sheethead">
          <Face size={40} />
          <div>
            <h2 id="nh-sheet-title">{title}</h2>
            <p className="nh-voice">{sub}</p>
          </div>
          <button type="button" className="nh-primary nh-sheetdone" disabled={doneDisabled} onClick={onDone}>
            {done}
          </button>
        </header>
        <div className="nh-sheetbody">{children}</div>
      </div>
    </dialog>
  );
}

/** Where it goes: a tick card per place, each saying what posts there. */
export function PlacesSheet({ kind, picked, onSave, onClose }: { kind: OutputKind; picked: PlaceId[]; onSave: (ids: PlaceId[]) => void; onClose: () => void }) {
  const [on, setOn] = useState<PlaceId[]>(picked);
  const n = on.length;
  return (
    <Sheet title="Where it goes" sub="Tick every place. Each one gets the shape it shows best." onDone={() => onSave(on)} onClose={onClose}>
      <div className="nh-ticks" role="group" aria-label="Places">
        {PLACES[kind].map((p) => {
          const ticked = on.includes(p.id);
          return (
            <label key={p.id} className="nh-tick" data-on={ticked ? "" : undefined}>
              <input type="checkbox" checked={ticked} onChange={() => setOn((list) => (ticked ? list.filter((x) => x !== p.id) : [...list, p.id]))} />
              <span className="nh-box" aria-hidden />
              <span>
                <b>{p.name}</b>
                <small>{p.what}</small>
              </span>
            </label>
          );
        })}
      </div>
      <p className="nh-note" aria-live="polite">
        {n === 0 ? "Nothing picked. Tick at least one place to post it." : `${n} picked. Nothing posts until you approve it and choose to post.`}
      </p>
    </Sheet>
  );
}

/**
 * Photo order: big numbered photos. Drag one to its place (it lifts and the
 * others slide aside), or tap it and use Earlier, Later or Open with this.
 */
export function OrderSheet({ project, onSave, onClose }: { project: Project; onSave: (ids: string[]) => void; onClose: () => void }) {
  const start = (project.carousel?.slides ?? []).flatMap((s) => (s.photoId && project.photos.some((p) => p.id === s.photoId) ? [s.photoId] : []));
  const [order, setOrder] = useState<string[]>(start);
  const [sel, setSel] = useState<number | null>(null);
  // The photo being dragged: its id, and where the pointer is (a copy follows it).
  const [lift, setLift] = useState<{ id: string; x: number; y: number; moved: boolean; sx: number; sy: number } | null>(null);
  const grid = useRef<HTMLOListElement>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    setOrder((list) => {
      const next = [...list];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    setSel(to);
  };
  const changed = order.join() !== start.join();
  return (
    <Sheet title="Photo order" sub="Drag a photo to its place, or tap one and move it." onDone={() => onSave(order)} onClose={onClose}>
      <ol
        ref={grid}
        className="nh-order"
        aria-label="The post's photos, in order"
        // The list holds the pointer, not the photo: a photo moved in the page would drop it.
        onPointerMove={(e) => {
          if (!lift) return;
          const moved = lift.moved || Math.hypot(e.clientX - lift.sx, e.clientY - lift.sy) > 8;
          setLift({ ...lift, x: e.clientX, y: e.clientY, moved });
          if (!moved) return;
          // The photos slide aside as it passes over them.
          const over = [...(grid.current?.children ?? [])].findIndex((el) => {
            const r = el.getBoundingClientRect();
            return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
          });
          const from = order.indexOf(lift.id);
          if (over >= 0 && over !== from) move(from, over);
        }}
        onPointerUp={() => {
          if (lift && !lift.moved) {
            const at = order.indexOf(lift.id);
            setSel((s) => (s === at ? null : at));
          }
          setLift(null);
        }}
        onPointerCancel={() => setLift(null)}
      >
        {order.map((id, i) => (
          <li
            key={id}
            data-sel={sel === i ? "" : undefined}
            data-gap={lift?.id === id && lift.moved ? "" : undefined}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              grid.current?.setPointerCapture(e.pointerId);
              setLift({ id, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false });
            }}
          >
            <button
              type="button"
              aria-pressed={sel === i}
              aria-label={`Photo ${i + 1} of ${order.length}${sel === i ? ", picked" : ""}`}
              onClick={(e) => {
                // A pointer tap is handled above; this is Enter or Space.
                if (e.detail === 0) setSel((s) => (s === i ? null : i));
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumb(project.id, id)} alt="" draggable={false} decoding="async" />
              <span className="nh-num" aria-hidden>{i + 1}</span>
            </button>
          </li>
        ))}
      </ol>
      {lift?.moved && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="nh-ghost" src={thumb(project.id, lift.id)} alt="" aria-hidden style={{ left: lift.x, top: lift.y }} />
      )}
      <div className="nh-orderacts" aria-live="polite">
        {sel === null ? (
          <p className="nh-note">Tap a photo to move it with buttons.</p>
        ) : (
          <>
            <button type="button" className="nh-quiet" disabled={sel === 0} onClick={() => move(sel, sel - 1)}>Earlier</button>
            <button type="button" className="nh-quiet" disabled={sel === order.length - 1} onClick={() => move(sel, sel + 1)}>Later</button>
            <button type="button" className="nh-quiet" disabled={sel === 0} onClick={() => move(sel, 0)}>Open with this</button>
          </>
        )}
        {changed && (
          <button type="button" className="nh-text" data-quiet onClick={() => (setOrder(start), setSel(null))}>
            Use my order back
          </button>
        )}
      </div>
    </Sheet>
  );
}

const SHAPES: [PostFrame, string, string][] = [
  ["portrait", "Tall", "4:5. The most room in the feed."],
  ["square", "Square", "1:1. Classic, and the grid shows all of it."],
  ["landscape", "Wide", "1.91:1. For wide views. Smaller in the feed."],
];

/** The post's shape, with the first photo cut to each so you see the difference. */
export function ShapeSheet({ project, onSave, onClose }: { project: Project; onSave: (frame: PostFrame) => void; onClose: () => void }) {
  const [frame, setFrame] = useState<PostFrame>(project.carousel?.frame ?? "portrait");
  const first = project.carousel?.slides.find((s) => s.photoId)?.photoId;
  return (
    <Sheet title="The post's shape" sub="Every photo is cut to it. Nothing else changes." onDone={() => onSave(frame)} onClose={onClose}>
      <div className="nh-shapes" role="radiogroup" aria-label="Shape">
        {SHAPES.map(([id, name, what]) => (
          <label key={id} className="nh-shape" data-on={frame === id ? "" : undefined}>
            <input type="radio" name="nh-shape" checked={frame === id} onChange={() => setFrame(id)} />
            <span className="nh-shapepic" style={{ aspectRatio: String(FRAME_RATIO[id]) }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {first && <img src={full(project.id, first)} alt="" decoding="async" />}
            </span>
            <b>{name}</b>
            <small>{what}</small>
          </label>
        ))}
      </div>
    </Sheet>
  );
}

/**
 * Post or download, at the end. Posting for you waits for Instagram,
 * Facebook and TikTok to approve the app (lib/social/directPosting.ts), so
 * until then it says so plainly and posting it yourself is the way.
 */
export function PostSheet({ where, direct, onMyself, onClose }: { where: string[]; direct: boolean; onMyself: () => void; onClose: () => void }) {
  const [pick, setPick] = useState<"me" | "you">("you");
  return (
    <Sheet title="Post or download" sub="Nothing goes out until you press the button." done={pick === "you" ? "Next" : "Post"} doneDisabled={pick === "me" && !direct} onDone={() => (pick === "you" ? onMyself() : undefined)} onClose={onClose}>
      <div className="nh-ticks" role="radiogroup" aria-label="How it goes out">
        <label className="nh-tick" data-on={pick === "me" ? "" : undefined} data-off={!direct ? "" : undefined}>
          <input type="radio" name="nh-how" checked={pick === "me"} disabled={!direct} onChange={() => setPick("me")} />
          <span className="nh-box" data-round aria-hidden />
          <span>
            <b>Post it for me</b>
            <small>{direct ? `To ${where.join(", ")}. One at a time, in the right shape for each.` : "Coming soon. Instagram, Facebook and TikTok have to approve the app first."}</small>
          </span>
        </label>
        <label className="nh-tick" data-on={pick === "you" ? "" : undefined}>
          <input type="radio" name="nh-how" checked={pick === "you"} onChange={() => setPick("you")} />
          <span className="nh-box" data-round aria-hidden />
          <span>
            <b>I&apos;ll post it myself</b>
            <small>Save everything in one go, then I&apos;ll take you through each place, step by step.</small>
          </span>
        </label>
      </div>
      <p className="nh-note">{where.length ? `Going to ${where.join(", ")}.` : "No places picked yet. You can pick them on each piece."} Songs can only be added inside Instagram and TikTok. I&apos;ll remind you there.</p>
    </Sheet>
  );
}
