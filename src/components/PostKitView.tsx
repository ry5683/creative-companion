"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { parseKit, readKitParams, type PostKit } from "@/lib/kit";
import { PLATFORM_RULES, cleanPlatforms } from "@/lib/platforms";
import type { Project } from "@/lib/types";
import { CompanionLine } from "./brand";
import { CopyIcon } from "./icons";
import { Button } from "./ui";

type Loaded = { state: "loading" } | { state: "ready"; kit: PostKit } | { state: "expired" } | { state: "broken" };

/** Loads a kit: from its expiring link when hosted, or straight from the shoot locally. */
async function loadKit(k: string | null, t: string | null, project: string | null, storageUrl: string): Promise<Loaded> {
  if (project) {
    const [{ project: p }, { settings }] = await Promise.all([
      api<{ project: Project }>(`/api/projects/${encodeURIComponent(project)}`),
      api<{ settings: { platforms?: unknown } }>("/api/settings"),
    ]);
    if (!p.carousel) return { state: "broken" };
    const photos = p.carousel.slides
      .filter((s) => s.photoId && p.photos.some((photo) => photo.id === s.photoId))
      .map((s) => `/api/projects/${p.id}/photos/${s.photoId}`);
    const kit: PostKit = {
      v: 1,
      name: p.name,
      caption: p.carousel.postCaption,
      platforms: cleanPlatforms(settings.platforms),
      photos,
      expiresAt: "",
    };
    return { state: "ready", kit };
  }
  const where = readKitParams(k, t);
  if (!where || !storageUrl) return { state: "broken" };
  const response = await fetch(
    `${storageUrl}/storage/v1/object/sign/kits/${where.path}?token=${encodeURIComponent(where.token)}`,
    { cache: "no-store" },
  );
  if (!response.ok) return { state: response.status === 400 || response.status === 403 ? "expired" : "broken" };
  const kit = parseKit(await response.json(), storageUrl);
  if (!kit) return { state: "broken" };
  if (Date.parse(kit.expiresAt) < Date.now()) return { state: "expired" };
  return { state: "ready", kit };
}

/** Fetches the photos ahead of time: sharing must start straight from the tap, with no waiting. */
async function loadFiles(urls: string[]): Promise<File[]> {
  return Promise.all(
    urls.map(async (url, index) => {
      const blob = await (await fetch(url)).blob();
      const type = blob.type || "image/jpeg";
      const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
      return new File([blob], `photo-${index + 1}.${ext}`, { type });
    }),
  );
}

/**
 * The post kit on the phone: the post's photos in order and its caption,
 * with one button that copies the caption and opens the phone's share
 * sheet with the photos. Instagram and most apps drop text passed in, so
 * the caption travels on the clipboard and is pasted in the app.
 */
export function PostKitView({ k, t, project, storageUrl }: { k: string | null; t: string | null; project: string | null; storageUrl: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [files, setFiles] = useState<File[] | null>(null);
  const [shareable, setShareable] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadKit(k, t, project, storageUrl)
      .then(async (result) => {
        if (cancelled) return;
        setLoaded(result);
        if (result.state !== "ready" || result.kit.photos.length === 0) return;
        const ready = await loadFiles(result.kit.photos).catch(() => null);
        if (cancelled || !ready) return;
        setFiles(ready);
        setShareable(typeof navigator.canShare === "function" && navigator.canShare({ files: ready }));
      })
      .catch(() => {
        if (!cancelled) setLoaded({ state: "broken" });
      });
    return () => {
      cancelled = true;
    };
  }, [k, t, project, storageUrl]);

  if (loaded.state === "loading") {
    return <p className="cc-rise text-sm text-stone-600">Opening your post kit…</p>;
  }
  if (loaded.state !== "ready") {
    return (
      <div className="cc-rise space-y-2">
        <h1 className="text-2xl font-medium tracking-tight text-stone-900">
          {loaded.state === "expired" ? "This post kit has expired" : "This post kit can't be opened"}
        </h1>
        <p className="text-sm text-stone-600">
          Kit links work for 48 hours. On your computer, open the shoot and choose <b>Post from your phone</b> again for a
          fresh one.
        </p>
      </div>
    );
  }

  const { kit } = loaded;
  const copyCaption = async () => {
    try {
      await navigator.clipboard.writeText(kit.caption);
      setStatus("Caption copied. Paste it when the app asks for a caption.");
    } catch {
      setStatus("Couldn't copy. Press and hold the caption below to copy it.");
    }
  };
  const shareAll = () => {
    if (!files) return;
    // Both start inside the tap: Safari refuses either one after a wait.
    const copied = navigator.clipboard?.writeText(kit.caption);
    navigator
      .share({ files })
      .then(() => setStatus("Shared. Paste the caption in the app; it's on your clipboard."))
      .catch((error: Error) => {
        if (error.name !== "AbortError") setStatus("Sharing didn't work here. Press and hold each photo to save it, then post from the app.");
      });
    copied?.catch(() => setStatus("Photos shared, but the caption couldn't be copied. Copy it below."));
  };
  const textOnly = kit.platforms.filter((p) => p === "threads" || p === "x");
  const until = kit.expiresAt
    ? new Date(kit.expiresAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <div className="cc-rise space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-violet-700">Post kit</p>
        <h1 className="mt-1 text-2xl font-medium tracking-tight text-stone-900">{kit.name}</h1>
        <p className="mt-1 text-sm text-stone-600">
          For {kit.platforms.map((p) => PLATFORM_RULES[p].name).join(", ")}
          {until && <> · works until {until}</>}
        </p>
      </div>

      {kit.photos.length > 0 && (
        <ol className="grid grid-cols-3 gap-1.5" aria-label="Photos, in posting order">
          {kit.photos.map((url, index) => (
            <li key={url} className="relative aspect-[4/5] overflow-hidden rounded-md bg-stone-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`Photo ${index + 1}`} className="h-full w-full object-cover" />
              <span className="absolute left-1.5 top-1.5 rounded-sm bg-black/55 px-1.5 text-[11px] font-medium text-white">
                {index + 1}
              </span>
            </li>
          ))}
        </ol>
      )}

      <div className="space-y-2">
        {kit.photos.length > 0 && shareable ? (
          <Button variant="primary" className="min-h-12 w-full justify-center text-base" disabled={!files} onClick={shareAll}>
            Copy caption & share photos
          </Button>
        ) : kit.photos.length > 0 && !files ? (
          <Button variant="primary" className="min-h-12 w-full justify-center text-base" disabled>
            Getting your photos ready…
          </Button>
        ) : (
          kit.photos.length > 0 && (
            <CompanionLine className="text-sm">
              This browser can&apos;t hand photos to apps. Press and hold each photo to save it, then post from the app.
            </CompanionLine>
          )
        )}
        {status && (
          <p className="cc-rise text-sm text-stone-700" role="status">
            {status}
          </p>
        )}
        {shareable && (
          <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-600">
            <li>Tap the button, then pick Instagram (or another app).</li>
            <li>Keep the photos in this order.</li>
            <li>When it asks for a caption, paste.</li>
          </ol>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-stone-900">Caption</h2>
          <Button variant="quiet" onClick={() => void copyCaption()}>
            <CopyIcon /> Copy
          </Button>
        </div>
        <p className="select-all whitespace-pre-line rounded-xl border border-stone-200 bg-surface p-3 text-[15px] leading-relaxed text-stone-900">
          {kit.caption}
        </p>
      </div>

      {textOnly.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-stone-900">Start with the words</h2>
          <p className="text-sm text-stone-600">These open a new post with the caption filled in. Add the photos there.</p>
          <div className="flex flex-wrap gap-2">
            {textOnly.map((platform) => (
              <a
                key={platform}
                className="inline-flex min-h-11 items-center rounded-md border border-stone-300 bg-surface px-3 text-sm font-medium text-stone-800 hover:bg-stone-100"
                href={
                  platform === "threads"
                    ? `https://www.threads.com/intent/post?text=${encodeURIComponent(kit.caption)}`
                    : `https://x.com/intent/tweet?text=${encodeURIComponent(kit.caption)}`
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                Open {PLATFORM_RULES[platform].name}
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
