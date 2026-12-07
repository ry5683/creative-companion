"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PLATFORM_RULES } from "@/lib/platforms";
import { STORY_MAX_PHOTOS, destinationName, inAppSteps, phoneKind, storeLinks, type PostFormat } from "@/lib/postTo";
import {
  TARGET_NAMES,
  canShareFiles,
  copyNow,
  downloadFiles,
  framedFiles,
  handOffPost,
  isTouchDevice,
  maxPhotosFor,
  wordsOnlyLink,
  type HandOff,
  type ShareTarget,
} from "@/lib/shareToApp";
import type { PhotoFocus } from "@/lib/types";
import { BrandMark } from "./platformIcons";
import { CheckIcon, CopyIcon, DownloadIcon } from "./icons";
import { Button } from "./ui";

type Prepared = { state: "loading" } | { state: "ready"; files: File[] } | { state: "failed" };

/**
 * One tap from the finished post to the social app: "Post to Instagram"
 * copies the caption and opens the phone's share sheet with the photos,
 * cropped as previewed and in order. Picking the app is the only step
 * between; in the app the photographer pastes and posts. On a computer the
 * same tap saves the files and opens the platform's site (lib/shareToApp.ts,
 * handOffPost). The photos are prepared ahead, because Safari refuses a
 * share that waits on anything after the tap.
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
  const [done, setDone] = useState<{ key: string; copied: boolean; how: HandOff | "opening" } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The app the photographer may not have: they closed the share sheet, or said so. */
  const [missing, setMissing] = useState<string | null>(null);
  const phone = usePhoneShare();

  const prepared: Prepared =
    photos.length === 0 ? { state: "ready", files: [] } : made?.key === key ? made.value : { state: "loading" };

  useEffect(() => {
    const [list, frameRatio] = JSON.parse(key) as [{ url: string; focus?: PhotoFocus }[], number | null];
    if (list.length === 0) return;
    let cancelled = false;
    framedFiles(list, frameRatio)
      .then((files) => !cancelled && setMade({ key, value: { state: "ready", files } }))
      .catch(() => !cancelled && setMade({ key, value: { state: "failed" } }));
    return () => {
      cancelled = true;
    };
  }, [key]);

  /** The "Post to" tap: caption to the clipboard, media to the share sheet (or downloads and the site, on a computer). */
  const post = (target: ShareTarget, caption: string, as: PostFormat) => {
    if (prepared.state !== "ready") return;
    const id = `${target}:${as}`;
    setProblem(null);
    setMissing(null);
    const files = prepared.files.slice(0, as === "story" ? STORY_MAX_PHOTOS : maxPhotosFor(target));
    const { copied, done: finished } = handOffPost({ target, files, text: caption });
    void copied.then((ok) => setDone({ key: id, copied: ok, how: "opening" }));
    finished
      .then((how) => {
        void copied.then((ok) => setDone({ key: id, copied: ok, how }));
        if (how === "canceled") setMissing(id);
      })
      .catch(() => setProblem("Your phone wanted a second tap. Tap the button again."));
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
        const filesForTarget = prepared.state === "ready" ? prepared.files.slice(0, max) : [];
        const what = filesForTarget.length === 1 ? "the file" : `the ${filesForTarget.length} files`;
        return (
          <div key={id} className="space-y-1.5">
            <Button
              variant="primary"
              size="lg"
              className="min-h-12 w-full justify-center text-base"
              disabled={prepared.state !== "ready"}
              onClick={() => post(target, caption, as)}
            >
              <BrandMark brand={target} className="h-5 w-5" />
              {prepared.state === "loading" ? "Getting your media ready…" : `Post to ${destinationName(destination)}`}
            </Button>
            {/* On a computer the Post button already saves the files; on a phone, saving them is the way around the share sheet. */}
            {phone && filesForTarget.length > 0 && (
              <Button variant="quiet" size="sm" onClick={() => void downloadFiles(filesForTarget)}>
                <DownloadIcon /> Save media ({filesForTarget.length})
              </Button>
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
            {isDone && done.how !== "opening" && (
              <p className="cc-rise flex items-start gap-1.5 text-sm text-stone-700" role="status">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--comp-strong)]" />
                <span>
                  {done.copied
                    ? as === "story"
                      ? "Words copied. "
                      : "Caption copied. "
                    : "Couldn't copy the caption, so copy it by hand. "}
                  {done.how === "shared"
                    ? `In ${name}, paste it and post.`
                    : done.how === "canceled"
                      ? `The share sheet closed. Tap Post to ${destinationName(destination)} again and pick ${name}.`
                      : filesForTarget.length === 0
                        ? `Paste it in ${name} and post.`
                        : phone
                          ? `Saved ${what} to your phone. Open ${name}, add ${filesForTarget.length === 1 ? "it" : "them"}, paste and post.`
                          : `Saved ${what} to your downloads and opened ${name}. Add ${filesForTarget.length === 1 ? "it" : "them"} there, paste and post.`}
                </span>
              </p>
            )}
            {isDone && !done.copied && (
              <Button variant="quiet" onClick={() => void copyNow(caption).then((copied) => setDone({ ...done, copied }))}>
                Copy the caption
              </Button>
            )}
            {phone &&
              (missing === id ? (
                <GetTheApp app={target} button={`Post to ${destinationName(destination)}`} onRetry={() => post(target, caption, as)} />
              ) : (
                isDone && (
                  <button
                    type="button"
                    className="inline-flex min-h-10 items-center text-sm text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
                    onClick={() => setMissing(id)}
                  >
                    {name} isn&apos;t in the list?
                  </button>
                )
              ))}
            {phone && words && as === "post" && (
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
          {phone
            ? inAppSteps({ app: targets[0].target, as: targets[0].as ?? "post" })
            : `The caption is copied, the media saves to your downloads, and ${TARGET_NAMES[targets[0].target]} opens in a new tab.`}
        </p>
      )}
    </div>
  );
}

/**
 * For a phone without the app (it isn't in the share sheet): its store
 * page, then a one-tap Retry once it is installed. The page stays as it
 * was, so nothing is lost.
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
        {name} only shows in the share sheet once it&apos;s installed and signed in. Get it from the store below, then tap{" "}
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
