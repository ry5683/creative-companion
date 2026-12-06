/**
 * The guided tour: what the companion says at each stop, and where.
 *
 * The tour walks you through the app by itself. At each stop it opens the
 * right page, scrolls what it's about into view, and the companion says a
 * line or two about it in his speech bubble, flying beside it in Lively or
 * speaking from the bar in Calm and Quiet. You only press Next (or Back, or
 * End tour). The component that runs it is CompanionTour.tsx; this file is
 * just the script and the scrolling math, so it can be tested without a
 * browser.
 */

/**
 * Where a stop happens. "shoot" is the shoot the tour picked to show (your
 * latest); "here" stays on whatever page the last stop was on.
 */
export type TourPage = "/" | "/new" | "shoot" | "/approved" | "/settings" | "here";

/** One thing he can point at on a stop, with what he says about it. */
export type TourSpot = {
  /** CSS selector of what he points at. Left out: he just talks (the hello). */
  at?: string;
  title: string;
  text: string;
};

export type TourStop = {
  id: string;
  page: TourPage;
  /**
   * What to point at, best first: the first one on the page wins. When none
   * of them shows up (no shoots waiting, say), the stop is skipped.
   */
  spots: TourSpot[];
};

const guide = (name: string) => `[data-guide="${name}"]`;

/** The tour, in order. */
export const TOUR: TourStop[] = [
  {
    id: "hello",
    page: "/",
    spots: [
      {
        title: "Want me to show you around?",
        text: "I'll take you to each part of the app and do the scrolling. It takes about a minute.",
      },
    ],
  },
  {
    id: "nav",
    page: "/",
    spots: [
      {
        at: guide("nav-home"),
        title: "Your two places",
        text: "Home has the shoots waiting for you, and Approved has every post you've said yes to. They're always right here.",
      },
    ],
  },
  {
    id: "home-start",
    page: "/",
    spots: [
      {
        at: guide("new-shoot"),
        title: "Every post starts with a shoot",
        text: "Export from Lightroom or Resolve and the shoot lands here by itself. To upload photos in the browser instead, press New shoot.",
      },
    ],
  },
  {
    id: "home-waiting",
    page: "/",
    spots: [
      {
        at: "#waiting",
        title: "Shoots waiting for you",
        text: "Anything with posts to check waits here, newest first. Tap one to review it.",
      },
    ],
  },
  {
    id: "new-photos",
    page: "/new",
    spots: [
      {
        at: `${guide("new-photos")} button`,
        title: "Your photos go here",
        text: "Drop 5 to 10 finished photos that cover the whole day. The first one is the cover, and you can change it.",
      },
    ],
  },
  {
    id: "new-make",
    page: "/new",
    spots: [
      {
        at: guide("new-make"),
        title: "Pick what to make",
        text: "A social post, a blog post, a TikTok, or all three. I write each one from the same shoot.",
      },
    ],
  },
  {
    id: "new-note",
    page: "/new",
    spots: [
      {
        at: "#ns-note",
        title: "Tell me about the day",
        text: "Type or say a line or two: who it was for, the place, a moment you loved. Then press Write and I'll draft your posts in your voice.",
      },
    ],
  },
  {
    id: "shoot-posts",
    page: "shoot",
    spots: [
      {
        at: `${guide("post-preview")} [aria-label="Platforms"]`,
        title: "This is how it'll look",
        text: "Below is your post as it will appear. Tap a platform here to see it there, and use Edit the caption to change any words.",
      },
      {
        at: guide("write-posts"),
        title: "Your posts start here",
        text: "Press Write my posts and I'll draft them in about a minute.",
      },
    ],
  },
  {
    id: "shoot-review",
    page: "shoot",
    spots: [
      {
        at: guide("review"),
        title: "Happy with it?",
        text: "Approve it, or press Change and tell me what to do differently. Skip for now leaves it for later. You can also just say it out loud.",
      },
    ],
  },
  {
    id: "shoot-post",
    page: "shoot",
    spots: [
      {
        at: guide("post-kit"),
        title: "Post it from your phone",
        text: "Scan the code with your phone. One tap copies the caption and opens the app with your photos, cropped and in order. Paste, and post.",
      },
    ],
  },
  {
    id: "voice",
    page: "here",
    spots: [
      {
        at: guide("voice"),
        title: "Or just tell me",
        text: "Your square down here is the mic. Tap it and say what you want, like \"approve\" or \"make the opening shorter\", and tap it again to stop. Or type it instead.",
      },
    ],
  },
  {
    id: "approved",
    page: "/approved",
    spots: [
      {
        at: guide("approved"),
        title: "Everything you've approved",
        text: "Every post you say yes to lands here. Filter or search them, and open one to see it again or copy its words.",
      },
    ],
  },
  {
    id: "settings",
    page: "/settings",
    spots: [
      {
        at: guide("settings-mode"),
        title: "Make me yours",
        text: "Choose how lively I am here. Below, give me a name and pick your colors. I help you just the same in every mode.",
      },
    ],
  },
  {
    id: "done",
    page: "/",
    spots: [
      {
        at: `${guide("account")} button`,
        title: "That's the tour",
        text: "Every change you ask for teaches me your style. Settings and Teach me are in your account menu here, and Help and tour plays this again.",
      },
      {
        title: "That's the tour",
        text: "Every change you ask for teaches me your style. To see this again, open Help.",
      },
    ],
  },
];

/** The address of a stop's page, or null when it needs a shoot and there isn't one. */
export function pathOf(page: TourPage, shootId: string | null, here: string): string | null {
  if (page === "here") return here;
  if (page !== "shoot") return page;
  return shootId ? `/projects/${shootId}` : null;
}

/** The shoot the tour shows: the latest one with drafts to check, else the latest with any drafts. */
export function pickShoot(projects: { id: string; updatedAt: string; stage: string; draftCount: number }[]): string | null {
  const latest = [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (latest.find((p) => p.stage === "drafts") ?? latest.find((p) => p.draftCount > 0) ?? null)?.id ?? null;
}

/**
 * How far to scroll so a spot sits in the free part of the screen (between
 * the top bar and whatever is fixed at the bottom), leaving room for his
 * bubble. Returns the new scroll position.
 *
 * - It fits with room to spare: its middle goes a little above the middle
 *   of the free part, so the bubble has room below it.
 * - It's taller than that: its top goes just under the top bar.
 *
 * `room` is the height kept free for the bubble (Calm and Quiet put it at
 * the bottom; Lively flies it beside him, so it only needs a little).
 */
export function scrollFor(
  spot: { top: number; height: number },
  view: { scrollY: number; top: number; bottom: number; maxScroll: number },
  room: number,
): number {
  const free = Math.max(0, view.bottom - view.top - room);
  const gap = 16;
  const where = spot.height + gap * 2 <= free * 0.7 ? view.top + free * 0.42 - spot.height / 2 : view.top + gap;
  const target = view.scrollY + spot.top - where;
  return Math.round(Math.min(Math.max(0, target), Math.max(0, view.maxScroll)));
}
