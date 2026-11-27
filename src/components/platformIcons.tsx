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
