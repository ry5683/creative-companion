/**
 * The brand's icon set (see the brand guide): a 24px grid, 1.5px outline,
 * round ends, corners bent at 1.5px like the logo. Drawn here, not taken
 * from an icon package, and never another company's logo.
 */

type IconProps = { className?: string };

const base = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  viewBox: "0 0 24 24",
  "aria-hidden": true,
};

/**
 * The logo: two viewfinder corners, you (top-left, in ink) and the
 * companion (bottom-right, in periwinkle). A frame and a pair of quotes.
 */
export function CompanionMark({ className = "h-6 w-6" }: IconProps) {
  return (
    <svg viewBox="0 0 44 44" fill="none" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M8 22V10.5A2.5 2.5 0 0 1 10.5 8H22" stroke="var(--ink)" />
      <path d="M36 22v11.5a2.5 2.5 0 0 1-2.5 2.5H22" stroke="var(--peri)" />
    </svg>
  );
}

/** A carousel post: a square with another behind it. */
export function SocialIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="8" y="4" width="12" height="12" rx="1.5" />
      <path d="M4 8v10.5A1.5 1.5 0 0 0 5.5 20H16" />
    </svg>
  );
}

/** A page of writing. */
export function BlogIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <path d="M9 8h6M9 12h6M9 16h3.5" />
    </svg>
  );
}

/** A tall video frame with a play mark. */
export function ReelIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="7" y="3" width="10" height="18" rx="1.5" />
      <path d="M11 9.5l3.5 2.5-3.5 2.5z" />
    </svg>
  );
}

/** The story: the companion's corners around lines of text. */
export function StoryIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 10V5.5A1.5 1.5 0 0 1 5.5 4H10" />
      <path d="M20 14v4.5a1.5 1.5 0 0 1-1.5 1.5H14" />
      <path d="M8 10.5h8M8 14h5" />
    </svg>
  );
}

export function MicIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </svg>
  );
}

export function CheckIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function ChevronLeftIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

/** Photos. */
export function PhotoStackIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M3 16l5-5 4.5 4.5 3-3L21 18" />
      <path d="M16 9h.01" />
    </svg>
  );
}

export function CloseIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/**
 * Shown while the companion writes: a short stretch of periwinkle travels
 * around the frame. The only animation that loops; it stops for people who
 * turn off motion.
 */
export function ThinkingFrame({ className = "h-9 w-9" }: IconProps) {
  return (
    <svg viewBox="0 0 44 44" fill="none" strokeLinecap="round" aria-hidden className={className}>
      <rect x="8" y="8" width="28" height="28" rx="2.5" stroke="var(--line)" strokeWidth={1} />
      <rect className="cc-trace" x="8" y="8" width="28" height="28" rx="2.5" stroke="var(--peri)" strokeWidth={1.6} pathLength={120} />
      <path d="M8 22V10.5A2.5 2.5 0 0 1 10.5 8H22" stroke="var(--ink)" strokeWidth={3} />
      <path d="M36 22v11.5a2.5 2.5 0 0 1-2.5 2.5H22" stroke="var(--peri)" strokeWidth={3} />
    </svg>
  );
}
