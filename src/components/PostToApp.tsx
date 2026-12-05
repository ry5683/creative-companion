"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PLATFORM_RULES } from "@/lib/platforms";
import {
  IN_APP_STEPS,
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
import { CheckIcon } from "./icons";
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
  targets: { target: ShareTarget; caption: string }[];
  /** In posting order, each with where its crop sits. */
  photos: { url: string; focus?: PhotoFocus }[];
  /** Width over height to crop every photo to, or null to send them as they are. */
  ratio: number | null;
}) {
  const key = useMemo(() => JSON.stringify([photos, ratio]), [photos, ratio]);
  // Kept with the photos they were made from, so a change of crop shows "getting ready" again.
  const [made, setMade] = useState<{ key: string; value: Prepared } | null>(null);
  const [done, setDone] = useState<{ target: ShareTarget; copied: boolean; shared: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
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

  const post = (target: ShareTarget, caption: string) => {
    if (prepared.state !== "ready") return;
    setProblem(null);
    // Both start inside the tap, with nothing awaited between: the copy is synchronous.
    const copying = caption.trim() ? copyNow(caption) : Promise.resolve(true);
    const files = prepared.files.slice(0, maxPhotosFor(target));
    if (!prepared.shareable || files.length === 0) {
      void copying.then((copied) => setDone({ target, copied, shared: false }));
      return;
    }
    const sharing = navigator.share({ files });
    void copying.then((copied) => setDone({ target, copied, shared: false }));
    sharing
      .then(() => copying.then((copied) => setDone({ target, copied, shared: true })))
      .catch((error: Error) => {
        if (error.name === "AbortError") return;
        setProblem(
          error.name === "NotAllowedError"
            ? "Your phone wanted a second tap. Tap the button again."
            : "Sharing didn't work here. Press and hold each photo to save it, then post from the app.",
        );
      });
  };

  return (
    <div className="space-y-3">
      {targets.map(({ target, caption }) => {
        const name = TARGET_NAMES[target];
        const tooLong = target !== "tiktok" && [...caption.trim()].length > PLATFORM_RULES[target].limit;
        const max = maxPhotosFor(target);
        const count = prepared.state === "ready" ? prepared.files.length : photos.length;
        const words = wordsOnlyLink(target, caption);
        const isDone = done?.target === target;
        return (
          <div key={target} className="space-y-1.5">
            <Button
              variant="primary"
              size="lg"
              className="min-h-12 w-full justify-center text-base"
              disabled={prepared.state !== "ready"}
              onClick={() => post(target, caption)}
            >
              <BrandMark brand={target} className="h-5 w-5" />
              {prepared.state === "loading" ? "Getting your photos ready…" : `Post to ${name}`}
            </Button>
            {count > max && (
              <p className="text-xs text-stone-600">
                {name} takes {max} photos, so the first {max} go.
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
                  {done.copied ? "Caption copied. " : "Couldn't copy the caption, so copy it by hand. "}
                  {done.shared ? `In ${name}, paste it and post.` : IN_APP_STEPS[target]}
                </span>
              </p>
            )}
            {isDone && !done.copied && (
              <Button
                variant="quiet"
                onClick={() => void copyNow(caption).then((copied) => setDone({ ...done, copied }))}
              >
                Copy the caption
              </Button>
            )}
            {words && (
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
          This browser can&apos;t hand photos to apps. The button copies the caption; save the photos by pressing and holding
          each one.
        </p>
      )}
      {prepared.state === "failed" && <p className="text-sm text-red-700">Couldn&apos;t get the photos ready. Reload to try again.</p>}
      {problem && (
        <p className="cc-rise text-sm text-stone-700" role="status">
          {problem}
        </p>
      )}
      {prepared.state === "ready" && prepared.shareable && !done && (
        <p className="text-xs text-stone-500">{IN_APP_STEPS[targets[0]?.target ?? "instagram"]}</p>
      )}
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
