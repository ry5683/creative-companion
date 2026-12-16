"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { SETUP_PATH, setupDone } from "@/lib/setup";
import { companionName, readLook } from "@/lib/look";
import { prefersReducedMotion } from "@/lib/companion/store";
import { LESS_FADE_MS } from "@/lib/access";
import { FIRST_SHOOT_KEY } from "@/lib/companion/firstShoot";
import { SAMPLE_KEY } from "@/lib/companion/tourSample";
import { isPublicPage } from "@/lib/publicPages";
import { newLookHere } from "@/lib/newHome";

/**
 * The tour: a walk through the app with your companion, like a short film.
 * Every page stands as a big screen in a soft world the color of the app;
 * he flies from one to the next, and you move on by tapping the real
 * buttons (your bar, "New shoot", "You" > "Settings"...). 51 steps; the
 * step count opens "Jump to a part", Skip goes to "Where things are".
 *
 * The film itself is a plain page, public/tour/index.html, with the page
 * pictures beside it (public/tour/img for light, img-dark for dark). This
 * component lays it over the app in a frame and passes it, in the address:
 * - the look the app is in right now (light or dark),
 * - your tab's and his colors, and his name,
 * - Less motion (then it fades instead of flying),
 * - the iPhone's safe-area insets (a frame gets none of its own).
 * The tour shows the app; it never changes a setting.
 *
 * The film tells the app two things (postMessage): "close" (the Close pill
 * at the end, or Escape there) fades the film away; "first-shoot" ("Make my
 * first shoot": he flies into "New shoot" and the page fills the screen)
 * opens the real New shoot underneath, with its first-shoot hints
 * (lib/companion/firstShoot.ts), and then the film fades away to reveal it.
 *
 * Someone new goes through the setup (/setup) first; finishing or skipping
 * it starts the tour. "Take the guided tour" in Help starts it any time.
 * Whether it was seen is kept in this browser only.
 */

const STORAGE_KEY = "cc-walkthrough";
/** Fired by "Take the guided tour" in Help, and by the setup when it's done. */
export const WALKTHROUGH_EVENT = "cc-walkthrough-start";
const FILM = "/tour/index.html";

/** Seen once: it doesn't start by itself again. */
export function seen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ finished: true }));
  } catch {
    // Private windows may refuse; it may just show again next visit.
  }
}

/** The iPhone's notch and home-bar insets, in px, measured with a throwaway probe. */
function safeInsets(): { top: number; bottom: number } {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insets = { top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0 };
  probe.remove();
  return insets;
}

/** The film's address, carrying the app's look as it is right now. */
function filmAddress(): string {
  const look = readLook();
  const root = document.documentElement;
  const insets = safeInsets();
  const params = new URLSearchParams({
    look: root.classList.contains("dark") ? "dark" : "light",
    // The colors on the page right now (your own, or Free spirit's of the moment).
    you: getComputedStyle(root).getPropertyValue("--you").trim() || look.you,
    comp: getComputedStyle(root).getPropertyValue("--comp").trim() || look.comp,
    sat: String(insets.top),
    sab: String(insets.bottom),
  });
  if (look.name.trim()) params.set("name", companionName(look));
  if (prefersReducedMotion()) params.set("less", "1");
  return `${FILM}?${params}`;
}

/** The old page-by-page tour made a sample shoot; one left behind (tab closed mid-tour) is deleted. */
function tidyOldSample(): void {
  try {
    const id = localStorage.getItem(SAMPLE_KEY);
    if (!id) return;
    void api(`/api/projects/sample?id=${encodeURIComponent(id)}`, { method: "DELETE" })
      .then(() => localStorage.removeItem(SAMPLE_KEY))
      .catch(() => undefined);
  } catch {
    // Nothing to tidy.
  }
}

/** Waits for the page address on the client, so pages around it still render ahead of time. */
export function Walkthrough() {
  return (
    <Suspense fallback={null}>
      <Tour />
    </Suspense>
  );
}

function Tour() {
  const router = useRouter();
  const path = usePathname();
  const pathRef = useRef(path);
  /** The film's address while it's open. */
  const [src, setSrc] = useState<string | null>(null);
  /** Shown once the film has loaded; cleared to fade it away. */
  const [on, setOn] = useState(false);
  /** "Make my first shoot": waiting for New shoot to open underneath before the film fades. */
  const [toNew, setToNew] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const before = useRef<Element | null>(null);

  useEffect(() => {
    pathRef.current = path;
  }, [path]);

  const start = useCallback(() => {
    markSeen();
    before.current = document.activeElement;
    setOn(false);
    setToNew(false);
    setSrc(filmAddress());
  }, []);

  /** Fades the film away, then takes it off the page. */
  const close = useCallback(() => {
    setOn(false);
    setTimeout(
      () => {
        setSrc(null);
        if (before.current instanceof HTMLElement) before.current.focus({ preventScroll: true });
      },
      prefersReducedMotion() ? LESS_FADE_MS : 520,
    );
  }, []);

  // First visit: the setup, then the tour (never on the public pages). Help starts it again any time.
  useEffect(() => {
    window.addEventListener(WALKTHROUGH_EVENT, start);
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!seen() && !isPublicPage(pathRef.current) && !newLookHere())
      timer = setTimeout(() => {
        if (!setupDone()) {
          if (pathRef.current !== SETUP_PATH) router.replace(SETUP_PATH);
        } else if (pathRef.current !== SETUP_PATH) start();
      }, 1200);
    else if (!isPublicPage(pathRef.current) && seen()) tidyOldSample();
    return () => {
      clearTimeout(timer);
      window.removeEventListener(WALKTHROUGH_EVENT, start);
    };
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What the film tells the app.
  useEffect(() => {
    if (!src) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      const what = (event.data as { type?: string; what?: string } | null)?.type === "cc-tour" ? event.data.what : null;
      if (what === "close") close();
      else if (what === "first-shoot") {
        try {
          localStorage.setItem(FIRST_SHOOT_KEY, "on");
        } catch {
          // The page still opens, just without the hints.
        }
        setToNew(true);
        if (pathRef.current === "/new") router.refresh();
        else router.push("/new");
      }
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [src, close, router]);

  // New shoot is open underneath: a moment to draw, then the film fades to show it.
  useEffect(() => {
    if (!toNew || path !== "/new") return;
    const timer = setTimeout(close, 450);
    return () => clearTimeout(timer);
  }, [toNew, path, close]);

  // The page under the film stays put while it's open.
  useEffect(() => {
    if (!src) return;
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = was;
    };
  }, [src]);

  if (!src) return null;
  // Its height, not top + bottom: Safari sizes a frame by height only. Never taller than the
  // screen you can see (the installed iPhone app can lay the page out ~60px below the glass).
  return createPortal(
    <iframe
      ref={frame}
      src={src}
      title="Tour of the app"
      data-on={on || undefined}
      onLoad={() => {
        setOn(true);
        frame.current?.focus();
      }}
      className={`cc-tour-film fixed inset-x-0 top-0 z-[200] h-[calc(100%-var(--cc-below-screen))] w-full border-0 bg-[var(--ground)] ${on ? "" : "pointer-events-none"}`}
    />,
    document.body,
  );
}
