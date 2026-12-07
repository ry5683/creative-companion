/**
 * Where a finished post can go from the phone: each app, and for Instagram
 * and Facebook whether it goes in the feed or in the story. The computer's
 * "Post from your phone" picker, the QR code's link and the phone's post
 * kit all speak in these "destinations", so the phone opens on exactly what
 * the photographer picked. Also knows each app's store page, for phones
 * that don't have the app yet.
 */
import { PLATFORMS, type Platform } from "./platforms";
import type { ShareTarget } from "./shareToApp";
import { TARGET_NAMES } from "./shareToApp";

/** A feed post, or a story (full-screen, gone after a day). */
export type PostFormat = "post" | "story";

export interface Destination {
  app: ShareTarget;
  as: PostFormat;
}

/** The apps whose share sheet offers Story as well as a feed post. */
export const STORY_APPS: readonly ShareTarget[] = ["instagram", "facebook"];

/** Stories fill a phone screen: 9 wide by 16 tall. */
export const STORY_RATIO = 9 / 16;

/** The most photos a story takes in one go from the share sheet; each becomes its own story. */
export const STORY_MAX_PHOTOS = 10;

/** "instagram-story", for links. A feed post is just the app's name. */
export function destinationId({ app, as }: Destination): string {
  return as === "story" ? `${app}-story` : app;
}

/** Reads a destination back from a link; null when it isn't one. */
export function readDestination(value: string | null | undefined): Destination | null {
  if (!value) return null;
  const story = value.endsWith("-story");
  const app = (story ? value.slice(0, -"-story".length) : value) as ShareTarget;
  if (app !== "tiktok" && !(PLATFORMS as readonly string[]).includes(app)) return null;
  if (story && !STORY_APPS.includes(app)) return null;
  return { app, as: story ? "story" : "post" };
}

/** "Instagram story", "TikTok", "X". */
export function destinationName({ app, as }: Destination): string {
  return as === "story" ? `${TARGET_NAMES[app]} story` : TARGET_NAMES[app];
}

/** For lists where a post and a story sit side by side: "Instagram post", "Instagram story", "X". */
export function destinationLabel(to: Destination): string {
  return to.as === "post" && STORY_APPS.includes(to.app) ? `${TARGET_NAMES[to.app]} post` : destinationName(to);
}

/**
 * Everything a shoot can be posted as, in the order the picker shows them:
 * each of the photographer's platforms (with its story right after, where
 * there is one), then TikTok when the TikTok is written.
 */
export function destinationsFor(platforms: Platform[], has: { post: boolean; tiktok: boolean }): Destination[] {
  const out: Destination[] = [];
  if (has.post) {
    for (const app of platforms) {
      out.push({ app, as: "post" });
      if (STORY_APPS.includes(app)) out.push({ app, as: "story" });
    }
  }
  if (has.tiktok) out.push({ app: "tiktok", as: "post" });
  return out;
}

/** What is left to do in the app once the share sheet opens, in one line. */
export function inAppSteps({ app, as }: Destination): string {
  const name = TARGET_NAMES[app];
  if (as === "story") {
    return `Pick ${name}, then Story. To put the words on it, tap Aa, hold and Paste. Then share to your story.`;
  }
  switch (app) {
    case "instagram":
      return "Pick Instagram, then Feed. Tap Next, hold the caption box and Paste, then Share.";
    case "tiktok":
      return "Pick TikTok. Add your sound, tap Next, hold the description and Paste, then Post.";
    default:
      return `Pick ${name}. Hold the text box and Paste, then Post.`;
  }
}

/** Each app's page in the App Store and on Google Play. */
const STORES: Record<ShareTarget, { appStore: string; play: string }> = {
  instagram: { appStore: "id389801252", play: "com.instagram.android" },
  facebook: { appStore: "id284882215", play: "com.facebook.katana" },
  x: { appStore: "id333903271", play: "com.twitter.android" },
  threads: { appStore: "id6446901002", play: "com.instagram.barcelona" },
  linkedin: { appStore: "id288429040", play: "com.linkedin.android" },
  bluesky: { appStore: "id6444370199", play: "xyz.blueskyweb.app" },
  tiktok: { appStore: "id835599320", play: "com.zhiliaoapp.musically" },
};

/**
 * Native app URL scheme to open the app straight into its composer (or home
 * screen when the app doesn't expose a composer URL). Captions are already
 * copied to the clipboard before opening; X and Bluesky also take the text.
 */
export function nativeOpenUrl({ app, as }: Destination, caption = ""): string {
  const encoded = encodeURIComponent(caption.trim());
  switch (app) {
    case "instagram":
      return as === "story" ? "instagram-stories://share" : "instagram://camera";
    case "tiktok":
      return "tiktok://";
    case "facebook":
      return "fb://composer";
    case "x":
      return encoded ? `twitter://post?message=${encoded}` : "twitter://post";
    case "threads":
      return "barcelona://create";
    case "linkedin":
      return "linkedin://shareArticle";
    case "bluesky":
      return encoded ? `bluesky://intent/compose?text=${encoded}` : "bluesky://";
  }
}

export type PhoneKind = "iphone" | "android" | "other";

/** Which store this phone uses, from the browser's description of itself. iPads count as iPhones. */
export function phoneKind(userAgent: string, touchPoints = 0): PhoneKind {
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "iphone";
  // iPadOS Safari says it is a Mac; only the touch screen gives it away.
  if (/macintosh/i.test(userAgent) && touchPoints > 1) return "iphone";
  return "other";
}

/** The app's store pages that fit this phone: one on an iPhone or Android, both elsewhere. */
export function storeLinks(app: ShareTarget, kind: PhoneKind): { store: string; url: string }[] {
  const ids = STORES[app];
  const appStore = { store: "App Store", url: `https://apps.apple.com/app/${ids.appStore}` };
  const play = { store: "Google Play", url: `https://play.google.com/store/apps/details?id=${ids.play}` };
  if (kind === "iphone") return [appStore];
  if (kind === "android") return [play];
  return [appStore, play];
}

/** Primary store link to fall back to automatically (App Store on iOS/macOS, Google Play on Android). */
export function primaryStoreLink(app: ShareTarget, userAgent: string, touchPoints = 0): { store: string; url: string } {
  return storeLinks(app, phoneKind(userAgent, touchPoints))[0];
}
