"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { kitExtras, parseKit, readKitParams, type PostKit } from "@/lib/kit";
import { CAMERA_NAMES, ROLE_NAMES } from "@/lib/beats";
import { blogPlain } from "@/lib/blogFormat";
import { PLATFORM_RULES, cleanPlatforms } from "@/lib/platforms";
import type { Project } from "@/lib/types";
import { CompanionLine } from "./brand";
import { CheckIcon } from "./icons";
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
      ...(await kitExtras(p, async (photoId) => (p.photos.some((ph) => ph.id === photoId) ? `/api/projects/${p.id}/photos/${photoId}` : null))),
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
 * Copies text from inside a tap. The modern clipboard first; if the browser
 * refuses it, the older select-and-copy, which phones still honour in a tap.
 */
async function copyFromTap(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/**
 * The post kit on the phone: the post's photos in order and its caption,
 * in two taps. Copy the caption first, then share the photos. They are
 * separate on purpose: the share sheet takes the page's focus, and phones
 * refuse a clipboard write made in the same tap as opening it. Instagram and
 * most apps drop text passed in anyway, so the caption travels on the
 * clipboard and is pasted in the app.
 */
export function PostKitView({ k, t, project, storageUrl }: { k: string | null; t: string | null; project: string | null; storageUrl: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [files, setFiles] = useState<File[] | null>(null);
  const [shareable, setShareable] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
        <h1 className="font-display text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--ink)]">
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
    const ok = await copyFromTap(kit.caption);
    setCopied(ok);
    setStatus(ok ? null : "Couldn't copy here. Press and hold the caption below, then choose Copy.");
  };
  const shareAll = () => {
    if (!files) return;
    // Straight from the tap, with nothing awaited first: Safari refuses a share after a wait.
    navigator
      .share({ files })
      .then(() => setStatus(copied ? "Shared. In the app, paste the caption." : "Shared. Copy the caption next, then paste it in the app."))
      .catch((error: Error) => {
        if (error.name !== "AbortError") setStatus("Sharing didn't work here. Press and hold each photo to save it, then post from the app.");
      });
  };
  const textOnly = kit.platforms.filter((p) => p === "threads" || p === "x" || p === "bluesky");

  return (
    <div className="cc-rise space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-violet-700">Post kit</p>
        <h1 className="mt-1 font-display text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--ink)]">{kit.name}</h1>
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
        <Button
          variant={copied ? "secondary" : "primary"}
          className="min-h-12 w-full justify-center text-base"
          onClick={() => void copyCaption()}
        >
          {copied ? (
            <>
              <CheckIcon className="h-5 w-5" /> Caption copied
            </>
          ) : (
            "1. Copy the caption"
          )}
        </Button>
        {kit.photos.length > 0 &&
          (shareable ? (
            <Button
              variant={copied ? "primary" : "secondary"}
              className="min-h-12 w-full justify-center text-base"
              disabled={!files}
              onClick={shareAll}
            >
              2. Share the photos
            </Button>
          ) : !files ? (
            <Button variant="secondary" className="min-h-12 w-full justify-center text-base" disabled>
              Getting your photos ready…
            </Button>
          ) : (
            <CompanionLine className="text-sm">
              This browser can&apos;t hand photos to apps. Press and hold each photo to save it, then post from the app.
            </CompanionLine>
          ))}
        {status && (
          <p className="cc-rise text-sm text-stone-700" role="status">
            {status}
          </p>
        )}
        {shareable && (
          <p className="text-sm text-stone-600">
            Choose Instagram, keep this order, and paste the caption when asked.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-[var(--ink)]">Caption</h2>
        <p className="select-all whitespace-pre-line rounded-xl border border-stone-200 bg-surface p-3 text-[15px] leading-relaxed text-stone-900">
          {kit.caption}
        </p>
      </div>

      {kit.reel && <ReelKit reel={kit.reel} />}
      {kit.blog && <BlogKit blog={kit.blog} />}

      {textOnly.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Post the caption elsewhere</h2>
          <div className="flex flex-wrap gap-2">
            {textOnly.map((platform) => (
              <a
                key={platform}
                className="inline-flex min-h-11 items-center rounded-md border border-stone-300 bg-surface px-3 text-sm font-medium text-stone-800 hover:bg-stone-100"
                href={
                  platform === "threads"
                    ? `https://www.threads.com/intent/post?text=${encodeURIComponent(kit.caption)}`
                    : platform === "bluesky"
                      ? `https://bsky.app/intent/compose?text=${encodeURIComponent(kit.caption)}`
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

/** One tap to copy, with a short "Copied" after. */
function CopyLine({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Button
        variant={copied ? "secondary" : "primary"}
        className="min-h-12 w-full justify-center text-base"
        onClick={() =>
          void copyFromTap(text).then((ok) => {
            setCopied(ok);
            setFailed(!ok);
          })
        }
      >
        {copied ? (
          <>
            <CheckIcon className="h-5 w-5" /> Copied
          </>
        ) : (
          label
        )}
      </Button>
      {failed && <p className="text-sm text-stone-700">Couldn&apos;t copy here. Press and hold the text below, then choose Copy.</p>}
    </>
  );
}

/**
 * The reel on the phone: its photos in shot order to share into TikTok,
 * Instagram or CapCut, the caption, and what to say over each shot.
 */
function ReelKit({ reel }: { reel: NonNullable<PostKit["reel"]> }) {
  const [files, setFiles] = useState<File[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (reel.photos.length === 0) return;
    loadFiles(reel.photos)
      .then((ready) => {
        if (!cancelled) setFiles(ready);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reel.photos]);
  const shareable = !!files && typeof navigator.canShare === "function" && navigator.canShare({ files });
  return (
    <section className="space-y-3 border-t border-stone-200 pt-5" aria-label="Your TikTok">
      <h2 className="font-display text-[19px] font-bold tracking-[-0.02em] text-[var(--ink)]">Your TikTok</h2>
      {reel.photos.length > 0 && (
        <ol className="grid grid-cols-4 gap-1.5" aria-label="Photos, in shot order">
          {reel.photos.map((url, index) => (
            <li key={`${url}:${index}`} className="relative aspect-[9/16] overflow-hidden rounded-md bg-stone-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`Shot ${index + 1}`} className="h-full w-full object-cover" />
              <span className="absolute left-1 top-1 rounded-sm bg-black/55 px-1.5 text-[11px] font-medium text-white">{index + 1}</span>
            </li>
          ))}
        </ol>
      )}
      <CopyLine label="1. Copy the reel caption" text={reel.caption} />
      {shareable && (
        <Button
          variant="secondary"
          className="min-h-12 w-full justify-center text-base"
          onClick={() =>
            navigator
              .share({ files: files! })
              .then(() => setStatus("Shared. Keep the photos in this order, and paste the caption when asked."))
              .catch((error: Error) => {
                if (error.name !== "AbortError") setStatus("Sharing didn't work here. Press and hold each photo to save it.");
              })
          }
        >
          2. Share the photos in shot order
        </Button>
      )}
      {status && (
        <p className="text-sm text-stone-700" role="status">
          {status}
        </p>
      )}
      {reel.hook && (
        <p className="text-sm text-stone-900">
          <span className="text-stone-500">Hook, on screen first:</span> {reel.hook}
        </p>
      )}
      {reel.captions && (
        <p className="text-sm text-stone-700">Turn on auto captions in the app, so the voiceover shows as text.</p>
      )}
      <ol className="space-y-2 text-sm">
        {reel.script.map((line, index) => (
          <li key={index} className="flex gap-2.5 rounded-lg border border-stone-200 bg-surface p-2.5">
            {line.photo !== undefined && reel.photos[line.photo] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={reel.photos[line.photo]} alt="" className="aspect-[9/16] w-10 shrink-0 self-start rounded-sm object-cover" />
            )}
            <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-stone-500">
              Shot {index + 1} · {line.seconds} s{line.role ? ` · ${ROLE_NAMES[line.role]}` : ""}
            </p>
            {line.text && (
              <p className="text-stone-900">
                <span className="text-stone-500">On screen:</span> {line.text}
              </p>
            )}
            {line.voiceover && (
              <p className="text-stone-900">
                <span className="text-stone-500">Say:</span> {line.voiceover}
              </p>
            )}
            {(line.camera || line.sound) && (
              <p className="text-xs text-stone-500">{[line.camera ? CAMERA_NAMES[line.camera] : "", line.sound ?? ""].filter(Boolean).join(" · ")}</p>
            )}
            </div>
          </li>
        ))}
      </ol>
      {reel.cover && (
        <div className="flex items-start gap-3 rounded-lg border border-stone-200 bg-surface p-2.5">
          {reel.cover.photo && (
            <div className="relative aspect-[9/16] w-20 shrink-0 overflow-hidden rounded-md bg-stone-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={reel.cover.photo} alt="Cover photo" className="h-full w-full object-cover" />
              {reel.cover.text && (
                <span className="absolute inset-x-1 bottom-2 text-center text-[11px] font-bold leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,.7)]">
                  {reel.cover.text}
                </span>
              )}
            </div>
          )}
          <div className="min-w-0 text-sm">
            <p className="font-medium text-stone-900">Cover</p>
            {reel.cover.text && <p className="text-stone-700">Words on it: {reel.cover.text}</p>}
            <p className="text-xs text-stone-500">Pick it as the cover when you post{reel.cover.photo ? ". Press and hold the photo to save it." : "."}</p>
          </div>
        </div>
      )}
      {reel.music && (
        <p className="text-sm text-stone-600">
          <span className="font-medium">Sound to look for:</span> {reel.music}
        </p>
      )}
    </section>
  );
}

/** The blog post on the phone, ready to copy into the website's app. */
function BlogKit({ blog }: { blog: NonNullable<PostKit["blog"]> }) {
  const text = blogPlain(blog.title, blog.body);
  return (
    <section className="space-y-3 border-t border-stone-200 pt-5" aria-label="Your blog post">
      <h2 className="font-display text-[19px] font-bold tracking-[-0.02em] text-[var(--ink)]">Your blog post</h2>
      <CopyLine label="Copy the blog post" text={text} />
      <p className="max-h-48 select-all overflow-y-auto whitespace-pre-line rounded-xl border border-stone-200 bg-surface p-3 text-sm leading-relaxed text-stone-800">
        {text}
      </p>
    </section>
  );
}
