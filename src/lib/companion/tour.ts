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

import { DIRECT_POSTING } from "../social/directPosting";
import { SHOW_ANALYTICS } from "../showAnalytics";

/**
 * Where a stop happens. "shoot" is the sample shoot the tour makes on New
 * shoot; "here" stays on whatever page the last stop was on.
 */
export type TourPage = "/" | "/new" | "shoot" | "/approved" | "/learning" | "/calendar" | "/replies" | "/results" | "/report" | "/plan" | "/settings" | "here";

/** One thing he can point at on a stop, with what he says about it. */
export type TourSpot = {
  /** CSS selector of what he points at. Left out: he just talks (the hello). */
  at?: string;
  title: string;
  text: string;
  /** Buttons he explains, each drawn as it looks with what it does (his suggestion buttons). */
  legend?: { label: string; means: string; primary?: boolean }[];
  /** What he says instead on the phone tour, when a phone works differently (the bottom bar, the photo picker, the share menu). */
  phoneText?: string;
};

/**
 * Something he does while a stop shows. On New shoot he fills in the sample
 * shoot (lib/companion/tourSample.ts): "upload" plays how adding photos
 * looks and the sample photos land; "name", "make" and "note" fill in a
 * field. On the shoot, "post" plays how posting to Instagram from your
 * phone looks (components/companion/postDemo.ts).
 */
export type TourAct = "upload" | "name" | "make" | "note" | "post";

/** Which tour: phones (the bottom bar layout) get their own, with their own stops and words. */
export type TourDevice = "phone" | "computer";

export type TourStop = {
  id: string;
  page: TourPage;
  /** Only in one tour (left out: in both). */
  only?: TourDevice;
  /** Only online, signed in (plans): the app on your own computer skips the stop. */
  hostedOnly?: boolean;
  /**
   * What to point at, best first: the first one on the page wins. When none
   * of them shows up (a menu item that's switched off, say), the stop is skipped.
   */
  spots: TourSpot[];
  /** Holds the account menu open while this stop shows (he taps it open first). */
  menu?: boolean;
  /** What he does once the stop shows. */
  act?: TourAct;
  /** What he taps when you press Next, after saying `line` and leaving time to read it. */
  tap?: { at: string; line: string };
};

const guide = (name: string) => `[data-guide="${name}"]`;
/** One item of the open account menu. */
const menuItem = (label: string) => `${guide("account")} [data-menu-item="${label}"] [role=menuitem]`;

/** The account menu, item by item. Items that are switched off aren't on the menu, so their stops are skipped. */
const MENU_STOPS: TourStop[] = [
  {
    id: "menu",
    page: "here",
    menu: true,
    spots: [
      {
        at: `${guide("account")} [role=menu]`,
        title: "Your account menu",
        text: "Everything else lives in this menu. To open the menu, tap your account button at the top right of any page. Let me go through each line so you know what's in here.",
      },
    ],
  },
  {
    id: "menu-sessions",
    page: "here",
    menu: true,
    spots: [
      {
        at: guide("menu-sessions"),
        title: "Lightroom and Resolve",
        text: "Edit your photos in Lightroom Classic or DaVinci Resolve? These dots light up while that app is linked to me. A lit dot means a shoot is on its way to your “Home” page.",
        phoneText:
          "Edit your photos in Lightroom Classic or DaVinci Resolve on your computer? These dots light up while that app is linked to me, and the shoots you send from there show up here on your phone too.",
      },
    ],
  },
  {
    id: "menu-settings",
    page: "here",
    menu: true,
    spots: [
      {
        at: menuItem("Settings"),
        title: "Settings",
        text: "Change your name and picture, how I look and act, light or dark mode, and your website.",
        phoneText:
          "Change your name and picture, how I look and act, light or dark mode, and your website. “Settings” is also right in your bottom bar, one tap away.",
      },
    ],
  },
  {
    id: "menu-plan",
    page: "here",
    menu: true,
    hostedOnly: true,
    spots: [
      {
        at: menuItem("Plan"),
        title: "Your plan",
        text: "Which plan you're on and how many shoots you have left this month. Upgrade or cancel from here any time.",
      },
    ],
  },
  {
    id: "menu-teach",
    page: "here",
    menu: true,
    spots: [
      {
        at: menuItem("Teach me"),
        title: "Teach me",
        text: "Where you show me how you write. This page matters more than any other, so we'll go there right after this menu.",
      },
    ],
  },
  {
    id: "menu-calendar",
    page: "here",
    menu: true,
    spots: [
      {
        at: menuItem("Calendar"),
        title: "Calendar",
        text: DIRECT_POSTING
          ? "See which posts go out on which day, and which ones already went out."
          : "See the posts you've planned, day by day. I'll remind you when each one is due.",
        
      },
    ],
  },
  ...(DIRECT_POSTING
    ? ([
        {
          id: "menu-replies",
          page: "here",
          menu: true,
          spots: [{ at: menuItem("Replies"), title: "Replies", text: "Comments and messages from your followers, each with a reply I wrote that sounds like you." }],
        },
      ] satisfies TourStop[])
    : []),
  ...(DIRECT_POSTING && SHOW_ANALYTICS
    ? ([
        {
          id: "menu-results",
          page: "here",
          menu: true,
          spots: [{ at: menuItem("Results"), title: "Results", text: "See how your posts are doing: likes, comments, saves and how many people saw them." }],
        },
      ] satisfies TourStop[])
    : []),
  ...(SHOW_ANALYTICS
    ? ([
        {
          id: "menu-report",
          page: "here",
          menu: true,
          spots: [{ at: menuItem("Monthly report"), title: "Monthly report", text: "A short recap each month: what you posted, what worked best, and what to try next." }],
        },
      ] satisfies TourStop[])
    : []),
  {
    id: "menu-tour",
    page: "here",
    menu: true,
    spots: [{ at: menuItem("Take the tour"), title: "Take the tour", text: "Want a refresher later? Tap this and I'll give you this tour again." }],
  },
  {
    id: "menu-help",
    page: "here",
    menu: true,
    spots: [{ at: menuItem("Help"), title: "Help", text: "Stuck on something? “Help” has quick answers about adding photos, checking posts, posting and linking Lightroom." }],
  },
  {
    id: "menu-sign-out",
    page: "here",
    menu: true,
    spots: [{ at: menuItem("Sign out"), title: "Sign out", text: "Signs you out on this phone or computer. All your shoots and everything I've learned about you stay saved." }],
  },
];

/**
 * The tour, in order: one sample shoot from start to finish, then the rest
 * of the app. Every line names what it means: never a bare "it".
 */
export const TOUR: TourStop[] = [
  {
    id: "hello",
    page: "/",
    spots: [
      {
        title: "Let's make a shoot together",
        text: "Hi! I'll show you how everything works by making a pretend shoot with you, from photos all the way to a post. I brought sample photos from a made-up café. Nothing gets posted anywhere, the sample doesn't count toward your plan, and I'll delete the sample when we're done. Takes about five minutes, and you can stop any time.",
      },
    ],
  },
  {
    id: "nav",
    page: "/",
    only: "computer",
    spots: [
      {
        at: guide("nav-home"),
        title: "Your two main places",
        text: "“Home” shows the shoots waiting for your review, and the number beside “Home” says how many. “Approved” holds every post you've said yes to. These two buttons are always on screen.",
      },
    ],
  },
  {
    id: "home-shoots",
    page: "/",
    spots: [
      {
        at: guide("home-shoots"),
        title: "All your shoots, your way",
        text: "Every shoot you make is kept in “Your shoots”. Make your own groups there, like Weddings, Portraits or one for each client, so your work stays organized instead of one long list.",
      },
    ],
  },
  {
    id: "phone-bar",
    page: "/",
    only: "phone",
    spots: [
      {
        at: guide("phone-bar"),
        title: "Your bar at the bottom",
        text: "This bar stays at the bottom of every screen. “Home” shows the shoots waiting for your review (the number on “Home” says how many), and “Approved” holds every post you've said yes to. The square in the middle is me: tap me and just talk. “Type” lets you type to me instead, and “Settings” is where you make the app work your way.",
      },
    ],
  },
  {
    id: "logo-home",
    page: "/",
    spots: [
      {
        at: guide("logo-home"),
        title: "Home is always one tap away",
        text: "Wherever you end up, click this logo at the top left and you're back “Home”. “Home”, right next to the logo, does the same.",
        phoneText:
          "Wherever you end up, tap this logo at the top left and you're back “Home”. “Home”, in your bottom bar, does the same, and every other page has a “Home” button up at the top too.",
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
        text: "A shoot is just a set of photos and videos from one day of work. If you edit in Lightroom Classic or DaVinci Resolve, your shoots show up here by themselves. Otherwise, click “New shoot” and add photos and videos from your computer. Let's do that now.",
        phoneText:
          "A shoot is just a set of photos and videos from one day of work. Tap “New shoot” and pick them right from your phone. (Edit in Lightroom Classic or DaVinci Resolve on your computer? Those shoots show up here by themselves.) Let's make one now.",
      },
    ],
  },
  {
    id: "new-photos",
    page: "/new",
    act: "upload",
    spots: [
      {
        at: `${guide("new-photos")} button[data-file-picker]`,
        title: "Step 1: add your photos",
        text: "This box is where your photos go. Drag them in from a folder on your computer, or click the box to pick them. Watch me add four sample photos once you've read this. For your own shoots, 5 to 10 photos work best.",
        phoneText:
          "This box is where your photos go. Tap the box and pick photos from your camera roll. Watch me add four sample photos once you've read this. For your own shoots, 5 to 10 photos work best.",
      },
    ],
  },
  {
    id: "new-videos",
    page: "/new",
    spots: [
      {
        at: guide("add-videos"),
        title: "Videos work too",
        text: "Got video from the shoot? Click “Add videos”, or drag the clips into the box with your photos. I'll write about your clips too, and they can go into your Instagram posts and your TikTok. Our sample is just photos, so on we go.",
        phoneText:
          "Shot some video on your phone? Tap “Add videos” and pick the clips from your camera roll. I'll write about your clips too, and they can go into your Instagram posts and your TikTok. Our sample is just photos, so on we go.",
      },
    ],
  },
  {
    id: "new-name",
    page: "/new",
    act: "name",
    spots: [
      {
        at: "#ns-name",
        title: "Step 2: name the shoot",
        text: "Give the shoot a name so you can find the shoot later, or tap “Suggest a name” and I'll come up with a few. You can skip this. I'm calling ours “Sample: Saturday at Juniper Café.”",
      },
    ],
  },
  {
    id: "new-whose",
    page: "/new",
    spots: [
      {
        at: guide("new-whose"),
        title: "Your voice or a client's",
        text: "Is the shoot your own work, or for a client? For your own work, I write as you, in your voice. For a client, I still write as you and mention them naturally, like a post on your page about their wedding. With Studio, pick “In their voice” and I'll write as the client, for their own accounts, in a voice I learn just for them. Our sample is your own work.",
      },
    ],
  },
  {
    id: "new-make",
    page: "/new",
    act: "make",
    spots: [
      {
        at: guide("new-make"),
        title: "Step 3: pick what to make",
        text: "Pick the kinds of posts you want: a social post (Instagram and friends), a blog post, a TikTok script, or a few of them. For the sample, I picked everything your plan includes.",
      },
    ],
  },
  {
    id: "new-note",
    page: "/new",
    act: "note",
    spots: [
      {
        at: "#ns-note",
        title: "Step 4: tell me about the day",
        text: "Write a line or two about the day, or tap the mic and just talk: who the shoot was for, where you were, a moment you loved. Little details like that make your posts sound real. I'm typing one for the sample now.",
      },
    ],
  },
  {
    id: "new-write",
    page: "/new",
    tap: {
      at: guide("new-write"),
      line: "I'll tap “Write” now. Then I'll take you to the sample shoot's page, where the posts I wrote show up.",
    },
    spots: [
      {
        at: guide("new-write"),
        title: "Step 5: press Write",
        text: "When everything's filled in, tap “Write” and I'll write your posts. Real shoots take about a minute. I wrote the sample's posts ahead of time, so the sample opens right away. Press “Next” and I'll tap “Write” for you.",
      },
    ],
  },
  {
    id: "shoot-posts",
    page: "shoot",
    spots: [
      {
        at: `${guide("post-preview")} [aria-label="Platforms"]`,
        title: "Your post, ready to check",
        text: "Here's the post I wrote for the sample, shown just like your followers will see the post. Tap “Instagram”, “Facebook”, “X”, “Threads”, “LinkedIn” or “Bluesky” up here to see the post on each one.",
      },
    ],
  },
  {
    id: "shoot-tips",
    page: "shoot",
    spots: [
      {
        at: guide("post-preview"),
        title: "When I spot something",
        text: "While you read a post, I keep an eye out for little things: a typo, a long first line, a missing photo description. When I spot one, I hop over with a suggestion and these buttons:",
        legend: [
          { label: "Fix it", primary: true, means: "Makes my change for you, right in the post. The button's name says what it does." },
          { label: "Not now", means: "Skips just this one suggestion." },
          { label: "Shoo", means: "Sends me off: no more suggestions on this page until you open the page again." },
        ],
      },
    ],
  },
  {
    id: "shoot-review",
    page: "shoot",
    tap: { at: `${guide("review")} [data-approve]`, line: "I'll tap “Approve” on the sample post now. We'll stay right here on this page." },
    spots: [
      {
        at: guide("review"),
        title: "Approve, change or skip",
        text: "Read the post. Love the post? Tap “Approve”. Want something different? Tap “Change”, tell me what to fix in your own words, and I'll rewrite the post. Not sure yet? Tap “Skip for now”. Press “Next” and I'll approve this one for you.",
      },
    ],
  },
  {
    id: "shoot-post",
    page: "shoot",
    act: "post",
    spots: [
      {
        at: guide("post-kit"),
        title: "Post from your phone",
        text: "Approved! Now the post is ready to go up. On a computer, tap “Post to Instagram” and I'll show you a code. Point your phone's camera at the code and the post opens on your phone. Tap “Post to Instagram” there, pick “Instagram”, paste the caption I copied for you, and share. Watch me show you with the sample. Nothing really gets posted.",
        phoneText:
          "Approved! Now the post is ready to go up. Tap “Post to Instagram” and your phone's share menu opens. Pick “Instagram”, paste the caption I copied for you, and share. Watch me show you with the sample. Nothing really gets posted.",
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
        text: "Rather talk than click? Click the mic down here and tell me what you want, like \"approve this one\", \"make the first line shorter\" or \"take me to my calendar\". You can type here too.",
        phoneText:
          "Rather talk than tap? Tap me, the square in the middle of your bottom bar, and tell me what you want, like \"approve this one\", \"make the first line shorter\" or \"take me to my calendar\". Tap “Type”, right next to me, to type instead.",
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
        text: "See? The sample post you just approved is already here. Every post you approve ends up on this page, so you can come back any time to read a post again or copy the words.",
      },
    ],
  },
  {
    id: "feedback",
    page: "here",
    spots: [
      {
        at: guide("feedback"),
        title: "Tell us what you think",
        phoneText:
          "See the little speech bubble up at the top? That's “Feedback”. Tap the bubble any time to tell us what's confusing, what's broken, or what you wish I could do. Every note goes straight to the person who builds this app and gets read, and your notes are how the app gets better for you. Even one line helps!",
        text: "See “Feedback”, up at the top? Click “Feedback” any time to tell us what's confusing, what's broken, or what you wish I could do. Every note goes straight to the person who builds this app and gets read, and your notes are how the app gets better for you. Even one line helps!",
      },
    ],
  },
  ...MENU_STOPS,
  {
    id: "teach-me",
    page: "/learning",
    spots: [
      {
        at: "main h1",
        title: "Teach me how you write",
        text: "This is the most important page in the whole app! The more of your writing I read, the more your posts sound like you and not like a robot. A few minutes here makes every post better.",
      },
    ],
  },
  {
    id: "teach-samples",
    page: "/learning",
    spots: [
      {
        at: guide("add-sample"),
        title: "Add your samples here",
        text: "Pick “Caption” or “Blog post”, paste in one post you wrote and loved, then tap “Save this post”. The box empties so you can add the next one. Three to five is perfect. I learn how you sound from them: your words, your humor, your little habits.",
      },
    ],
  },
  {
    id: "teach-voices",
    page: "/learning",
    spots: [
      {
        at: guide("voice-picker"),
        title: "Your voice and client voices",
        text: "Your voice is how you sound on your own pages. On Studio, each client can have a voice of their own too. Pick whose voice you're teaching up here first. Samples you add for a client only shape that client's posts, never yours.",
      },
    ],
  },
  {
    id: "teach-talk",
    page: "/learning",
    spots: [
      {
        at: `${guide("say-sample")} button`,
        title: "Rather talk?",
        text: "No old posts handy? Tap “Say or type something” and tell me about a shoot like you'd tell a friend. I learn from that too, and from every change you make to a post, so your posts sound more like you over time.",
      },
    ],
  },
  {
    id: "calendar",
    page: "/calendar",
    spots: [
      {
        at: "main h1",
        ...(DIRECT_POSTING
          ? {
              title: "Posts that go out on their own",
              text: "Approve a post, pick a day and time, and I'll publish the post for you (that's part of the Studio plan). This calendar shows what's going out and when.",
            }
          : {
              title: "Posts planned ahead",
              text: "Want to post later? After you approve a post, pick a day and time, and I'll remind you when the time comes (that's part of the Studio plan). This calendar shows what you've planned and when.",
            }),
      },
    ],
  },
  {
    id: "plan",
    page: "/plan",
    hostedOnly: true,
    spots: [
      {
        at: guide("plan-cards"),
        title: "Plans, side by side",
        text: "Here's every plan side by side. Pick one with a single tap, and cancel any time right here. The sample shoot we made together doesn't count toward your shoots.",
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
        text: "Pick how much I move around: “Lively” flies around with you, “Calm” stays put down in the bar, and “Quiet” is just a small icon. You can give me a name here too, and pick my voice and our colors just below. I help just as much either way.",
        phoneText:
          "Pick how much I move around: “Lively” flies around with you, “Calm” stays put down in the bar, and “Quiet” is just a small icon. “Settings” comes in short parts: swipe sideways, or tap a name up top, to move between them.",
      },
    ],
  },
  {
    id: "settings-access",
    page: "/settings",
    spots: [
      {
        at: guide("settings-access"),
        title: "Make the app easy on you",
        text: "Make the app work for you: bigger words, a font that's easier to read, more contrast, color-blind safe colors, bigger buttons, a stiller screen, more time to read my bubbles, or me reading everything out loud.",
      },
    ],
  },
  {
    id: "settings-setup",
    page: "/settings",
    spots: [
      {
        at: guide("settings-setup"),
        title: "Set up again",
        text: "Want to go through the setup from the start? Tap “Set up again” and I'll walk you through every choice again, one page at a time.",
      },
    ],
  },
  {
    id: "done",
    page: "/",
    spots: [
      {
        title: "That's the whole tour",
        text: "You just took a shoot from photos all the way to a post. Press “Done” and watch me clear the sample away, so your “Home” is fresh for your own work. Then tap “New shoot” to make a real one. “Take the tour”, in your account menu, shows you all this again.",
      },
    ],
  },
];

/** The tour for phones or for computers, online or on your own computer: the stops for that one, in order. */
export function tourFor(device: TourDevice, hosted = true): TourStop[] {
  return TOUR.filter((stop) => (!stop.only || stop.only === device) && (hosted || !stop.hostedOnly));
}

/** What each page is called, for the line he says before he takes you there. */
const PLACE_NAMES: Record<string, string> = {
  "/": "Home",
  "/new": "New shoot",
  "/approved": "Approved",
  "/learning": "Teach me",
  "/calendar": "Calendar",
  "/settings": "Settings",
  "/replies": "Replies",
  "/results": "Results",
  "/report": "Monthly report",
  "/plan": "Plan",
};

/** A page's name the way he says it: "Teach me", "the sample shoot's page". */
export function placeName(path: string, quote = true): string {
  const name = PLACE_NAMES[path];
  if (name) return quote ? quoted(name) : name;
  return path.startsWith("/projects/") ? "the sample shoot's page" : "the next page";
}

/** A button or page name as he says it: in quotes, so it reads as something on screen, not part of the sentence. */
export function quoted(name: string): string {
  return `\u201c${name}\u201d`;
}

/**
 * What he says before he takes you to another page: exactly where you're
 * going, then what he'll tap to get there (`tap`, as the button reads).
 */
export function goLine(path: string, tap?: string): string {
  const place = placeName(path);
  const lead = `Now I'll take you ${path === "/" ? "back " : ""}to ${place}.`;
  if (!tap) return lead;
  return tap.toLowerCase() === placeName(path, false).toLowerCase() ? `${lead} I'll tap ${quoted(tap)} right here.` : `${lead} I'll tap ${quoted(tap)} to get there.`;
}

/**
 * What he says before he taps one of a page's side-by-side sections open
 * (Settings' tabs, components/SideSections), so the spot he wants to show
 * comes into view.
 */
export function sectionLine(section: string): string {
  return `${quoted(section)} is its own part of this page. I'll tap ${quoted(section)}, up here, to open that part.`;
}

/** What he says when the page he's taking you to is in the account menu, before he opens the menu. */
export function menuFirstLine(path: string): string {
  const place = placeName(path);
  return `Now I'll take you to ${place}. ${place} is in your account menu, so I'll open the menu first.`;
}

/** What he says once the menu is open, before he taps the page's line in the menu. */
export function inMenuLine(path: string, tap: string): string {
  return `There's ${placeName(path)}. I'll tap ${quoted(tap)} to go there.`;
}

/** Fired to open (detail true) or close (false) the account menu while the tour shows what's in the menu. */
export const TOUR_MENU_EVENT = "cc-tour-menu";

/** The address of a stop's page, or null when the stop needs the sample shoot and there isn't one. */
export function pathOf(page: TourPage, shootId: string | null, here: string): string | null {
  if (page === "here") return here;
  if (page !== "shoot") return page;
  return shootId ? `/projects/${shootId}` : null;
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

export { placeGuide, type GuidePlace } from "./beside";
