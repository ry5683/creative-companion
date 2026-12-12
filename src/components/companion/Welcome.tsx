"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { eyeColorFor } from "@/lib/companion/face";
import { REST_X, THICK } from "@/lib/companion/glass";
import {
  BELL_MS,
  CROWD_COLORS,
  DRIFT,
  FLIGHT,
  RUSH,
  bellAt,
  depthBlur,
  flyStep,
  planArrival,
  planCrowd,
  planFlight,
  type Body,
  type Waypoint,
} from "@/lib/companion/intro";
import { announceWelcome, prefersReducedMotion, readProfileName, saveProfileName, shownMode } from "@/lib/companion/store";

/**
 * The welcome the first time the app opens (and after two weeks away): "Out of the crowd". He is
 * one of many companions drifting in a deep, soft-focus field, notices you,
 * flies to the front and says hello (asking your name the first time). Then
 * he flies off into the app, or into the bar in Calm and Quiet.
 */

const SEEN_KEY = "cc-welcomed";
/** When this browser last opened the app (ms), so a returning visit can skip the welcome. */
const LAST_OPEN_KEY = "cc-last-open";
/** Away this long and the welcome plays again, as a welcome back. */
const AWAY_MS = 14 * 24 * 60 * 60 * 1000;
const f = (n: number) => n.toFixed(1);

/**
 * The welcome plays the first time the app opens in this browser, and again
 * only after two weeks away. A busy photographer opening the app to check a
 * post shouldn't wait through it every time. Never twice in one visit.
 */
function shouldWelcome(): boolean {
  try {
    if (window.sessionStorage.getItem(SEEN_KEY) === "1") return false;
    const last = Number(window.localStorage.getItem(LAST_OPEN_KEY));
    return !Number.isFinite(last) || last <= 0 || Date.now() - last > AWAY_MS;
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    window.sessionStorage.setItem(SEEN_KEY, "1");
    window.localStorage.setItem(LAST_OPEN_KEY, String(Date.now()));
  } catch {
    // Storage off: shouldWelcome already said no, so it doesn't loop.
  }
}

/**
 * The welcome when the app opens (lib/companion/intro.ts has the numbers):
 * other people's companions drift by, soft with distance. He is one of them,
 * somewhere different every time, at any distance. He notices you (eyes wide,
 * a bell swing and a "!", like his surprised look in the app), turns happy,
 * flies freely to the front and lands. Your tab glides out from behind him
 * (he stays in front) and "Hi, <name>." appears. Tap or press a key to skip:
 * he hurries home, smoothly. Then the pair flies into the voice bar (Calm and
 * Quiet), or splits off into the app from where it is (Lively).
 * The first time, it asks what to call you.
 *
 * With less motion it's a still version: the crowd, the pair resting together
 * and "Hi, <name>." fade in, stay a moment and fade away. Nothing flies.
 */
export function Welcome() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const welcome = shouldWelcome();
    // Every open counts as "last open", so two weeks away is measured from the last visit.
    markSeen();
    if (!welcome) return;
    // Shown from the browser only, after the first paint, so the server render never includes it.
    const frame = requestAnimationFrame(() => setShow(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  // On the body: the top bar's blur would otherwise hold a fixed screen inside it.
  return show ? createPortal(<WelcomeScreen still={prefersReducedMotion()} onDone={() => setShow(false)} />, document.body) : null;
}

/** Still welcome: how long it stays. */
const STILL_STAY_MS = 2600;
/** After landing: when your tab comes out, how long it glides, and when the welcome leaves by itself. */
const TAB_AFTER_MS = 650;
const TAB_GLIDE_MS = 950;
const LEAVE_AFTER_MS = 3600;

const EYES = `<svg class="cc-hello-eyes" viewBox="0 0 100 100" aria-hidden="true"><g data-eyes="open"><ellipse cx="35.65" cy="41.6" rx="5.5" ry="7.6"/><ellipse cx="64.35" cy="41.6" rx="5.5" ry="7.6"/></g><g data-eyes="wide"><ellipse cx="35.65" cy="39.5" rx="7.2" ry="10.4"/><ellipse cx="64.35" cy="39.5" rx="7.2" ry="10.4"/></g><g data-eyes="happy" fill="none" stroke-width="5.4" stroke-linecap="round"><path d="M27.65 44.6q8 -11 16 0"/><path d="M56.35 44.6q8 -11 16 0"/></g></svg>`;

/**
 * A glass tab in real CSS 3D (the same slab as glass.ts draws: slices behind
 * a lit front, the app's 340px-per-44px perspective, resting at REST_X).
 */
function glassTab(kind: "comp" | "you" | "crowd", size: number, slices: number, eyes: boolean) {
  const wrap = document.createElement("div");
  wrap.className = "cc-hello-tab";
  wrap.dataset.kind = kind;
  wrap.style.width = wrap.style.height = `${size}px`;
  wrap.style.perspective = `${(340 * size) / 44}px`;
  const depth = size * THICK;
  const layers = Array.from({ length: slices }, (_, k) => `<i class="cc-hello-slice" style="transform:translateZ(${(-depth / 2 + (k * depth) / slices).toFixed(1)}px)"></i>`).join("");
  wrap.innerHTML = `<div class="cc-hello-chip" style="transform:rotateX(${REST_X}deg)">${layers}<i class="cc-hello-front" style="transform:translateZ(${(depth / 2).toFixed(1)}px)">${eyes ? EYES : ""}</i></div>`;
  return { wrap, chip: wrap.firstElementChild as HTMLElement };
}

const clampTo = (v: number, m: number) => Math.max(-m, Math.min(m, v));

function WelcomeScreen({ onDone, still }: { onDone: () => void; still: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const crowdRef = useRef<HTMLDivElement>(null);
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
    const box = art.current;
    const el = root.current;
    const field = crowdRef.current;
    if (!box || !el || !field) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    const W = innerWidth;
    const H = innerHeight;
    const A = box.getBoundingClientRect();
    const size = A.width * 0.52;

    // Him and your tab, at their resting spots in the 100-box (the mark's spacing: lively.ts handOff reads this box).
    const you = glassTab("you", size, 8, false);
    const him = glassTab("comp", size, 8, true);
    you.wrap.classList.add("cc-hello-you");
    him.wrap.classList.add("cc-hello-him");
    him.chip.querySelector("svg")?.setAttribute("style", `--eyes:${eyeColorFor(getComputedStyle(el).getPropertyValue("--comp"))}`);
    const bang = document.createElement("b");
    bang.className = "cc-hello-bang";
    bang.textContent = "!";
    bang.style.fontSize = `${f(size * 0.5)}px`;
    bang.setAttribute("aria-hidden", "true");
    him.wrap.appendChild(bang);
    const halo = document.createElement("div");
    halo.className = "cc-hello-halo";
    box.append(halo, you.wrap, him.wrap);

    // The crowd: other people's companions in a deep field, fully solid, soft only with distance.
    const world = document.createElement("div");
    world.className = "cc-hello-world";
    field.appendChild(world);
    const crowd = planCrowd(Math.random, W, H, W < 700 ? 34 : 46).map((c) => {
      const t = glassTab("crowd", size * c.size, 4, true);
      const [light, deep] = CROWD_COLORS[c.color];
      t.wrap.style.setProperty("--f1", light);
      t.wrap.style.setProperty("--f2", deep);
      t.wrap.style.left = `${c.x.toFixed(0)}px`;
      t.wrap.style.top = `${c.y.toFixed(0)}px`;
      t.wrap.style.transform = `translateZ(${c.z.toFixed(0)}px)`;
      t.wrap.style.filter = `blur(${depthBlur(c.z).toFixed(1)}px)`;
      world.appendChild(t.wrap);
      if (!still) {
        t.wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: c.delay, fill: "backwards" });
        t.wrap.animate([{ translate: "0 0" }, { translate: `${c.drift.x.toFixed(0)}px ${c.drift.y.toFixed(0)}px` }], { duration: c.period, direction: "alternate", iterations: Infinity, easing: "ease-in-out" });
        t.chip.animate([{ transform: `rotateX(${REST_X}deg) rotateY(${c.turn.toFixed(0)}deg)` }, { transform: `rotateX(${(REST_X - c.turn / 6).toFixed(1)}deg) rotateY(${(-c.turn).toFixed(0)}deg)` }], { duration: c.period * 0.55, direction: "alternate", iterations: Infinity, easing: "ease-in-out" });
      }
      return { ...c, wrap: t.wrap };
    });
    if (!still) world.animate([{ transform: "translateZ(0)" }, { transform: "translateZ(260px)" }], { duration: 7000, easing: "cubic-bezier(.3,0,.3,1)", fill: "forwards" });

    const now = () => performance.now();
    let landedAt: number | null = null;
    let settled = false;
    let exitAt: number | null = null;
    let flown = false;
    let raf = 0;

    const setFace = (face: "" | "wide" | "happy") => {
      if (face) him.chip.dataset.face = face;
      else delete him.chip.dataset.face;
    };
    const landedLook = () => {
      setFace("happy");
      halo.dataset.on = "";
      field.dataset.landed = "";
      setText(true);
    };

    const flyHome = () => {
      flown = true;
      if (still) {
        // Less motion: nothing flies; the welcome fades away and the mark is already in the bar.
        setGone(true);
        later(400, onDone);
        return;
      }
      if (shownMode() === "lively") {
        // Lively: the pair carries on from right here, flying off into the app.
        announceWelcome({ phase: "handoff", rect: box.getBoundingClientRect() });
        box.style.visibility = "hidden";
        setHanded(true);
        later(60, () => setGone(true));
        later(900, onDone);
        return;
      }
      const home = document.querySelector("[data-companion-home]");
      const a = box.getBoundingClientRect();
      if (home) {
        const b = home.getBoundingClientRect();
        box.style.transition = "transform .7s cubic-bezier(.6,0,.2,1)";
        box.style.transform = `translate(${f(b.left - a.left)}px,${f(b.top - a.top)}px) scale(${(b.width / a.width).toFixed(4)})`;
      }
      later(home ? 450 : 0, () => setGone(true));
      later(home ? 1200 : 750, onDone);
    };

    const exit = () => {
      if (exitAt != null) return;
      exitAt = now();
      setText(true);
      setLeaving(true);
      if (landedAt == null && !still) {
        // Skipped mid-flight: he hurries straight home (smoothly), and your tab follows him out.
        rush = true;
        face = true;
        bell = -1;
        setFace("happy");
        route.length = 0;
        route.push({ x: 0, y: 0, z: 0, home: true });
        flying = true;
      }
    };
    exitRef.current = exit;

    const tabOut = (fast: boolean) => {
      you.wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: "forwards" });
      const glide = you.wrap.animate(
        [
          { translate: `${f(size * 0.64)}px ${f(-size * 0.64)}px`, scale: "0.82" },
          { translate: "0 0", scale: "1" },
        ],
        { duration: fast ? 500 : TAB_GLIDE_MS, easing: "cubic-bezier(.25,1.2,.45,1)", fill: "forwards" },
      );
      glide.onfinish = () => {
        settled = true;
      };
    };

    // Where he starts and where he notices you: anywhere on screen, any distance (intro.ts).
    const base = { x: A.left + A.width * 0.665 - W / 2, y: A.top + A.width * 0.335 - H / 2 };
    const plan = planArrival(Math.random, W, H, base);
    const body: Body = still ? { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 } : plan.body;
    const route: Waypoint[] = still ? [] : [plan.drift];
    let flying = !still;
    let face = still;
    let rush = false;
    let bell = -1;
    let rx = REST_X;
    let ry = 0;
    let last = now();
    const born = last;

    const land = () => {
      landedAt = now();
      him.wrap.animate([{ scale: "1 1" }, { scale: "1.08 .9" }, { scale: "1 1" }], { duration: 420 });
      landedLook();
      later(rush ? 0 : TAB_AFTER_MS, () => tabOut(rush));
    };

    const spotted = () => {
      // His surprised look from the app: own eyes wide, a bell swing, a "!" in your tab's color.
      setFace("wide");
      bell = now();
      bang.animate(
        [
          { opacity: 0, scale: 0.3 },
          { opacity: 1, scale: 1.1, offset: 0.25 },
          { opacity: 1, scale: 1, offset: 0.8 },
          { opacity: 0, scale: 1 },
        ],
        { duration: 1000, easing: "ease-out" },
      );
      later(1000, () => {
        if (rush) return;
        setFace("happy");
        bell = -1;
      });
      later(1600, () => {
        if (rush) return;
        setFace("");
        route.push(...planFlight(Math.random, W, H, body.z));
        flying = true;
        // The crowd softens a little more behind him as he leaves it.
        for (const c of crowd) c.wrap.animate([{ filter: c.wrap.style.filter }, { filter: `blur(${(depthBlur(c.z) + 1.6).toFixed(1)}px)` }], { duration: 1800, delay: 200, fill: "forwards" });
      });
    };

    if (still) {
      landedAt = born;
      settled = true;
      you.wrap.style.opacity = "1";
      landedLook();
    } else {
      him.wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 300, fill: "backwards" });
      later(plan.noticeAt, () => {
        if (rush) return;
        face = true;
        route.length = 0;
        route.push({ x: body.x + body.vx * 0.3, y: body.y + body.vy * 0.3, z: body.z + body.vz * 0.3, stop: true });
      });
    }

    const tick = () => {
      const t = now();
      const dt = Math.min(0.04, (t - last) / 1000);
      last = t;
      if (flying && route.length) {
        const hit = flyStep(body, route, dt, rush ? RUSH : face ? FLIGHT : DRIFT);
        if (hit) {
          flying = route.length > 0;
          if (hit.home) land();
          else if (hit.stop && !rush) spotted();
        }
      }
      // Tilt from motion around the resting angle; idle sway only while he's one of the crowd.
      const idle = (t - born) / 1000;
      const sway = face ? 0 : 1;
      const resting = landedAt != null || (!flying && face);
      const toY = resting ? 0 : clampTo(body.vx * 0.06, 26) + clampTo(body.vz * 0.003, 8) + sway * Math.sin(idle * 1.6) * 22;
      const toX = resting ? REST_X : REST_X + clampTo(-body.vy * 0.05, 14) + sway * Math.sin(idle * 1.1 + 1) * 5;
      ry += (toY - ry) * Math.min(1, dt * 5);
      rx += (toX - rx) * Math.min(1, dt * 5);
      const rz = (landedAt == null ? clampTo(body.vx * 0.008, 6) : 0) + (bell >= 0 ? bellAt((t - bell) / BELL_MS) : 0);
      him.wrap.style.transform = `translate3d(${f(body.x)}px,${f(body.y)}px,${body.z.toFixed(0)}px)`;
      him.wrap.style.filter = `blur(${depthBlur(body.z, false).toFixed(2)}px)`;
      him.chip.style.transform = `rotateX(${f(rx)}deg) rotateY(${f(ry)}deg) rotateZ(${f(rz)}deg)`;

      if (landedAt != null && !still && exitAt == null && !askingRef.current && t - landedAt > LEAVE_AFTER_MS) exit();
      if (exitAt != null && settled && !flown && (shownMode() !== "lively" || t - exitAt > 280)) flyHome();
      if (!flown || t - exitAt! < 1000) raf = requestAnimationFrame(tick);
    };
    announceWelcome({ phase: "start" });
    raf = requestAnimationFrame(tick);

    const skip = () => {
      if (askingRef.current || now() - born < 500) return;
      exit();
    };
    el.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    if (still && !askingRef.current) later(STILL_STAY_MS, exit);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      el.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
      world.remove();
      box.replaceChildren();
    };
  }, [onDone, still]);

  // The name box gets focus once the words are in.
  useEffect(() => {
    if (text && asking && !greeted) input.current?.focus();
  }, [text, asking, greeted]);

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
      <div ref={crowdRef} className="cc-hello-crowd" aria-hidden />
      <div className="cc-hello-in">
        <div ref={art} className="cc-hello-art" aria-hidden />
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
