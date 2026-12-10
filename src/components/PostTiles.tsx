"use client";

import { useEffect, useState, type ReactNode } from "react";
import { blogPlain } from "@/lib/blogFormat";
import { withCredits } from "@/lib/credits";
import type { PostKit } from "@/lib/kit";
import type { Platform } from "@/lib/platforms";
import type { PhotoFocus } from "@/lib/types";
import { FRAME_RATIO } from "@/lib/postFrame";
import { TARGET_NAMES, copyNow, framedFiles, handOffPost, maxPhotosFor, type HandOff, type ShareTarget } from "@/lib/shareToApp";
import { BlogIcon } from "./icons";
import { BrandMark } from "./platformIcons";
import { Button } from "./ui";

/**
 * Posting from the phone as a row of app tiles, like the phone's own share
 * sheet (Dec 9 preview, Ryan's pick): one tile per app the shoot is going
 * to, in any order. Tapping one copies the caption and opens the share sheet
 * with the photos or video, cropped as previewed; the blog tile copies the
 * text. A tile gets a check once it's done, so you can leave and come back.
 * Used on All done (phones) and on the post kit the QR code opens.
 */

/** The words for one platform: its own, when it has them, or the main caption, with the vendor credits at the end. */
export const captionOf = (kit: PostKit, platform: Platform) => withCredits(kit.captions?.[platform] || kit.caption, kit.credits, platform);

/** Whether a kit holds the social post (photos or a caption), as opposed to only the TikTok or blog. */
export const hasPost = (kit: PostKit) => kit.photos.length > 0 || kit.caption.trim() !== "";

type Files = File[] | "loading" | "failed";

/** Prepares the media ahead of the tap: Safari refuses a share that waits on anything after it. */
function useFiles(list: { url: string; focus?: PhotoFocus }[], ratio: number | null): Files {
  const key = JSON.stringify([list, ratio]);
  const [made, setMade] = useState<{ key: string; files: Files } | null>(null);
  useEffect(() => {
    const [photos, frame] = JSON.parse(key) as [typeof list, number | null];
    if (photos.length === 0) return;
    let cancelled = false;
    framedFiles(photos, frame)
      .then((files) => !cancelled && setMade({ key, files }))
      .catch(() => !cancelled && setMade({ key, files: "failed" }));
    return () => {
      cancelled = true;
    };
  }, [key]);
  if (list.length === 0) return [];
  return made?.key === key ? made.files : "loading";
}

interface Tile {
  id: string;
  name: string;
  meta: string;
  icon: ReactNode;
  files: Files;
  run: () => { copied: Promise<boolean>; done: Promise<HandOff | "copied"> };
}

export function PostTiles({ kit, more }: { kit: PostKit; /** Quiet links under the tiles, after Other app. */ more?: ReactNode }) {
  const social = useFiles(
    kit.photos.map((url, index) => ({ url, focus: kit.focus?.[index] })),
    FRAME_RATIO[kit.frame ?? "portrait"],
  );
  const reel = useFiles((kit.reel?.photos ?? []).map((url) => ({ url })), null);
  const [done, setDone] = useState<Set<string>>(() => new Set());
  const [line, setLine] = useState("");

  const share = (target: ShareTarget, files: Files, caption: string) => () =>
    handOffPost({ target, files: Array.isArray(files) ? files.slice(0, maxPhotosFor(target)) : [], text: caption });
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

  const tiles: Tile[] = [];
  if (hasPost(kit)) {
    for (const platform of kit.platforms) {
      tiles.push({
        id: platform,
        name: TARGET_NAMES[platform],
        meta: kit.photos.length ? count(Math.min(kit.photos.length, maxPhotosFor(platform)), "photo") : "Caption",
        icon: <BrandMark brand={platform} size={28} />,
        files: social,
        run: share(platform, social, captionOf(kit, platform)),
      });
    }
  }
  if (kit.reel) {
    tiles.push({
      id: "tiktok",
      name: "TikTok",
      meta: kit.reel.photos.length === 1 ? "Video" : count(kit.reel.photos.length, "clip"),
      icon: <BrandMark brand="tiktok" size={28} />,
      files: reel,
      run: share("tiktok", reel, kit.reel.caption),
    });
  }
  if (kit.blog) {
    const text = blogPlain(kit.blog.title, kit.blog.body);
    tiles.push({
      id: "blog",
      name: "Blog",
      meta: "Copy text",
      icon: <BlogIcon className="h-6 w-6" />,
      files: [],
      run: () => {
        const copied = copyNow(text);
        const done = copied.then((ok): "copied" => {
          if (!ok) throw new Error("copy");
          return "copied";
        });
        return { copied, done };
      },
    });
  }
  if (tiles.length === 0) return null;

  const tap = (tile: Tile) => {
    if (tile.files === "loading" || tile.files === "failed") return;
    const { copied, done: finished } = tile.run();
    setLine(tile.id === "blog" ? "Copying…" : `Opening ${tile.name}…`);
    finished
      .then(async (how) => {
        const ok = await copied;
        if (how === "canceled") return setLine(`Closed without posting. Tap ${tile.name} again when you're ready.`);
        setDone((set) => new Set(set).add(tile.id));
        if (how === "copied") return setLine("Blog post copied. Paste it into your website.");
        const words = ok ? "Caption copied. " : "";
        setLine(
          how === "downloaded"
            ? `${words}Photos saved. Open ${tile.name} to post them.`
            : `${words}Pick ${tile.name}, paste the caption and post.`,
        );
      })
      .catch(() => setLine(tile.id === "blog" ? "Couldn't copy here. Try again." : "Your phone wanted a second tap. Tap it again."));
  };

  // Any other app: the share sheet with the post's photos and the main caption copied.
  const other = hasPost(kit) && kit.photos.length > 0 ? share(kit.platforms.find((p) => p !== "google") ?? "instagram", social, kit.caption) : null;

  return (
    <div className="grid w-full gap-3">
      <ul className="cc-tiles" aria-label="Where to post">
        {tiles.map((tile) => {
          const waiting = tile.files === "loading";
          return (
            <li key={tile.id}>
              <button
                type="button"
                className="cc-tile"
                data-done={done.has(tile.id) ? "" : undefined}
                aria-busy={waiting || undefined}
                disabled={tile.files === "failed"}
                onClick={() => tap(tile)}
              >
                <span className="cc-tile-ic" aria-hidden>
                  {tile.icon}
                </span>
                <span className="cc-tile-name">{tile.name}</span>
                <span className="cc-tile-meta">
                  {waiting ? "Getting ready…" : tile.files === "failed" ? "Couldn't load" : tile.meta}
                </span>
                {done.has(tile.id) && <span className="sr-only">, done</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="m-0 min-h-5 text-center fs-13 text-[var(--peri)]" role="status">
        {line}
      </p>
      <div className="flex flex-wrap justify-center gap-1">
        {other && (
          <Button
            variant="quiet"
            disabled={!Array.isArray(social)}
            onClick={() => {
              const { done: finished } = other();
              finished.catch(() => setLine("Your phone wanted a second tap. Tap it again."));
            }}
          >
            Other app
          </Button>
        )}
        {more}
      </div>
    </div>
  );
}
