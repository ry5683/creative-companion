/**
 * The guided tour: what the companion says at each stop, and where.
 *
 * The tour walks you through the app by itself. At each stop it opens the
 * right page, scrolls what it's about into view, and the companion says a
 * line or two about it in his speech bubble. In Lively he flies beside the
 * spot; in Calm and Quiet a small copy of him hovers beside the spot with
 * the bubble. You only press Next (or Back, or End tour). The component
 * that runs it is Walkthrough.tsx; this file is just the script and the
 * placement math, so it can be tested without a browser.
 */

/**
 * Where a stop happens. "shoot" is the shoot the tour picked to show (your
 * latest); "here" stays on whatever page the last stop was on.
 */
export type TourPage = "/" | "/new" | "shoot" | "/approved" | "/learning" | "/calendar" | "/settings" | "here";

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
  /** Opens the account menu while this stop shows, so its contents can be seen. */
  menu?: boolean;
};

const guide = (name: string) => `[data-guide="${name}"]`;

/** The tour, in order. Every line names what it means: never a bare "it". */
export const TOUR: TourStop[] = [
  {
    id: "hello",
    page: "/",
    spots: [
      {
        title: "Want me to show you around?",
        text: "I'll open each part of Creative Companion for you and do the scrolling. The tour takes about two minutes, and you can end the tour whenever you like.",
      },
    ],
  },
  {
    id: "nav",
    page: "/",
    spots: [
      {
        at: guide("nav-home"),
        title: "Your two main places",
        text: "Home shows the shoots waiting for you. Approved keeps every post you've said yes to. These two tabs stay right here on every page.",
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
        text: "When you export from Lightroom or DaVinci Resolve, the shoot lands on Home by itself. To upload photos from your browser instead, press New shoot.",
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
        text: "Every shoot with posts ready for you to check is listed here, newest first. Tap a shoot to open the shoot and review its posts.",
      },
    ],
  },
  {
    id: "new-photos",
    page: "/new",
    spots: [
      {
        at: `${guide("new-photos")} button`,
        title: "Add your photos here",
        text: "Drop in 5 to 10 finished photos that cover the whole day. The first photo becomes the cover, and you can pick a different cover any time.",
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
        text: "Choose a social post, a blog post, a TikTok, or any mix of the three. I write every piece from the same shoot, so all your posts tell one story.",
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
        text: "Type or say a line or two: who the shoot was for, the place, a moment you loved. Then press Write, and I'll draft your posts in your voice.",
      },
    ],
  },
  {
    id: "shoot-posts",
    page: "shoot",
    spots: [
      {
        at: `${guide("post-preview")} [aria-label="Platforms"]`,
        title: "This is how your post will look",
        text: "The preview below matches what your followers will see. Tap a platform here to switch previews, and press Edit the caption to change any words.",
      },
      {
        at: guide("write-posts"),
        title: "Your posts start here",
        text: "Press Write my posts, and I'll draft every post for this shoot in about a minute.",
      },
    ],
  },
  {
    id: "shoot-review",
    page: "shoot",
    spots: [
      {
        at: guide("review"),
        title: "Happy with this post?",
        text: "Press Approve to keep the post, or press Change and tell me what to do differently. Skip for now saves the post for later.",
      },
    ],
  },
  {
    id: "shoot-post",
    page: "shoot",
    spots: [
      {
        at: guide("post-kit"),
        title: "Post from your phone",
        text: "Scan this code with your phone's camera. One tap copies the caption and opens the app with your photos already cropped and in order. Paste the caption, and post.",
      },
    ],
  },
  {
    id: "voice",
    page: "here",
    spots: [
      {
        at: guide("voice"),
        title: "Change anything, just by asking",
        text: "You can change anything on the page you're looking at. Tap your square here (the mic) and say what you want, like \"approve\", \"make the opening shorter\" or \"use a different cover photo\". Tap your square again to stop, or type your request instead.",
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
        text: "Every post you say yes to is saved on this page. Filter or search your posts, and open any post to read the full text again or copy the words.",
      },
    ],
  },
  {
    id: "teach-me",
    page: "/learning",
    spots: [
      {
        at: "main h1",
        title: "Teach me how you write",
        text: "Paste a few posts you're proud of, or tap Talk to me and just talk. Every habit I've picked up from your edits is listed on this page, and you can add, change or remove any habit.",
      },
    ],
  },
  {
    id: "calendar",
    page: "/calendar",
    spots: [
      {
        at: "main h1",
        title: "Posts that go out on their own",
        text: "Approve a post, pick a time, and I can publish the post for you (that's part of Studio). The calendar shows every post waiting to go out and every post that already went out, day by day.",
      },
    ],
  },
  {
    id: "settings",
    page: "/settings",
    spots: [
      {
        at: guide("settings-mode"),
        title: "Personalize me",
        text: "Choose how lively I am: Lively flies around the app with you, Calm stays in the bar, and Quiet is just the icon. Right around here you can also name me, pick my personality and our colors, and save your favorite mix as a theme. I help you just as much in every mode.",
      },
    ],
  },
  {
    id: "done",
    page: "/",
    // The account menu opens for this stop, so you can see what's inside.
    menu: true,
    spots: [
      {
        at: `${guide("account")} [role=menu]`,
        title: "Everything else is in this menu",
        text: "Your connected accounts, Settings, Teach me, your Calendar, Replies from your followers, Results and your Monthly report all live here. Help answers questions, and Take the tour plays this tour again. Every change you ask for teaches me your style.",
      },
      {
        at: `${guide("account")} button`,
        title: "Everything else is in this menu",
        text: "Your account menu holds Settings, Teach me, your Calendar, Replies, Results and your Monthly report. Help answers questions, and Take the tour plays this tour again.",
      },
      {
        title: "That's the tour",
        text: "Every change you ask for teaches me your style. To play this tour again, open your account menu and choose Take the tour.",
      },
    ],
  },
];

/** Fired to open (detail true) or close (false) the account menu for the tour's last stop. */
export const TOUR_MENU_EVENT = "cc-tour-menu";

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

type Box = { left: number; top: number; right: number; bottom: number };
/** Where the guide goes: his small mark next to the spot, and the bubble beyond him. */
export type GuidePlace = {
  side: "right" | "left" | "below" | "above" | "center";
  mark: { x: number; y: number };
  card: { x: number; y: number };
};

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Calm and Quiet: where his small mark and the tour bubble sit beside a spot
 * (screen coordinates). He hovers right next to the spot, on the side nearest
 * it, and the bubble sits just past him, so nothing covers the spot. Sides are
 * tried in order (right, below, left, above), and the first where both fit in
 * the clear `area` wins; when none fits, the one that spills least does.
 * With no spot (a stop that only talks), both sit in the middle.
 */
export function placeGuide(spot: Box | null, card: { width: number; height: number }, area: Box, mark: number): GuidePlace {
  const gap = 12;
  const join = 6;
  if (!spot) {
    const total = mark + join + card.height;
    const top = clamp(area.top + (area.bottom - area.top - total) / 2, area.top, area.bottom - total);
    const x = clamp(area.left + (area.right - area.left - card.width) / 2, area.left, area.right - card.width);
    return { side: "center", mark: { x: x + card.width / 2 - mark / 2, y: top }, card: { x, y: top + mark + join } };
  }
  const midY = (spot.top + spot.bottom) / 2;
  // Below or above, he points at the spot's middle (or near its left on a wide spot).
  const pointX = clamp(spot.left + Math.min((spot.right - spot.left) / 2, 56) - mark / 2, area.left, area.right - mark);
  const options: GuidePlace[] = [];
  {
    const m = { x: spot.right + gap, y: clamp(midY - mark / 2, area.top, area.bottom - mark) };
    options.push({ side: "right", mark: m, card: { x: m.x + mark + join, y: clamp(midY - card.height / 2, area.top, area.bottom - card.height) } });
  }
  {
    const m = { x: pointX, y: spot.bottom + gap };
    options.push({ side: "below", mark: m, card: { x: clamp(m.x - 10, area.left, area.right - card.width), y: m.y + mark + join } });
  }
  {
    const m = { x: spot.left - gap - mark, y: clamp(midY - mark / 2, area.top, area.bottom - mark) };
    options.push({ side: "left", mark: m, card: { x: m.x - join - card.width, y: clamp(midY - card.height / 2, area.top, area.bottom - card.height) } });
  }
  {
    const m = { x: pointX, y: spot.top - gap - mark };
    options.push({ side: "above", mark: m, card: { x: clamp(m.x - 10, area.left, area.right - card.width), y: m.y - join - card.height } });
  }
  /** How far the mark and bubble spill out of the clear area. */
  const spill = (p: GuidePlace) => {
    const boxes = [
      { left: p.mark.x, top: p.mark.y, right: p.mark.x + mark, bottom: p.mark.y + mark },
      { left: p.card.x, top: p.card.y, right: p.card.x + card.width, bottom: p.card.y + card.height },
    ];
    let out = 0;
    for (const b of boxes) {
      out += Math.max(0, area.left - b.left) + Math.max(0, b.right - area.right) + Math.max(0, area.top - b.top) + Math.max(0, b.bottom - area.bottom);
    }
    return out;
  };
  let best = options[0];
  let least = Infinity;
  for (const option of options) {
    const out = spill(option);
    if (out === 0) return option;
    if (out < least) {
      least = out;
      best = option;
    }
  }
  return best;
}
