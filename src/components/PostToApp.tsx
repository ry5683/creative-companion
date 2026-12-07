"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { PLATFORM_RULES } from "@/lib/platforms";
import { STORY_MAX_PHOTOS, destinationName, inAppSteps, nativeOpenUrl, phoneKind, primaryStoreLink, storeLinks, type PostFormat } from "@/lib/postTo";
import {
  TARGET_NAMES,
  canShareFiles,
  copyNow,
  isTouchDevice,
  framedFiles,
  maxPhotosFor,
  openNativeAppWithFallback,
  wordsOnlyLink,
  type ShareTarget,
} from "@/lib/shareToApp";
import type { PhotoFocus } from "@/lib/types";
import { BrandMark } from "./platformIcons";
import { CheckIcon, CopyIcon } from "./icons";
import { Button } from "./ui";

type Prepared = { state: "loading" } | { state: "ready"; files: File[]; shareable: boolean } | { state: "failed" };

/**
 * One tap from the finished post to the social app: the caption is copied
 * and the photos, cropped as previewed and in order, open in the phone's
 * share sheet. Picking the app is the only step between; in the app the
 * photographer pastes and posts. The photos are prepared ahead, because
 * Safari refuses a share that waits on anything after the tap.
 */
export function PostToApp({
  targets,
  photos,
  ratio,
}: {
  /** One button per target. `as: "story"` sends the photos to the app's story instead of its feed. */
  targets: { target: ShareTarget; caption: string; as?: PostFormat }[];
  /** In posting order, each with where its crop sits. */
  photos: { url: string; focus?: PhotoFocus }[];
  /** Width over height to crop every photo to, or null to send them as they are. */
  ratio: number | null;
}) {
  const key = useMemo(() => JSON.stringify([photos, ratio]), [photos, ratio]);
  // Kept with the photos they were made from, so a change of crop shows "getting ready" again.
  const [made, setMade] = useState<{ key: string; value: Prepared } | null>(null);
  const [done, setDone] = useState<{
    key: string;
    copied: boolean;
    shared: boolean;
    openedApp: boolean;
  } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The app the photographer may not have: native deep link timed out, share sheet cancelled, or they said so. */
  const [missing, setMissing] = useState<string | null>(null);
  const cancelFallback = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelFallback.current?.(), []);

  const prepared: Prepared =
    photos.length === 0 ? { state: "ready", files: [], shareable: false } : made?.key === key ? made.value : { state: "loading" };

  useEffect(() => {
    const [list, frameRatio] = JSON.parse(key) as [{ url: string; focus?: PhotoFocus }[], number | null];
    if (list.length === 0) return;
    let cancelled = false;
    framedFiles(list, frameRatio)
      .then((files) => {
        if (cancelled) return;
        const shareable = typeof navigator.canShare === "function" && navigator.canShare({ files });
        setMade({ key, value: { state: "ready", files, shareable } });
      })
      .catch(() => {
        if (!cancelled) setMade({ key, value: { state: "failed" } });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  /**
   * Primary action: copies the caption, attempts to open the native social
   * app via deep link, and automatically falls back to the App Store / Play
   * Store if the app doesn't open so the user can install it and retry.
   */
  const post = (target: ShareTarget, caption: string, as: PostFormat) => {
    if (prepared.state !== "ready") return;
    const id = `${target}:${as}`;
    setProblem(null);
    setMissing(null);
    setOpeningId(id);
    cancelFallback.current?.();
    const copying = caption.trim() ? copyNow(caption) : Promise.resolve(true);
    const nativeUrl = nativeOpenUrl({ app: target, as }, caption);
    const store = primaryStoreLink(target, navigator.userAgent, navigator.maxTouchPoints);
    cancelFallback.current = openNativeAppWithFallback({
      nativeUrl,
      storeUrl: store.url,
      onOpened: () => {
        setOpeningId(null);
        void copying.then((copied) => setDone({ key: id, copied, shared: false, openedApp: true }));
      },
      onMissing: () => {
        setOpeningId(null);
        setMissing(id);
        void copying.then((copied) => setDone({ key: id, copied, shared: false, openedApp: false }));
      },
    });
  };

  /** Secondary share-sheet handoff when the browser can hand cropped files directly to OS share sheet. */
  const shareFiles = (target: ShareTarget, caption: string, as: PostFormat) => {
    if (prepared.state !== "ready") return;
    const id = `${target}:${as}`;
    setProblem(null);
    setMissing(null);
    const copying = caption.trim() ? copyNow(caption) : Promise.resolve(true);
    const files = prepared.files.slice(0, as === "story" ? STORY_MAX_PHOTOS : maxPhotosFor(target));
    if (!prepared.shareable || files.length === 0) {
      void copying.then((copied) => setDone({ key: id, copied, shared: false, openedApp: false }));
      return;
    }
    const sharing = navigator.share({ files });
    void copying.then((copied) => setDone({ key: id, copied, shared: false, openedApp: false }));
    sharing
      .then(() => copying.then((copied) => setDone({ key: id, copied, shared: true, openedApp: true })))
      .catch((error: Error) => {
        if (error.name === "AbortError") {
          setMissing(id);
          return;
        }
        setProblem(
          error.name === "NotAllowedError"
            ? "Your phone wanted a second tap. Tap the button again."
            : "Sharing didn't work here. Save each file first, then post from the app.",
        );
      });
  };

  const downloadMedia = (files: File[]) => {
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  };

  return (
    <div className="space-y-3">
      {targets.map(({ target, caption, as = "post" }) => {
        const name = TARGET_NAMES[target];
        const destination = { app: target, as };
        // A story has no caption box, so its words never run too long.
        const tooLong = as === "post" && target !== "tiktok" && [...caption.trim()].length > PLATFORM_RULES[target].limit;
        const max = as === "story" ? STORY_MAX_PHOTOS : maxPhotosFor(target);
        const count = prepared.state === "ready" ? prepared.files.length : photos.length;
        const words = wordsOnlyLink(target, caption);
        const id = `${target}:${as}`;
        const isDone = done?.key === id;
        const isOpening = openingId === id;
        const filesForTarget = prepared.state === "ready" ? prepared.files.slice(0, max) : [];
        return (
          <div key={id} className="space-y-1.5">
            <Button
              variant="primary"
              size="lg"
              className="min-h-12 w-full justify-center text-base"
              disabled={prepared.state !== "ready" || isOpening}
              onClick={() => post(target, caption, as)}
            >
              <BrandMark brand={target} className="h-5 w-5" />
              {prepared.state === "loading"
                ? "Getting your media ready…"
                : isOpening
                  ? `Opening ${name}…`
                  : `Post to ${destinationName(destination)}`}
            </Button>
            {prepared.state === "ready" && filesForTarget.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {prepared.shareable && (
                  <Button variant="secondary" size="sm" onClick={() => shareFiles(target, caption, as)}>
                    Share media via Share Sheet
                  </Button>
                )}
                <Button variant="quiet" size="sm" onClick={() => downloadMedia(filesForTarget)}>
                  Save media ({filesForTarget.length})
                </Button>
              </div>
            )}
            {count > max && (
              <p className="text-xs text-stone-600">
                {as === "story" ? `A story takes ${max} items at a time` : `${name} takes ${max} items`}, so the first {max} go.
              </p>
            )}
            {tooLong && (
              <p className="text-xs text-amber-800">
                The caption is longer than {name} allows. Give {name} its own words in the editor first.
              </p>
            )}
            {isDone && (
              <p className="cc-rise flex items-start gap-1.5 text-sm text-stone-700" role="status">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--comp-strong)]" />
                <span>
                  {done.copied
                    ? as === "story"
                      ? "Words copied. "
                      : "Caption copied. "
                    : "Couldn't copy the caption, so copy it by hand. "}
                  {done.shared
                    ? `In ${name}, paste it and post.`
                    : done.openedApp
                      ? `Opened ${name} with your caption copied—paste and attach your media.`
                      : inAppSteps(destination)}
                </span>
              </p>
            )}
            {isDone && !done.copied && (
              <Button variant="quiet" onClick={() => void copyNow(caption).then((copied) => setDone({ ...done, copied }))}>
                Copy the caption
              </Button>
            )}
            {missing === id ? (
              <GetTheApp
                app={target}
                button={`Post to ${destinationName(destination)}`}
                onRetry={() => post(target, caption, as)}
              />
            ) : (
              isDone && (
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center text-sm text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                  onClick={() => setMissing(id)}
                >
                  {name} isn&apos;t installed?
                </button>
              )
            )}
            {words && as === "post" && (
              <a
                className="inline-flex min-h-10 items-center text-sm font-medium text-[var(--comp-strong)] hover:underline"
                href={words}
                target="_blank"
                rel="noopener noreferrer"
              >
                Or open {name} on the web
              </a>
            )}
          </div>
        );
      })}
      {prepared.state === "failed" && <p className="text-sm text-red-700">Couldn&apos;t get the media ready. Reload to try again.</p>}
      {problem && (
        <p className="cc-rise text-sm text-stone-700" role="status">
          {problem}
        </p>
      )}
      {prepared.state === "ready" && !done && targets[0] && (
        <p className="text-xs text-stone-500">
          {inAppSteps({
            app: targets[0].target,
            as: targets[0].as ?? "post",
          })}
        </p>
      )}
    </div>
  );
}

/**
 * For a device without the app: opens its store page automatically, then offers
 * a one-tap Retry once it is installed. The page stays as it was, so nothing is lost.
 */
function GetTheApp({ app, button, onRetry }: { app: ShareTarget; button: string; onRetry: () => void }) {
  const name = TARGET_NAMES[app];
  const [away, setAway] = useState(false);
  const links = storeLinks(app, phoneKind(navigator.userAgent, navigator.maxTouchPoints));
  useEffect(() => {
    if (!away) return;
    // Back from the store: ready to retry right away.
    const onBack = () => {
      if (document.visibilityState === "visible") setAway(false);
    };
    document.addEventListener("visibilitychange", onBack);
    return () => document.removeEventListener("visibilitychange", onBack);
  }, [away]);
  return (
    <div className="cc-rise space-y-2.5 rounded-xl border border-stone-200 bg-surface p-3 text-sm text-stone-700" role="status">
      <p>
        {name} didn&apos;t open—it may not be installed on this device. Install it from the store below, sign in, and tap{" "}
        <b>Retry post</b>. Your media and caption stay ready.
      </p>
      <div className="flex flex-wrap gap-2">
        {links.map(({ store, url }) => (
          <a
            key={store}
            className="cc-b inline-flex min-h-11 items-center gap-2"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setAway(true)}
          >
            <BrandMark brand={app} className="h-4 w-4" />{" "}
            {store === "App Store" ? `Open ${name} in App Store` : `Get ${name} on Google Play`}
          </a>
        ))}
        <Button variant="primary" onClick={onRetry}>
          Retry {button}
        </Button>
      </div>
    </div>
  );
}

/** One tap to copy a caption, with "Copied" after. Works on any screen, phone or computer. */
export function CopyCaption({ text, label = "Copy the caption" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  if (!text.trim()) return null;
  return (
    <div className="space-y-1">
      <Button variant="quiet" onClick={() => void copyNow(text).then((ok) => setState(ok ? "copied" : "failed"))}>
        {state === "copied" ? <CheckIcon className="h-4 w-4" /> : <CopyIcon />} {state === "copied" ? "Copied" : label}
      </Button>
      {state === "failed" && <p className="text-sm text-stone-700">Couldn&apos;t copy here. Press and hold the words, then choose Copy.</p>}
    </div>
  );
}

let phoneShare: boolean | null = null;
const noSubscribe = () => () => undefined;

/** True on a phone or tablet that can hand photos to apps. False on the server, so the first render matches. */
export function usePhoneShare(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => (phoneShare ??= isTouchDevice() && canShareFiles()),
    () => false,
  );
}
