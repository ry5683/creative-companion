/**
 * The action icons each platform shows under a post, drawn to match their
 * shapes, so a preview reads like the real feed. They are the platforms'
 * everyday controls (like, comment, share), not their logos.
 */

type GlyphProps = { className?: string };

const line = (className: string, strokeWidth = 1.8) => ({
  fill: "none",
  stroke: "currentColor",
  strokeWidth,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  viewBox: "0 0 24 24",
  "aria-hidden": true,
  className,
});

/* ---------------------------------------------------------- shared */

export function HeartGlyph({ className = "h-6 w-6" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M12 20.3s-8.2-4.7-8.2-10.6A4.5 4.5 0 0 1 12 7.2a4.5 4.5 0 0 1 8.2 2.5c0 5.9-8.2 10.6-8.2 10.6z" />
    </svg>
  );
}

export function PaperPlaneGlyph({ className = "h-6 w-6" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M21.5 3L9.6 10.3" />
      <path d="M21.5 3H2.8l6.8 7.3 2.5 9.9L21.5 3z" />
    </svg>
  );
}

export function BookmarkGlyph({ className = "h-6 w-6" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M19.5 21L12 14l-7.5 7V3.5h15V21z" />
    </svg>
  );
}

/** Two arrows chasing round a rounded square: Instagram's and Threads' repost. */
export function RoundRepostGlyph({ className = "h-6 w-6" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M17 2.5l3.5 3.5L17 9.5" />
      <path d="M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5" />
      <path d="M7 21.5L3.5 18 7 14.5" />
      <path d="M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5" />
    </svg>
  );
}

export function MoreGlyph({ className = "h-5 w-5" }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

/** "Public": the globe beside the time on Facebook and LinkedIn. */
export function GlobeGlyph({ className = "h-3 w-3" }: GlyphProps) {
  return (
    <svg {...line(className, 2)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" />
    </svg>
  );
}

/* -------------------------------------------------------- Instagram */

/** Instagram's comment: a round bubble with its tail at the bottom right. */
export function InstagramCommentGlyph({ className = "h-6 w-6" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M20.66 17A10 10 0 1 0 17.07 20.62L22 22z" />
    </svg>
  );
}

/* ------------------------------------------------------------------ X */

/** X's reply: a rounded bubble with a short tail at the bottom left. */
export function XReplyGlyph({ className = "h-[18px] w-[18px]" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M9.5 4h5a7 7 0 0 1 0 14H12l-5 3.5V17.3A7 7 0 0 1 9.5 4z" />
    </svg>
  );
}

/** X's repost: two square arrows, one up the left, one down the right. */
export function XRepostGlyph({ className = "h-[18px] w-[18px]" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M2.5 8L6 4.5 9.5 8" />
      <path d="M6 4.5V15a3 3 0 0 0 3 3h4.5" />
      <path d="M21.5 16L18 19.5 14.5 16" />
      <path d="M18 19.5V9a3 3 0 0 0-3-3h-4.5" />
    </svg>
  );
}

/** X's views: rising bars. */
export function XViewsGlyph({ className = "h-[18px] w-[18px]" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M4.5 20v-6M9.5 20V4M14.5 20v-9M19.5 20v-13" />
    </svg>
  );
}

/** X's share: an arrow rising out of a tray. */
export function XShareGlyph({ className = "h-[18px] w-[18px]" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M12 3.5V15M7.5 8L12 3.5 16.5 8" />
      <path d="M4.5 14.5V19a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4.5" />
    </svg>
  );
}

/* ------------------------------------------------------------ Threads */

/** Threads' reply: a round bubble with its tail at the bottom left. */
export function ThreadsReplyGlyph({ className = "h-5 w-5" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1-4.4A8.5 8.5 0 1 1 20.5 12z" />
    </svg>
  );
}

/* ------------------------------------------- Facebook and LinkedIn */

export function ThumbsUpGlyph({ className = "h-5 w-5" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M7 10.5V20H3.5v-9.5H7z" />
      <path d="M7 10.5l4.2-6.8a1.8 1.8 0 0 1 3.3 1.2L13.8 9.5h5.4a1.8 1.8 0 0 1 1.8 2.1l-1.3 6.9A1.8 1.8 0 0 1 17.9 20H7" />
    </svg>
  );
}

/** Facebook's comment: a wide rounded bubble. */
export function FacebookCommentGlyph({ className = "h-5 w-5" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M12 4c5 0 9 3.4 9 7.5S17 19 12 19c-1 0-2-.1-2.9-.4L4.5 20.5l1.3-3.6C4.1 15.5 3 13.6 3 11.5 3 7.4 7 4 12 4z" />
    </svg>
  );
}

/** Facebook's share: an arrow curving forward. */
export function FacebookShareGlyph({ className = "h-5 w-5" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M13.5 5l7.5 7-7.5 7v-4C8.5 15 5.5 16.5 3 20c.8-5.5 4-10 10.5-11V5z" />
    </svg>
  );
}

/** LinkedIn's comment: a squared bubble with two lines of text. */
export function LinkedInCommentGlyph({ className = "h-5 w-5" }: GlyphProps) {
  return (
    <svg {...line(className)}>
      <path d="M4 4.5h16v11.5H9.5L4 20.5v-16z" />
      <path d="M8 9h8M8 12.5h5" />
    </svg>
  );
}

/* ------------------------------------------------------- brand marks */

/**
 * The platforms' own marks, as vector paths from Simple Icons
 * (https://simpleicons.org, CC0: free to copy with no credit). CC0 covers the
 * drawing only: each mark is still its company's trademark, so how it may be
 * shown is set by that company's brand rules, kept in BRAND_RULES below.
 * Never recolor, redraw, outline, rotate or animate them, and never use one
 * as part of our own logo or icon.
 */
export const BRAND_PATHS = {
  instagram: "M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077",
  facebook: "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z",
  x: "M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z",
  threads: "M18.263 11.097c-.03-3.486-1.92-5.586-5.111-5.586-2.13 0-3.922.963-4.863 2.499l2.062 1.438c.535-.843 1.272-1.543 2.628-1.543 1.528 0 2.318.85 2.544 2.431a15 15 0 0 0-2.236-.173c-4.125 0-6.068 1.867-6.068 4.336s1.943 3.99 4.804 3.99c3.139 0 5.013-2.115 5.781-4.735.798.361 1.348 1.204 1.348 2.47 0 3.387-3.907 5.232-7.22 5.232-4.885 0-8.077-3.207-8.077-8.424 0-6.392 4.223-10.487 9.9-10.487 3.808 0 5.69 1.671 6.97 3.914l2.108-1.475C21.44 2.078 18.331 0 13.663 0 6.227 0 1.168 5.277 1.168 12.934c0 7 4.953 11.066 10.856 11.066 4.878 0 9.809-2.846 9.809-7.716 0-2.545-1.46-4.231-3.569-5.187m-6.33 4.855c-1.077 0-2.026-.512-2.026-1.453 0-1.483 1.822-1.934 3.606-1.934.678 0 1.34.045 1.927.173-.422 1.927-1.671 3.215-3.508 3.214Z",
  linkedin: "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z",
  tiktok: "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z",
  bluesky: "M5.202 2.857C7.954 4.922 10.913 9.11 12 11.358c1.087-2.247 4.046-6.436 6.798-8.501C20.783 1.366 24 .213 24 3.883c0 .732-.42 6.156-.667 7.037-.856 3.061-3.978 3.842-6.755 3.37 4.854.826 6.089 3.562 3.422 6.299-5.065 5.196-7.28-1.304-7.847-2.97-.104-.305-.152-.448-.153-.327 0-.121-.05.022-.153.327-.568 1.666-2.782 8.166-7.847 2.97-2.667-2.737-1.432-5.473 3.422-6.3-2.777.473-5.899-.308-6.755-3.369C.42 10.04 0 4.615 0 3.883c0-3.67 3.217-2.517 5.202-1.026",
  pinterest: "M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z",
  // Not Google's mark: Google's "G" may only be shown in its full colors, with permission. This is our own
  // drawing of a shopfront, standing for a Google Business Profile, in the same one-color style.
  google: "M3.2 3h17.6l1.7 5.6a2.9 2.9 0 0 1-5.3 1.9 2.9 2.9 0 0 1-5.2 0 2.9 2.9 0 0 1-5.2 0 2.9 2.9 0 0 1-5.3-1.9zM4 13.2V21h6v-6h4v6h6v-7.8z",
} as const;

export type Brand = keyof typeof BRAND_PATHS;

/**
 * What each platform's brand guidelines allow (checked Dec 8, 2026):
 * - color: the only colors we may show the mark in. "currentColor" is the
 *   text color, which is near black or near white, the plain one-color
 *   version every platform allows.
 * - knockout: the white the letter inside the mark must be. Facebook's "f"
 *   and LinkedIn's "in" are white, never see-through, so on a dark page we
 *   paint the white in behind the cut-out letters.
 * - minPx: the smallest size the platform allows on screen.
 * - clear: empty space to keep around it, as a share of its size.
 */
export const BRAND_RULES: Record<Brand, { name: string; color: string; knockout?: "circle" | "square"; minPx: number; clear: number; guide: string }> = {
  // "You can change the glyph to any solid color"; black or white recommended. Never the homemade gradient. Min 29x29, clear space half its size.
  instagram: { name: "Instagram", color: "currentColor", minPx: 29, clear: 0.5, guide: "https://about.meta.com/brand/resources/instagram/icons" },
  // Facebook Blue with a white "f" (never transparent). Min 16px wide, clear space a quarter of its width.
  facebook: { name: "Facebook", color: "#0866FF", knockout: "circle", minPx: 16, clear: 0.25, guide: "https://www.meta.com/brand/resources/facebook/logo/" },
  // Black or white only.
  x: { name: "X", color: "currentColor", minPx: 16, clear: 0.25, guide: "https://about.twitter.com/en/who-we-are/brand-toolkit" },
  // Shown in black or white; clear space a quarter of its width.
  threads: { name: "Threads", color: "currentColor", minPx: 16, clear: 0.25, guide: "https://www.meta.com/brand/resources/threads/" },
  // LinkedIn Blue, black or white; the "in" is white. Min 21px tall on screen.
  linkedin: { name: "LinkedIn", color: "#0A66C2", knockout: "square", minPx: 21, clear: 0.25, guide: "https://brand.linkedin.com/content/brand/global/en_us/index/visual-identity/logo" },
  // The one-color (black or white) version, never TikTok's cyan and red.
  tiktok: { name: "TikTok", color: "currentColor", minPx: 16, clear: 0.25, guide: "https://developers.tiktok.com/doc/getting-started-design-guidelines" },
  // Bluesky's butterfly blue. Bluesky has published no logo rules yet, so the same care as the rest.
  bluesky: { name: "Bluesky", color: "#1185FE", minPx: 16, clear: 0.25, guide: "https://bsky.social" },
  // Pinterest red, or black or white; never redrawn or shown smaller than 16px on screen.
  pinterest: { name: "Pinterest", color: "#E60023", minPx: 16, clear: 0.25, guide: "https://business.pinterest.com/brand-guidelines/" },
  // Our own shopfront (see BRAND_PATHS), in the text color: no Google trademark is shown.
  google: { name: "Google Business", color: "currentColor", minPx: 16, clear: 0.25, guide: "https://about.google/brand-resource-center/" },
};

/** Whether a platform's mark may be shown at this size (in CSS pixels at the usual text size). */
export function brandMarkFits(brand: Brand, size: number): boolean {
  return size >= BRAND_RULES[brand].minPx;
}

/**
 * A platform's mark, shown the way its brand rules allow.
 *
 * size is the size you'd like, in pixels at the usual text size (it grows
 * with the Text size setting, and with Bigger buttons inside a button).
 * When that is below the platform's minimum, tooSmall says what happens:
 * - "grow" (the default, for a mark on its own): it grows to the minimum;
 * - "hide" (the platform's name is written beside it): it's left out;
 * - "word" (no name beside it): the platform's name is written instead.
 * row lists every platform shown in the same row of chips or list. If any
 * of them can't be shown at this size, none are, so a row never mixes
 * logos and bare names. A mark with words beside it keeps the clear space
 * its rules ask for.
 */
export function BrandMark({
  brand,
  size = 16,
  tooSmall = "grow",
  row,
  className = "",
}: {
  brand: Brand;
  size?: number;
  tooSmall?: "grow" | "hide" | "word";
  row?: readonly Brand[];
  className?: string;
}) {
  const rule = BRAND_RULES[brand];
  const fits = (row ?? [brand]).every((b) => brandMarkFits(b, size)) && brandMarkFits(brand, size);
  if (!fits) {
    if (tooSmall === "hide") return null;
    if (tooSmall === "word") return <span aria-hidden className={`shrink-0 ${className}`}>{rule.name}</span>;
    size = Math.max(size, rule.minPx);
  }
  // Clear space beside words, less the small gap the rows around it already leave.
  const room = tooSmall === "grow" ? 0 : Math.max(0, size * rule.clear - 6);
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={`cc-brand-mark shrink-0 ${className}`}
      style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, minWidth: rule.minPx, minHeight: rule.minPx, marginInline: room || undefined }}
    >
      {rule.knockout === "circle" && <circle cx="12" cy="12" r="10.5" fill="#fff" />}
      {rule.knockout === "square" && <rect x="2" y="2" width="20" height="20" rx="1" fill="#fff" />}
      <path fill={rule.color} d={BRAND_PATHS[brand]} />
    </svg>
  );
}
