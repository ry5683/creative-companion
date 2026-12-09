"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { eyeColorFor, markDefs } from "@/lib/companion/face";
import { INTRO_END_AT, INTRO_SETTLED_AT, INTRO_TEXT_AT, introFrame } from "@/lib/companion/intro";
import { announceWelcome, prefersReducedMotion, readProfileName, saveProfileName, shownMode } from "@/lib/companion/store";

/**
 * The welcome when the app opens, once per visit: the two squares orbit and
 * meet, the idea pops, he says hello (asking your name the first time). Then
 * he flies off into the app, or into the bar in Calm and Quiet.
 */

const SEEN_KEY = "cc-welcomed";
const f = (n: number) => n.toFixed(1);

/** Once per visit: the welcome plays when the app opens, not on every page. */
function seenThisVisit(): boolean {
  try {
    return window.sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    window.sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Plays again next page load; harmless.
  }
}

/**
 * The welcome when the app opens: the squares orbit together, the idea pops,
 * he smiles and hops, and "Hi, <name>." appears. Tap or press a key to skip.
 * Then the mark flies into the voice bar (Calm and Quiet), or the pair
 * splits off into the app from where it is (Lively).
 * The first time, it asks what to call you.
 *
 * With less motion it's a still version: the mark, already together with
 * the idea in its overlap, and "Hi, <name>." fade in, stay a moment and fade
 * away. Nothing orbits, hops or flies.
 */
export function Welcome() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (seenThisVisit()) return;
    markSeen();
    // Shown from the browser only, after the first paint, so the server render never includes it.
    const frame = requestAnimationFrame(() => setShow(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  // On the body: the top bar's blur would otherwise hold a fixed screen inside it.
  return show ? createPortal(<WelcomeScreen still={prefersReducedMotion()} onDone={() => setShow(false)} />, document.body) : null;
}

/** Still welcome: the moment the mark is drawn at (together, idea in, eyes open), and how long it stays. */
const STILL_AT = 4.4;
const STILL_STAY_MS = 2600;

function WelcomeScreen({ onDone, still }: { onDone: () => void; still: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const art = useRef<SVGSVGElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(() => readProfileName());
  const [asking] = useState(() => !readProfileName());
  const [text, setText] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState(false);
  const [greeted, setGreeted] = useState(false);
  const [handed, setHanded] = useState(false);
  const askingRef = useRef(asking);
  const exitRef = useRef<() => void>(() => {});

  useEffect(() => {
    const svg = art.current;
    const el = root.current;
    if (!svg || !el) return;
    const q = (k: string) => svg.querySelector<SVGElement>(`[data-k="${k}"]`)!;
    const parts = {
      all: q("all"),
      sq: q("sq"),
      hole: q("hole"),
      ys: q("ys"),
      y1: q("y1"),
      y2: q("y2"),
      cs: q("cs"),
      c1: q("c1"),
      c2: q("c2"),
      idea: q("idea"),
      ring: q("ring"),
      eo: [...q("eo").children] as SVGElement[],
      eoG: q("eo"),
      eh: [...q("eh").children] as SVGElement[],
      ehG: q("eh"),
    };
    const eyeColor = eyeColorFor(getComputedStyle(el).getPropertyValue("--comp"));
    parts.eoG.setAttribute("fill", eyeColor);
    parts.ehG.setAttribute("stroke", eyeColor);
    const set = (n: SVGElement, attrs: Record<string, string>) => {
      for (const k in attrs) n.setAttribute(k, attrs[k]);
    };
    const show = (n: SVGElement, on: boolean) => {
      const d = on ? "" : "none";
      if (n.style.display !== d) n.style.display = d;
    };

    const now = () => performance.now() / 1000;
    let last = now();
    let e = still ? STILL_AT : 0;
    let exitAt: number | null = null;
    let leavingSince: number | null = null;
    let flown = false;
    let raf = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const exit = () => {
      if (exitAt != null) return;
      exitAt = now();
      setText(true);
      setLeaving(true);
    };
    exitRef.current = exit;

    const flyHome = () => {
      flown = true;
      if (still) {
        // Less motion: nothing flies; the welcome fades away and the mark is already in the bar.
        setGone(true);
        timers.push(setTimeout(onDone, 400));
        return;
      }
      if (shownMode() === "lively") {
        // Lively: the pair carries on from right here, flying off into the app.
        announceWelcome({ phase: "handoff", rect: svg.getBoundingClientRect() });
        svg.style.visibility = "hidden";
        setHanded(true);
        timers.push(setTimeout(() => setGone(true), 60));
        timers.push(setTimeout(onDone, 900));
        return;
      }
      const home = document.querySelector("[data-companion-home]");
      const a = svg.getBoundingClientRect();
      if (home) {
        const b = home.getBoundingClientRect();
        svg.style.transition = "transform .7s cubic-bezier(.6,0,.2,1)";
        svg.style.transform = `translate(${f(b.left - a.left)}px,${f(b.top - a.top)}px) scale(${(b.width / a.width).toFixed(4)})`;
      }
      timers.push(setTimeout(() => setGone(true), home ? 450 : 0));
      timers.push(setTimeout(onDone, home ? 1200 : 750));
    };

    const tick = () => {
      const t = now();
      const dt = Math.min(0.05, t - last);
      last = t;
      // Leaving early runs the rest of the coming-together quickly, so it always lands whole.
      if (!still) e += dt * (exitAt != null && e < INTRO_SETTLED_AT ? 5 : 1);
      if (e > INTRO_TEXT_AT) setText(true);
      if (!still && e > INTRO_END_AT && exitAt == null && !askingRef.current) exit();
      if (exitAt != null && e >= INTRO_SETTLED_AT && leavingSince == null) leavingSince = t;
      if (leavingSince != null && !flown && (shownMode() !== "lively" || t - leavingSince > 0.28)) flyHome();

      const fr = introFrame(e, leavingSince == null || still ? null : t - leavingSince);
      const size = { width: f(fr.size), height: f(fr.size), rx: f(fr.radius) };
      set(parts.all, { opacity: f(fr.opacity) });
      set(parts.ys, { x: f(fr.you.x), y: f(fr.you.y + 3), ...size });
      set(parts.y1, { x: f(fr.you.x), y: f(fr.you.y), ...size });
      set(parts.y2, { x: f(fr.you.x), y: f(fr.you.y), ...size });
      set(parts.cs, { x: f(fr.companion.x), y: f(fr.companion.y + 3), ...size });
      set(parts.c1, { x: f(fr.companion.x), y: f(fr.companion.y), ...size });
      set(parts.c2, { x: f(fr.companion.x), y: f(fr.companion.y), ...size });
      if (fr.hole) {
        parts.sq.setAttribute("mask", `url(#cc-hello-m)`);
        set(parts.hole, { x: f(fr.hole.x), y: f(fr.hole.y), width: f(fr.hole.w), height: f(fr.hole.h) });
      } else parts.sq.removeAttribute("mask");
      show(parts.idea, !!fr.idea);
      if (fr.idea) set(parts.idea, { x: f(fr.idea.x), y: f(fr.idea.y), width: f(fr.idea.w), height: f(fr.idea.h), rx: f(fr.idea.rx) });
      show(parts.ring, !!fr.ring);
      if (fr.ring) set(parts.ring, { x: f(fr.ring.x), y: f(fr.ring.y), width: f(fr.ring.w), height: f(fr.ring.h), opacity: f(fr.ring.opacity) });
      const eyes = fr.eyes;
      show(parts.eoG, !!eyes && eyes.kind === "open");
      show(parts.ehG, !!eyes && eyes.kind === "happy");
      if (eyes?.kind === "happy") {
        parts.eh.forEach((p, i) => {
          const s = i ? 1 : -1;
          p.setAttribute("d", `M${f(eyes.x + s * 7.5 - 4.2)} ${f(eyes.y + 1.5)}q4.2 -6 8.4 0`);
        });
      } else if (eyes) {
        parts.eo.forEach((n, i) => {
          const s = i ? 1 : -1;
          set(n, { cx: f(eyes.x + s * 7.5 - 1), cy: f(eyes.y + 1), ry: f(4 * eyes.openness) });
        });
      }
      if (still ? !flown : !flown || leavingSince == null || t - leavingSince < 1) raf = requestAnimationFrame(tick);
    };
    announceWelcome({ phase: "start" });
    raf = requestAnimationFrame(tick);

    const skip = () => {
      if (askingRef.current || e < 0.5) return;
      exit();
    };
    el.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    if (askingRef.current) timers.push(setTimeout(() => input.current?.focus(), still ? 300 : 2700));
    else if (still) timers.push(setTimeout(exit, STILL_STAY_MS));
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      el.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, [onDone, still]);

  function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    const value = name.trim();
    if (!value) {
      setError(true);
      input.current?.focus();
      return;
    }
    saveProfileName(value);
    askingRef.current = false;
    setGreeted(true);
    setTimeout(() => exitRef.current(), 1300);
  }

  const known = !asking || greeted ? name.trim() : "";
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome"
      className="cc-hello"
      data-text={text ? "" : undefined}
      data-leaving={leaving ? "" : undefined}
      data-gone={gone ? "" : undefined}
      data-handed={handed ? "" : undefined}
      data-still={still ? "" : undefined}
    >
      <div className="cc-hello-in">
        <svg ref={art} viewBox="0 0 100 100" aria-hidden className="cc-hello-art">
          <defs dangerouslySetInnerHTML={{ __html: markDefs("cc-hello") }} />
          <mask id="cc-hello-m" maskUnits="userSpaceOnUse" x="-60" y="-60" width="220" height="220">
            <rect x="-60" y="-60" width="220" height="220" fill="#fff" />
            <rect data-k="hole" fill="#000" rx="12" />
          </mask>
          <g data-k="all" opacity="0">
            <g data-k="sq">
              <rect data-k="ys" fill="#000" opacity=".14" />
              <rect data-k="y1" fill="url(#cc-helloY)" />
              <rect data-k="y2" fill="url(#cc-helloH)" />
              <rect data-k="cs" fill="#000" opacity=".18" />
              <rect data-k="c1" fill="url(#cc-helloC)" />
              <rect data-k="c2" fill="url(#cc-helloH)" />
            </g>
            <rect data-k="idea" fill="var(--ink)" style={{ display: "none" }} />
            <rect data-k="ring" rx="8" fill="none" stroke="var(--ink)" strokeWidth="1.4" style={{ display: "none" }} />
            <g data-k="eo" style={{ display: "none" }}>
              <ellipse rx="2.9" />
              <ellipse rx="2.9" />
            </g>
            <g data-k="eh" fill="none" strokeWidth="2.8" strokeLinecap="round" style={{ display: "none" }}>
              <path />
              <path />
            </g>
          </g>
        </svg>
        <h1 className="cc-hello-title font-display">{known ? `Hi, ${known}.` : "Hi there."}</h1>
        <p className="cc-hello-copy">
          {greeted
            ? "Nice to meet you. I'll help turn your shoots into posts."
            : `Welcome to Creative Companion. I'm your companion. ${asking ? "What should I call you?" : "I'll help turn your shoots into posts."}`}
        </p>
        {asking && !greeted ? (
          <form className="cc-hello-form" onSubmit={submit} onPointerDown={(event) => event.stopPropagation()}>
            <input
              ref={input}
              className="cc-hello-input"
              name="name"
              maxLength={24}
              placeholder="Your name"
              autoComplete="given-name"
              aria-label="Your name"
              aria-invalid={error || undefined}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError(false);
              }}
              onKeyDown={(event) => event.stopPropagation()}
            />
            <div className="cc-hello-row">
              <button type="button" className="cc-hello-later" onClick={() => {
                askingRef.current = false;
                exitRef.current();
              }}>
                Not now
              </button>
              <button type="submit" className="cc-hello-start">
                Start
              </button>
            </div>
          </form>
        ) : (
          !greeted && <small className="cc-hello-hint">TAP ANYWHERE TO START</small>
        )}
      </div>
    </div>
  );
}
