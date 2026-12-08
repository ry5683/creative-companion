"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/client";
import { kitExtras, kitFraming, parseKit, readKitParams, type PostKit } from "@/lib/kit";
import { withCredits } from "@/lib/credits";
import { CAMERA_NAMES, ROLE_NAMES } from "@/lib/beats";
import { blogPlain } from "@/lib/blogFormat";
import { PLATFORM_RULES, cleanPlatforms, type Platform } from "@/lib/platforms";
import { FRAME_RATIO } from "@/lib/postFrame";
import { STORY_APPS, STORY_RATIO, destinationLabel, destinationName, readDestination, type Destination } from "@/lib/postTo";
import { copyNow } from "@/lib/shareToApp";
import type { Project } from "@/lib/types";
import { Disclosure } from "./brand";
import { CheckIcon } from "./icons";
import { BrandMark } from "./platformIcons";
import { PostToApp } from "./PostToApp";
import { Button } from "./ui";

/**
 * The post kit on the phone (/kit), opened from the QR code: the caption,
 * the photos in order, the TikTok script and the blog post, each with Copy
 * buttons and, on phones, Post to the app. When the QR code was made for
 * one app (?to=instagram-story), that app comes first, one tap away, and
 * the rest of the kit waits below. Shows a plain message when the link has
 * expired.
 */

type Loaded = { state: "loading" } | { state: "ready"; kit: PostKit } | { state: "expired" } | { state: "broken" };

/** Loads a kit: from its expiring link when hosted, or straight from the shoot locally. */
async function loadKit(k: string | null, t: string | null, project: string | null, storageUrl: string): Promise<Loaded> {
  if (project) {
    const [{ project: p }, { settings }] = await Promise.all([
      api<{ project: Project }>(`/api/projects/${encodeURIComponent(project)}`),
      api<{ settings: { platforms?: unknown } }>("/api/settings"),
    ]);
    if (!p.carousel && !p.reel) return { state: "broken" };
    const ids = (p.carousel?.slides ?? [])
      .map((s) => s.photoId)
      .filter((id): id is string => !!id && p.photos.some((photo) => photo.id === id));
    const mediaUrl = (id: string) => {
      const item = p.photos.find((ph) => ph.id === id);
      return item?.mediaKind === "video" ? `/api/projects/${p.id}/photos/${id}/original` : `/api/projects/${p.id}/photos/${id}`;
    };
    const photos = ids.map(mediaUrl);
    const kit: PostKit = {
      v: 1,
      name: p.name,
      caption: p.carousel?.postCaption ?? "",
      platforms: cleanPlatforms(settings.platforms),
      photos,
      expiresAt: "",
      ...kitFraming(p, ids),
      ...(await kitExtras(p, async (photoId) =>
        p.photos.some((ph) => ph.id === photoId) ? mediaUrl(photoId) : null,
      )),
    };
    return { state: "ready", kit };
  }
  const where = readKitParams(k, t);
  if (!where || !storageUrl) return { state: "broken" };
  const response = await fetch(`${storageUrl}/storage/v1/object/sign/kits/${where.path}?token=${encodeURIComponent(where.token)}`, {
    cache: "no-store",
  });
  if (!response.ok) return { state: response.status === 400 || response.status === 403 ? "expired" : "broken" };
  const kit = parseKit(await response.json(), storageUrl);
  if (!kit) return { state: "broken" };
  if (Date.parse(kit.expiresAt) < Date.now()) return { state: "expired" };
  return { state: "ready", kit };
}

/** Whether a kit holds the social post (photos or a caption), as opposed to only the TikTok or blog. */
const hasPost = (kit: PostKit) => kit.photos.length > 0 || kit.caption.trim() !== "";

/** The words for one platform: its own, when it has them, or the main caption, with the vendor credits at the end. */
const captionOf = (kit: PostKit, platform: Platform) => withCredits(kit.captions?.[platform] || kit.caption, kit.credits, platform);

/** The app picked on the computer, when this kit has what it needs. */
function pickedIn(kit: PostKit, to: string | null): Destination | null {
  const picked = readDestination(to);
  if (!picked) return null;
  if (picked.app === "tiktok") return kit.reel ? picked : null;
  return hasPost(kit) ? picked : null;
}

/**
 * The post kit on the phone: the post's photos in order and its caption,
 * one tap per app. The tap copies the caption and opens the share sheet
 * with the photos, cropped as previewed; the photographer picks the app,
 * pastes and posts.
 */
export function PostKitView({
  k,
  t,
  project,
  to,
  storageUrl,
}: {
  k: string | null;
  t: string | null;
  project: string | null;
  /** The app picked on the computer before the QR code was shown, as in destinationId(). */
  to: string | null;
  storageUrl: string;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadKit(k, t, project, storageUrl)
      .then((result) => {
        if (!cancelled) setLoaded(result);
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
        <h1 className="font-display fs-28 font-bold leading-[1.1] tracking-[-0.03em] text-[var(--ink)]">
          {loaded.state === "expired" ? "This post kit has expired" : "This post kit can't be opened"}
        </h1>
        <p className="text-sm text-stone-600">
          Kit links work for 48 hours. On your computer, open the shoot and choose <b>Post from your phone</b> again for a fresh one.
        </p>
      </div>
    );
  }

  const { kit } = loaded;
  const picked = pickedIn(kit, to);
  return (
    <div className="cc-rise space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-violet-700">Post kit</p>
        <h1 className="mt-1 font-display fs-28 font-bold leading-[1.1] tracking-[-0.03em] text-[var(--ink)]">{kit.name}</h1>
      </div>

      {picked && <Picked kit={kit} to={picked} />}

      {picked ? (
        <>
          {picked.app === "tiktok" && <ReelKit reel={kit.reel!} scriptOnly />}
          {/* Picked on the computer: the rest of the kit stays folded so the phone shows one thing to do. */}
          <Disclosure label="Everything else in this kit">
            <div className="space-y-5 pt-2">
              <Rest kit={kit} picked={picked} />
            </div>
          </Disclosure>
        </>
      ) : (
        <Rest kit={kit} picked={null} />
      )}
    </div>
  );
}

/** The kit's posts, TikTok and blog post, minus the TikTok when it was the app picked (it's already above). */
function Rest({ kit, picked }: { kit: PostKit; picked: Destination | null }) {
  const stories = kit.platforms.filter((p) => STORY_APPS.includes(p));
  return (
    <>
      {hasPost(kit) && (
        <Section title={picked ? "Social post" : null}>
          <Photos kit={kit} as="post" />
          <PostToApp
            targets={kit.platforms.map((platform) => ({ target: platform, caption: captionOf(kit, platform) }))}
            photos={kit.photos.map((url, index) => ({ url, focus: kit.focus?.[index] }))}
            ratio={FRAME_RATIO[kit.frame ?? "portrait"]}
          />
          {stories.length > 0 && kit.photos.length > 0 && (
            <PostToApp
              targets={stories.map((platform) => ({ target: platform, caption: captionOf(kit, platform), as: "story" }))}
              photos={kit.photos.map((url, index) => ({ url, focus: kit.focus?.[index] }))}
              ratio={STORY_RATIO}
            />
          )}
          <Captions kit={kit} />
        </Section>
      )}
      {kit.reel && picked?.app !== "tiktok" && <ReelKit reel={kit.reel} />}
      {kit.blog && <BlogKit blog={kit.blog} />}
    </>
  );
}

/** A part of the kit, below a rule when it has a heading. */
function Section({ title, children }: { title: string | null; children: ReactNode }) {
  if (!title) return <div className="space-y-4">{children}</div>;
  return (
    <section className="space-y-4 border-t border-stone-200 pt-5" aria-label={title}>
      <h2 className="font-display fs-19 font-bold tracking-[-0.02em] text-[var(--ink)]">{title}</h2>
      {children}
    </section>
  );
}

/** The post's photos in order, framed as the feed or a story will show them. */
function Photos({ kit, as }: { kit: PostKit; as: "post" | "story" }) {
  if (kit.photos.length === 0) return null;
  const aspect =
    as === "story"
      ? "aspect-[9/16]"
      : kit.frame === "square"
        ? "aspect-square"
        : kit.frame === "landscape"
          ? "aspect-[1.91/1]"
          : "aspect-[4/5]";
  return (
    <ol className={`grid ${as === "story" ? "grid-cols-4" : "grid-cols-3"} gap-1.5`} aria-label="Photos, in posting order">
      {kit.photos.map((url, index) => {
        const focus = kit.focus?.[index];
        return (
          <li key={url} className={`relative ${aspect} overflow-hidden rounded-md bg-stone-200`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt={`Photo ${index + 1}`}
              className="h-full w-full object-cover"
              style={focus ? { objectPosition: `${focus.x * 100}% ${focus.y * 100}%` } : undefined}
            />
            <span className="absolute left-1.5 top-1.5 rounded-sm bg-black/55 px-1.5 fs-11 font-medium text-white">{index + 1}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The app picked on the computer, first and alone: its photos, the one
 * button that copies the words and opens the app, and the words to copy
 * again if needed.
 */
function Picked({ kit, to }: { kit: PostKit; to: Destination }) {
  if (to.app === "tiktok") {
    const reel = kit.reel!;
    return (
      <section className="space-y-3" aria-label={`Post to ${destinationName(to)}`}>
        <PickedHeading to={to} />
        <ReelPhotos reel={reel} />
        <PostToApp targets={[{ target: "tiktok", caption: reel.caption }]} photos={reel.photos.map((url) => ({ url }))} ratio={null} />
        <CopyLine label="Copy the TikTok caption" text={reel.caption} quiet />
      </section>
    );
  }
  const caption = captionOf(kit, to.app);
  return (
    <section className="space-y-3" aria-label={`Post to ${destinationName(to)}`}>
      <PickedHeading to={to} />
      <Photos kit={kit} as={to.as} />
      <PostToApp
        targets={[{ target: to.app, caption, as: to.as }]}
        photos={kit.photos.map((url, index) => ({ url, focus: kit.focus?.[index] }))}
        ratio={to.as === "story" ? STORY_RATIO : FRAME_RATIO[kit.frame ?? "portrait"]}
      />
      <CopyLine
        label={to.as === "story" ? "Copy the words for your story" : `Copy the ${PLATFORM_RULES[to.app].name} caption`}
        text={caption}
        quiet
      />
    </section>
  );
}

function PickedHeading({ to }: { to: Destination }) {
  return (
    <h2 className="flex items-center gap-2 font-display fs-19 font-bold tracking-[-0.02em] text-[var(--ink)]">
      <BrandMark brand={to.app} size={24} tooSmall="hide" /> {destinationLabel(to)}
    </h2>
  );
}

/** The caption, and each platform's own words where it has them, each with its Copy button. */
function Captions({ kit }: { kit: PostKit }) {
  const own = kit.platforms.filter((p) => kit.captions?.[p] && kit.captions[p] !== kit.caption);
  return (
    <div className="space-y-4">
      {kit.caption.trim() && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--ink)]">Caption</h3>
          <p className="select-all whitespace-pre-line rounded-xl border border-stone-200 bg-surface p-3 fs-15 leading-relaxed text-stone-900">
            {withCredits(kit.caption, kit.credits, "instagram")}
          </p>
          <CopyLine label="Copy the caption" text={withCredits(kit.caption, kit.credits, "instagram")} quiet />
        </div>
      )}
      {own.map((platform) => (
        <div key={platform} className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
            <BrandMark brand={platform} size={16} tooSmall="hide" /> For {PLATFORM_RULES[platform].name}
          </h3>
          <p className="select-all whitespace-pre-line rounded-xl border border-stone-200 bg-surface p-3 fs-15 leading-relaxed text-stone-900">
            {kit.captions![platform]}
          </p>
          <CopyLine label={`Copy the ${PLATFORM_RULES[platform].name} caption`} text={kit.captions![platform]!} quiet />
        </div>
      ))}
    </div>
  );
}

/** One tap to copy, with a short "Copied" after. */
function CopyLine({ label, text, quiet = false }: { label: string; text: string; quiet?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!text.trim()) return null;
  return (
    <>
      <Button
        variant={copied || quiet ? "secondary" : "primary"}
        className="min-h-12 w-full justify-center text-base"
        onClick={() =>
          void copyNow(text).then((ok) => {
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

/** The reel's photos in shot order. */
function ReelPhotos({ reel }: { reel: NonNullable<PostKit["reel"]> }) {
  if (reel.photos.length === 0) return null;
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Photos, in shot order">
      {reel.photos.map((url, index) => (
        <li key={`${url}:${index}`} className="relative aspect-[9/16] overflow-hidden rounded-md bg-stone-200">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`Shot ${index + 1}`} className="h-full w-full object-cover" />
          <span className="absolute left-1 top-1 rounded-sm bg-black/55 px-1.5 fs-11 font-medium text-white">{index + 1}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The reel on the phone: its photos in shot order to share into TikTok,
 * Instagram or CapCut, the caption, and what to say over each shot.
 */
function ReelKit({ reel, scriptOnly = false }: { reel: NonNullable<PostKit["reel"]>; scriptOnly?: boolean }) {
  return (
    <section className="space-y-3 border-t border-stone-200 pt-5" aria-label="Your TikTok">
      <h2 className="font-display fs-19 font-bold tracking-[-0.02em] text-[var(--ink)]">
        {scriptOnly ? "Your TikTok script" : "Your TikTok"}
      </h2>
      {/* When TikTok was picked on the computer, its photos and button are already at the top. */}
      {!scriptOnly && (
        <>
          <ReelPhotos reel={reel} />
          <PostToApp targets={[{ target: "tiktok", caption: reel.caption }]} photos={reel.photos.map((url) => ({ url }))} ratio={null} />
          <CopyLine label="Copy the TikTok caption" text={reel.caption} quiet />
        </>
      )}
      {reel.hook && (
        <p className="text-sm text-stone-900">
          <span className="text-stone-500">Hook, on screen first:</span> {reel.hook}
        </p>
      )}
      {reel.captions && <p className="text-sm text-stone-700">Turn on auto captions in the app, so the voiceover shows as text.</p>}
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
                <p className="text-xs text-stone-500">
                  {[line.camera ? CAMERA_NAMES[line.camera] : "", line.sound ?? ""].filter(Boolean).join(" · ")}
                </p>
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
                <span className="absolute inset-x-1 bottom-2 text-center fs-11 font-bold leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,.7)]">
                  {reel.cover.text}
                </span>
              )}
            </div>
          )}
          <div className="min-w-0 text-sm">
            <p className="font-medium text-stone-900">Cover</p>
            {reel.cover.text && <p className="text-stone-700">Words on it: {reel.cover.text}</p>}
            <p className="text-xs text-stone-500">
              Pick it as the cover when you post{reel.cover.photo ? ". Press and hold the photo to save it." : "."}
            </p>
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
      <h2 className="font-display fs-19 font-bold tracking-[-0.02em] text-[var(--ink)]">Your blog post</h2>
      <CopyLine label="Copy the blog post" text={text} />
      <p className="max-h-48 select-all overflow-y-auto whitespace-pre-line rounded-xl border border-stone-200 bg-surface p-3 text-sm leading-relaxed text-stone-800">
        {text}
      </p>
    </section>
  );
}
