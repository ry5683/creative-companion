"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PLATFORM_RULES } from "@/lib/platforms";
import { STORY_MAX_PHOTOS, destinationName, inAppSteps, phoneKind, storeLinks, type PostFormat } from "@/lib/postTo";
import {
  TARGET_NAMES,
  canShareFiles,
  copyNow,
  isTouchDevice,
  framedFiles,
  maxPhotosFor,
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
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The app the photographer may not have: the share sheet was closed without it, or they said so. */
  const [missing, setMissing] = useState<string | null>(null);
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

  const post = (target: ShareTarget, caption: string, as: PostFormat) => {
    if (prepared.state !== "ready") return;
    setProblem(null);
    setMissing(null);
    // Both start inside the tap, with nothing awaited between: the copy is synchronous.
    const copying = caption.trim() ? copyNow(caption) : Promise.resolve(true);
    const files = prepared.files.slice(0, as === "story" ? STORY_MAX_PHOTOS : maxPhotosFor(target));
    if (!prepared.shareable || files.length === 0) {
      void copying.then((copied) => setDone({ key: `${target}:${as}`, copied, shared: false }));
      return;
    }
    const sharing = navigator.share({ files });
    void copying.then((copied) => setDone({ key: `${target}:${as}`, copied, shared: false }));
    sharing
      .then(() => copying.then((copied) => setDone({ key: `${target}:${as}`, copied, shared: true })))
      .catch((error: Error) => {
        // Closed without picking: often because the app isn't on this phone, so offer to get it.
        if (error.name === "AbortError") {
          setMissing(`${target}:${as}`);
          return;
        }
        setProblem(
          error.name === "NotAllowedError"
            ? "Your phone wanted a second tap. Tap the button again."
            : "Sharing didn't work here. Press and hold each photo to save it, then post from the app.",
        );
      });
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
        return (
          <div key={`${target}:${as}`} className="space-y-1.5">
            <Button
              variant="primary"
              size="lg"
              className="min-h-12 w-full justify-center text-base"
              disabled={prepared.state !== "ready"}
              onClick={() => post(target, caption, as)}
            >
              <BrandMark brand={target} className="h-5 w-5" />
              {prepared.state === "loading" ? "Getting your photos ready…" : `Post to ${destinationName(destination)}`}
            </Button>
            {count > max && (
              <p className="text-xs text-stone-600">
                {as === "story" ? `A story takes ${max} photos at a time` : `${name} takes ${max} photos`}, so the first {max} go.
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
                  {done.shared ? `In ${name}, paste it and post.` : inAppSteps(destination)}
                </span>
              </p>
            )}
            {isDone && !done.copied && (
              <Button variant="quiet" onClick={() => void copyNow(caption).then((copied) => setDone({ ...done, copied }))}>
                Copy the caption
              </Button>
            )}
            {missing === id ? (
              <GetTheApp app={target} button={`Post to ${destinationName(destination)}`} />
            ) : (
              isDone && (
                <button
                  type="button"
                  className="inline-flex min-h-10 items-center text-sm text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                  onClick={() => setMissing(`${target}:${as}`)}
                >
                  {name} isn&apos;t on this phone?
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
                Or open {name} with just the words
              </a>
            )}
          </div>
        );
      })}
      {prepared.state === "ready" && !prepared.shareable && photos.length > 0 && (
        <p className="text-sm text-stone-600">
          This browser can&apos;t hand photos to apps. The button copies the caption; save the photos by pressing and holding each one.
        </p>
      )}
      {prepared.state === "failed" && <p className="text-sm text-red-700">Couldn&apos;t get the photos ready. Reload to try again.</p>}
      {problem && (
        <p className="cc-rise text-sm text-stone-700" role="status">
          {problem}
        </p>
      )}
      {prepared.state === "ready" && prepared.shareable && !done && targets[0] && (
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
 * For a phone without the app: its store page, then the same Post button
 * again once it is installed. The page stays as it was, so nothing is lost
 * on the trip to the store.
 */
function GetTheApp({ app, button }: { app: ShareTarget; button: string }) {
  const name = TARGET_NAMES[app];
  const [away, setAway] = useState(false);
  const links = storeLinks(app, phoneKind(navigator.userAgent, navigator.maxTouchPoints));
  useEffect(() => {
    if (!away) return;
    // Back from the store: the post button above is ready to go again.
    const onBack = () => {
      if (document.visibilityState === "visible") setAway(false);
    };
    document.addEventListener("visibilitychange", onBack);
    return () => document.removeEventListener("visibilitychange", onBack);
  }, [away]);
  return (
    <div className="cc-rise space-y-2 rounded-xl border border-stone-200 bg-surface p-3 text-sm text-stone-700" role="status">
      <p>
        Didn&apos;t see {name} in the list? It may not be on this phone yet. Get it, sign in, then come back here and tap <b>{button}</b>{" "}
        again. Your photos and words stay ready.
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
            {store === "App Store" ? `Get ${name} from the App Store` : `Get ${name} on Google Play`}
          </a>
        ))}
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
