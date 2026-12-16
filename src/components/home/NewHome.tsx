"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { api, jsonRequest } from "@/lib/client";
import { reduceMotion } from "@/lib/access";
import { blogToMarkdown, postsToWrite, reelToText } from "@/lib/drafts";
import { writingNow } from "@/lib/exportReady";
import { BACKGROUND_HEADER } from "@/lib/idle";
import {
  alsoWaiting,
  BEAT_MAX,
  BEAT_MIN,
  bodyParts,
  bodyWith,
  captionCut,
  clock,
  DOZE_AFTER_MS,
  hisAnswer,
  hisState,
  PIECE_NAMES,
  PIECES,
  reelSeconds,
  shootForHome,
  shotAt,
  storyLine,
  waitingWords,
  withSeconds,
  type HisState,
} from "@/lib/newHome";
import { copyNow, framedFiles, handOffPost } from "@/lib/shareToApp";
import type { CameraMove, Creator, DraftKind, OutputKind, Project, ProjectSummary, ReelShot } from "@/lib/types";
import { SHOOTS_CHANGED } from "../NavTabs";
import type { Patch } from "../Workspace";

/**
 * The new Home: one shoot's line as the headline, with its post, blog and
 * Reel under it as they will look where they go, changed and signed in
 * place. Three columns on a wide screen, three tabs on a phone. Nothing is
 * opened, and there is no separate review or send screen.
 *
 * It reads and saves through the same routes as the shoot page
 * (components/Workspace.tsx), so both show the same shoot. The rules it
 * follows are in lib/newHome.ts and its look in new-home.css. Shown only
 * when newHomeOn() (see app/page.tsx).
 */

type PostApp = "instagram" | "facebook";
type ReelApp = "instagram" | "tiktok";

const full = (shoot: string, photo: string) => `/api/projects/${shoot}/photos/${photo}`;
const thumb = (shoot: string, photo: string) => `${full(shoot, photo)}?size=thumb`;
const FRAME_RATIO = { portrait: 4 / 5, square: 1, landscape: 1.91 } as const;
const MOVES: Record<CameraMove, "in" | "out" | "drift"> = { punch: "in", push: "in", pull: "out", panRight: "drift", panLeft: "drift", drift: "drift" };

export function NewHome() {
  const asked = useSearchParams().get("shoot");
  const [shoots, setShoots] = useState<ProjectSummary[] | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [creator, setCreator] = useState<Creator | null>(null);
  const [tab, setTab] = useState<OutputKind>("carousel");
  const [busy, setBusy] = useState<DraftKind | "all" | null>(null);
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const [just, setJust] = useState<OutputKind | null>(null);
  const [joy, setJoy] = useState(false);
  const [dozing, setDozing] = useState(false);
  const [poke, setPoke] = useState<{ line: string; key: number } | null>(null);
  const pokes = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  useAwake(setDozing);
  useLooking(root);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // The shoot on screen stays once it's signed, when it no longer counts as waiting.
  const [kept, setKept] = useState<string | null>(null);
  const current = shoots ? shootForHome(shoots, asked ?? kept) : null;
  if (current && current.id !== kept) setKept(current.id);
  const id = current?.id;

  const loadShoots = useCallback(() => {
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(({ projects }) => live.current && setShoots(projects))
      .catch((e: Error) => live.current && (setShoots([]), setError(e.message)));
  }, []);
  useEffect(loadShoots, [loadShoots]);

  useEffect(() => {
    if (!id) return;
    let on = true;
    api<{ project: Project }>(`/api/projects/${id}`)
      .then(({ project: p }) => {
        if (!on) return;
        setProject(p);
        setTab(PIECES.find((k) => p[k] && !p[k]!.approved) ?? PIECES.find((k) => p[k]) ?? "carousel");
      })
      .catch((e: Error) => on && setError(e.message));
    api<{ creator: Creator }>(`/api/projects/${id}/learning`)
      .then((r) => on && setCreator(r.creator))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [id]);

  // While he writes a new export by himself, look again every few seconds.
  const writing = busy !== null || writingNow(project?.autoDraft);
  const waitingOnHim = !busy && writingNow(project?.autoDraft);
  useEffect(() => {
    if (!waitingOnHim || !id) return;
    const timer = setInterval(() => {
      api<{ project: Project }>(`/api/projects/${id}`, { headers: { [BACKGROUND_HEADER]: "1" } })
        .then(({ project: p }) => live.current && setProject(p))
        .catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [waitingOnHim, id]);

  /** Changes the shoot on screen at once and saves it; a refused save puts the saved shoot back. */
  const change = useCallback(
    (patch: Patch, apply: (p: Project) => void) => {
      if (!id) return;
      setError("");
      setProject((p) => {
        if (!p) return p;
        const next = structuredClone(p);
        apply(next);
        return next;
      });
      api<{ project: Project }>(`/api/projects/${id}`, jsonRequest("PATCH", patch)).catch((e: Error) => {
        if (!live.current) return;
        setError(`That change wasn't saved. ${e.message}`);
        api<{ project: Project }>(`/api/projects/${id}`).then(({ project: p }) => live.current && setProject(p), () => {});
      });
    },
    [id],
  );

  const sign = useCallback(
    (kind: OutputKind, approved: boolean) => {
      if (!id || !project?.[kind]) return;
      setError("");
      const next = structuredClone(project);
      next[kind]!.approved = approved;
      setProject(next);
      const left = PIECES.filter((k) => next[k] && !next[k]!.approved);
      setJust(approved ? kind : null);
      setSaid(approved ? `${PIECE_NAMES[kind].full} signed. ${left.length ? `${left.length} still to sign.` : "All signed."}` : `${PIECE_NAMES[kind].full} open to change again.`);
      if (approved && left.length === 0) {
        setJoy(true);
        setTimeout(() => live.current && setJoy(false), 2500);
      } else if (approved) {
        // On a phone, on to the next piece once the stamp has landed.
        setTimeout(() => live.current && setTab((t) => (t === kind ? left[0] : t)), reduceMotion() ? 0 : 1100);
      }
      api<{ project: Project }>(`/api/projects/${id}`, jsonRequest("PATCH", { [kind]: { approved } }))
        .then(() => {
          window.dispatchEvent(new Event(SHOOTS_CHANGED));
          loadShoots();
          // What you changed before signing becomes a habit he follows next time.
          if (approved) void api(`/api/projects/${id}/edit-lesson`, jsonRequest("POST", { kind })).catch(() => {});
        })
        .catch((e: Error) => {
          if (!live.current) return;
          setError(`That wasn't saved. ${e.message}`);
          api<{ project: Project }>(`/api/projects/${id}`).then(({ project: p }) => live.current && setProject(p), () => {});
        });
    },
    [id, project, loadShoots],
  );

  // After Approve the button is gone: put the keyboard on what took its place.
  useEffect(() => {
    if (!just) return;
    const bars = document.querySelectorAll<HTMLElement>(`[data-bar="${just}"] .nh-hand`);
    [...bars].find((b) => b.offsetParent !== null)?.focus();
  }, [just]);

  /** Writes pieces with the AI, the story first when there isn't one. */
  const write = useCallback(
    async (kinds: OutputKind[]) => {
      if (!id || !project) return;
      setError("");
      try {
        let p = project;
        const steps: DraftKind[] = p.narrative ? kinds : ["narrative", ...kinds];
        for (const kind of steps) {
          setBusy(kinds.length > 1 ? "all" : kind);
          p = (await api<{ project: Project }>(`/api/projects/${id}/generate`, jsonRequest("POST", { kind }))).project;
          if (!live.current) return;
          setProject(p);
        }
        loadShoots();
        window.dispatchEvent(new Event(SHOOTS_CHANGED));
      } catch (e) {
        if (live.current) setError((e as Error).message);
      } finally {
        if (live.current) setBusy(null);
      }
    },
    [id, project, loadShoots],
  );

  const written = project ? PIECES.filter((k) => project[k]) : [];
  const toSign = project ? written.filter((k) => !project[k]!.approved).length : 0;
  const him = hisState({ writing, toSign, justFinished: joy, dozing });
  const nextPiece = project ? PIECES.find((k) => project[k] && !project[k]!.approved) : undefined;
  /** A tap on him: he wakes, hops, and says where things stand (lib/newHome hisAnswer). */
  const pokeHim = () => {
    const n = pokes.current++;
    const line = hisAnswer({ state: him.state, toSign, next: nextPiece ? PIECE_NAMES[nextPiece].tab.replace("Your blog", "blog").replace("Post", "post") : null, empty: !id, n });
    setDozing(false);
    setPoke({ line, key: n });
    setSaid(line);
  };
  useEffect(() => {
    if (!poke) return;
    const timer = setTimeout(() => live.current && setPoke(null), 4200);
    return () => clearTimeout(timer);
  }, [poke]);
  const handle = (creator?.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "") || "yourstudio";
  const loading = shoots === null || (!!id && project?.id !== id);

  let page: ReactNode;
  if (loading) {
    page = (
      <div className="nh-inner" data-plain>
        <p className="nh-lab" role="status">{error || "Opening your shoot"}</p>
      </div>
    );
  } else if (!id || !project) {
    page = <Nothing shoots={shoots ?? []} error={error} />;
  } else if (written.length === 0) {
    page = <NotWritten project={project} writing={writing} error={error} onWrite={() => void write(postsToWrite(project))} />;
  } else {
    const line = storyLine(project);
    const lineLocked = !line || !!project[line.source === "concept" ? "carousel" : line.source === "hook" ? "reel" : "blog"]?.approved;
    const saveLine = (text: string) => {
      if (!line) return;
      if (line.source === "concept") change({ carousel: { concept: text } }, (p) => void (p.carousel!.concept = text));
      else if (line.source === "hook") change({ reel: { hook: text } }, (p) => void (p.reel!.hook = text));
      else change({ blog: { title: text } }, (p) => void (p.blog!.title = text));
    };
    const allSigned = toSign === 0;
    const others = alsoWaiting(shoots ?? [], project.id);
    const bar = (kind: OutputKind) => <Bar key={kind} kind={kind} project={project} just={just === kind} onSign={sign} />;
    const pieceProps = { project, handle, siteName: creator?.name?.trim() || "Your Studio", change };
    page = (
      <div className="nh-inner nh-in">
        <header className="nh-story">
          <div className="nh-storytop">
            <p className="nh-lab">
              {project.name}, {project.photos.length} {project.photos.length === 1 ? "photo" : "photos"}
            </p>
            <Link href={`/projects/${project.id}`}>Photos and notes</Link>
          </div>
          {line && (
            <>
              <h1 className="nh-line" data-his={line.his && !allSigned ? "" : undefined}>
                <Editable label="The line of this story" value={line.text} locked={lineLocked} onSave={saveLine} />
              </h1>
              <p className="nh-whose" data-his={line.his && !allSigned ? "" : undefined}>
                {(!line.his || allSigned) && <span className="nh-sq" aria-hidden />}
                {allSigned ? "Your line, signed." : line.his ? "His line. Tap it to make it yours." : "Your line."}
              </p>
            </>
          )}
          {error && <p className="nh-error" role="alert">{error}</p>}
        </header>

        <div className="nh-tabs" role="tablist" aria-label="The three places this story goes" onKeyDown={(e) => tabKeys(e, tab, setTab)}>
          {PIECES.map((kind) => (
            <button key={kind} type="button" role="tab" id={`nh-tab-${kind}`} aria-selected={tab === kind} aria-controls={`nh-piece-${kind}`} tabIndex={tab === kind ? 0 : -1} onClick={() => setTab(kind)}>
              {project[kind]?.approved && <span className="nh-sq" aria-hidden />}
              {PIECE_NAMES[kind].tab}
              {project[kind]?.approved && <span className="nh-sr">, signed</span>}
            </button>
          ))}
        </div>

        <div className="nh-pieces">
          <div className="nh-amb" aria-hidden />
          {PIECES.map((kind) => {
            const draft = project[kind];
            const piece = !draft ? (
              <>
                <ColHead kind={kind} project={project} />
                <div className="nh-card nh-empty">
                  <p>{busy === kind || busy === "all" ? "He is writing it now." : `There is no ${PIECE_NAMES[kind].tab === "Your blog" ? "blog" : PIECE_NAMES[kind].tab.toLowerCase()} for this shoot yet.`}</p>
                  <button type="button" className="nh-small" disabled={busy !== null} onClick={() => void write([kind])}>
                    {PIECE_NAMES[kind].write}
                  </button>
                </div>
              </>
            ) : kind === "carousel" ? (
              <PostPiece {...pieceProps} bar={bar(kind)} />
            ) : kind === "blog" ? (
              <BlogPiece {...pieceProps} bar={bar(kind)} />
            ) : (
              <ReelPiece {...pieceProps} bar={bar(kind)} />
            );
            return (
              <section key={kind} id={`nh-piece-${kind}`} className="nh-col" data-kind={kind} data-current={tab === kind ? "" : undefined} aria-label={PIECE_NAMES[kind].full}>
                {piece}
              </section>
            );
          })}
        </div>

        {project[tab] && <div className="nh-approvebar">{bar(tab)}</div>}
        {others.length > 0 && <ShootList title="Also waiting on you" shoots={others} wideOnly />}
      </div>
    );
  }

  return (
    <div className="nh" data-cc-plain ref={root}>
      <nav className="nh-rail" aria-label="Main">
        <div className="nh-brand">
          <span className="nh-mark" aria-hidden>
            <i />
            <i />
          </span>
          Creative Companion
        </div>
        <Link href="/" className="nh-railitem" aria-current="page">Home</Link>
        <Link href="/shoots" className="nh-railitem">Shoots</Link>
        <Link href="/new" className="nh-railitem nh-railnew">New shoot</Link>
        <div className="nh-railhim">
          <Him state={him.state} title={him.title} count={toSign} poked={poke?.key} onPoke={pokeHim} />
          <span className="nh-railsays">
            <b>{him.title}</b>
            <small key={poke?.key ?? "line"} data-said={poke ? "" : undefined}>{poke?.line ?? him.line}</small>
          </span>
        </div>
        <Link href="/you" className="nh-railitem">You</Link>
      </nav>
      <main className="nh-main">{page}</main>
      {/* On a phone his words take the button row for a moment, then fold back into his face. */}
      <nav className="nh-nav" aria-label="Main" data-saying={poke ? "" : undefined}>
        <Link href="/" aria-current="page">Home</Link>
        <Link href="/shoots">Shoots</Link>
        <Link href="/new">New shoot</Link>
        <Link href="/you">You</Link>
        {poke && (
          <span key={poke.key} className="nh-navsay" aria-hidden>
            {poke.line}
          </span>
        )}
        <Him state={him.state} title={`${him.title}. ${him.line}`} count={toSign} poked={poke?.key} onPoke={pokeHim} />
      </nav>
      <p className="nh-sr" role="status">{said}</p>
    </div>
  );
}

/** Left and right move between the three tabs, as tabs do. */
function tabKeys(e: KeyboardEvent, tab: OutputKind, setTab: (k: OutputKind) => void) {
  const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const next = PIECES[(PIECES.indexOf(tab) + step + PIECES.length) % PIECES.length];
  setTab(next);
  document.getElementById(`nh-tab-${next}`)?.focus();
}

/**
 * The companion: ready when nothing waits (dozing only after a while alone),
 * awake and quiet with a count while pieces are unsigned, pleased once.
 * A tap wakes him and he says where things stand.
 */
function Him({ state, title, count, poked, onPoke }: { state: HisState; title: string; count: number; poked?: number; onPoke: () => void }) {
  return (
    <button type="button" className="nh-him" data-state={state} data-poked={poked === undefined ? undefined : poked % 2 ? "b" : "a"} aria-label={`Your companion: ${title}. Tap to hear from him.`} onClick={onPoke}>
      <span className="nh-him-body">
        <span className="nh-him-light" />
        <span className="nh-him-eyes">
          {[0, 1].map((n) => (
            <span key={n} className="nh-him-eye">
              <i />
              <u />
            </span>
          ))}
        </span>
      </span>
      {count > 0 && state !== "pleased" && <span className="nh-him-badge" aria-hidden>{count}</span>}
    </button>
  );
}

/** He dozes after a while with nobody there; any touch, key or scroll wakes him. */
function useAwake(setDozing: (dozing: boolean) => void) {
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setDozing(false);
      clearTimeout(timer);
      timer = window.setTimeout(() => setDozing(true), DOZE_AFTER_MS);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    events.forEach((e) => addEventListener(e, wake, { passive: true, capture: true }));
    wake();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => removeEventListener(e, wake, { capture: true }));
    };
  }, [setDozing]);
}

/** His eyes follow the pointer, and glance to wherever you tap (not with Reduce motion). */
function useLooking(root: { current: HTMLElement | null }) {
  useEffect(() => {
    if (reduceMotion()) return;
    let frame = 0;
    let at: { x: number; y: number } | null = null;
    const look = () => {
      frame = 0;
      if (!at || !root.current) return;
      for (const him of root.current.querySelectorAll<HTMLElement>(".nh-him")) {
        const box = him.getBoundingClientRect();
        if (!box.width) continue;
        const dx = at.x - (box.left + box.width / 2);
        const dy = at.y - (box.top + box.height / 2);
        const far = Math.max(1, Math.hypot(dx, dy));
        const pull = Math.min(1, far / 160);
        him.style.setProperty("--nh-lx", ((dx / far) * pull).toFixed(2));
        him.style.setProperty("--nh-ly", ((dy / far) * pull).toFixed(2));
      }
    };
    const move = (e: PointerEvent) => {
      at = { x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(look);
    };
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerdown", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", move);
      removeEventListener("pointerdown", move);
    };
  }, [root]);
}

/**
 * Words changed where they stand. Saved when you leave them; Escape puts
 * them back. `locked` (a signed piece) makes them plain text again.
 */
function Editable({ value, label, locked, multiline, onSave }: { value: string; label: string; locked?: boolean; multiline?: boolean; onSave: (text: string) => void }) {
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

function ColHead({ kind, project, children }: { kind: OutputKind; project: Project; children?: ReactNode }) {
  const draft = project[kind];
  return (
    <div className="nh-colhead">
      {draft?.approved && <span className="nh-sq" aria-hidden />}
      <h2>{PIECE_NAMES[kind].full}</h2>
      <span data-signed={draft?.approved ? "" : undefined}>{!draft ? "Not written" : draft.approved ? "Signed" : "Ready to check"}</span>
      {children}
    </div>
  );
}

/** Which app the piece is shown as: two names, one pressed. */
function Where<T extends string>({ label, options, value, onPick }: { label: string; options: [T, string][]; value: T; onPick: (v: T) => void }) {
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

type PieceProps = { project: Project; handle: string; siteName: string; bar: ReactNode; change: (patch: Patch, apply: (p: Project) => void) => void };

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
function PostPiece({ project, handle, bar, change }: PieceProps) {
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
      <ColHead kind="carousel" project={project}>
        <Where label="Show the post as" value={app} onPick={(v) => (setApp(v), setOpen(false))} options={[["instagram", "Instagram"], ["facebook", "Facebook"]]} />
      </ColHead>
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
      {bar}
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
function BlogPiece({ project, siteName, bar, change }: PieceProps) {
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
      <ColHead kind="blog" project={project} />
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
      {bar}
    </>
  );
}

/** The Reel playing its beats, with Instagram's or TikTok's buttons drawn over it, and its strip of photos under it. */
function ReelPiece({ project, handle, bar, change }: PieceProps) {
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
      <ColHead kind="reel" project={project}>
        <Where label="Show the Reel as" value={app} onPick={setApp} options={[["instagram", "Instagram"], ["tiktok", "TikTok"]]} />
      </ColHead>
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
      {bar}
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

/** Approve, and once signed: Signed, Change, and the hand-off, all in the same place. */
function Bar({ kind, project, just, onSign }: { kind: OutputKind; project: Project; just: boolean; onSign: (kind: OutputKind, approved: boolean) => void }) {
  const [done, setDone] = useState("");
  const draft = project[kind]!;
  if (!draft.approved) {
    return (
      <div className="nh-bar" data-bar={kind}>
        <button type="button" className="nh-primary" onClick={() => (setDone(""), onSign(kind, true))}>
          {PIECE_NAMES[kind].approve}
        </button>
      </div>
    );
  }
  const hand = async () => {
    try {
      if (kind === "carousel") {
        const post = project.carousel!;
        const photos = post.slides.flatMap((s) => (s.photoId ? [{ url: full(project.id, s.photoId), focus: post.focus?.[s.photoId] }] : []));
        const files = await framedFiles(photos, FRAME_RATIO[post.frame ?? "portrait"]);
        const { copied, done: handed } = handOffPost({ target: "instagram", files, text: post.postCaption });
        const [ok, how] = await Promise.all([copied, handed]);
        setDone(how === "canceled" ? "" : ok ? "Caption copied" : "Photos saved");
      } else {
        const ok = await copyNow(kind === "blog" ? blogToMarkdown(project) : reelToText(project));
        setDone(ok ? "Copied" : "Couldn't copy");
      }
    } catch {
      setDone("That didn't work");
    }
  };
  const label = kind === "carousel" ? "Get the post" : kind === "blog" ? "Copy the blog" : "Copy the script";
  return (
    <div className="nh-bar nh-in" data-bar={kind}>
      <span className="nh-signed" data-just={just ? "" : undefined}>
        <span className="nh-sq" aria-hidden />
        Signed
      </span>
      <button type="button" className="nh-text" data-quiet onClick={() => onSign(kind, false)}>
        Change
      </button>
      <button type="button" className="nh-hand" onClick={() => void hand()}>
        <span aria-live="polite">{done || label}</span>
      </button>
    </div>
  );
}

function ShootList({ title, shoots, wideOnly }: { title: string; shoots: ProjectSummary[]; wideOnly?: boolean }) {
  return (
    <div className="nh-list" data-wide={wideOnly ? "" : undefined}>
      <h2 className="nh-lab">{title}</h2>
      {shoots.map((s) => (
        <Link key={s.id} href={`/?shoot=${s.id}`}>
          <span>{s.name}</span>
          <span>
            {s.stage === "done" && <span className="nh-sq" aria-hidden />}
            {waitingWords(s)}
          </span>
        </Link>
      ))}
    </div>
  );
}

/** Nothing is waiting: the way in for a new shoot, and the last few shoots. */
function Nothing({ shoots, error }: { shoots: ProjectSummary[]; error: string }) {
  return (
    <div className="nh-inner nh-in" data-plain>
      <div className="nh-story">
        <h1 className="nh-hello">Nothing is waiting.</h1>
        <p className="nh-sub">Bring in a shoot and he will find the story in it.</p>
        {error && <p className="nh-error" role="alert">{error}</p>}
      </div>
      <section className="nh-drop">
        <svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="6" y="12" width="26" height="22" rx="4" />
          <path d="M12 8h22a4 4 0 0 1 4 4v18" />
          <path d="M6 28l8-8 6 6 4-4 8 8" />
        </svg>
        <h2>Bring in a shoot</h2>
        <p>The photos you would show a client. Four is enough to start. He only looks, he never changes them.</p>
        <Link href="/new" className="nh-primary">Choose photos</Link>
      </section>
      {shoots.length > 0 && <ShootList title="Earlier" shoots={shoots.slice(0, 3)} />}
    </div>
  );
}

/** A shoot with nothing written yet: its photos, and him writing (or the button that starts him). */
function NotWritten({ project, writing, error, onWrite }: { project: Project; writing: boolean; error: string; onWrite: () => void }) {
  return (
    <div className="nh-inner nh-in" data-plain>
      <div className="nh-story">
        <h1 className="nh-hello">{writing ? "Writing your story." : "Ready when you are."}</h1>
        <p className="nh-sub">
          {project.photos.length} {project.photos.length === 1 ? "photo" : "photos"}. He only looks. He never changes them.
        </p>
      </div>
      <section className="nh-working">
        <div className="nh-sheetgrid">
          {project.photos.slice(0, 8).map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.id} src={thumb(project.id, p.id)} alt="" decoding="async" />
          ))}
        </div>
        <div>
          <h2>{project.name}</h2>
          {writing ? (
            <p className="nh-voice" role="status">Here is the story I would tell…</p>
          ) : project.photos.length === 0 ? (
            <Link href={`/projects/${project.id}`} className="nh-primary">Add photos</Link>
          ) : (
            <button type="button" className="nh-primary" onClick={onWrite}>Write the story</button>
          )}
          {error && <p className="nh-error" role="alert">{error}</p>}
          <Link href={`/projects/${project.id}`} className="nh-text" data-quiet style={{ display: "inline-flex", alignItems: "center" }}>Photos and notes</Link>
        </div>
      </section>
    </div>
  );
}
