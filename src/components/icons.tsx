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

/** The logo's two corners: yours leads (bolder, reaching forward), the companion's follows. */
export const MARK_YOU = "M7 23V9.5A2.5 2.5 0 0 1 9.5 7H29";
export const MARK_COMPANION = "M37 25v9.5a2.5 2.5 0 0 1-2.5 2.5H25";

/**
 * The logo: two viewfinder corners, a frame and a pair of quotes. Yours
 * (top-left, in ink) is bolder and its top arm reaches forward; the
 * companion's (bottom-right, in periwinkle) is thinner and follows.
 * "small" draws heavier lines so the thin one never disappears (top bar,
 * menus). "draw" plays the draw-in, used only on the sign-in page.
 */
export function CompanionMark({
  className = "h-6 w-6",
  size = "small",
  draw = false,
}: IconProps & { size?: "small" | "large"; draw?: boolean }) {
  const you = size === "small" ? 6 : 4.5;
  const companion = size === "small" ? 4 : 2.25;
  return (
    <svg viewBox="0 0 44 44" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path className={draw ? "cc-mark-you" : undefined} pathLength={40} d={MARK_YOU} stroke="var(--ink)" strokeWidth={you} />
      <path className={draw ? "cc-mark-companion" : undefined} pathLength={30} d={MARK_COMPANION} stroke="var(--peri)" strokeWidth={companion} />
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

/** Send what was typed: an arrow up. */
export function SendIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />
    </svg>
  );
}

/** Stop listening: a rounded square. */
export function StopIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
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
 * Shown while the companion works: the logo's two corners spin clockwise,
 * fast then slow, over and over. While fast they draw in towards each
 * other; as they slow they settle back. The only animation that loops; for
 * people who turn off motion it is the still logo.
 */
export function ThinkingFrame({ className = "h-9 w-9" }: IconProps) {
  return (
    <svg viewBox="0 0 44 44" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <g className="cc-spin">
        <path className="cc-spin-you" d={MARK_YOU} stroke="var(--ink)" strokeWidth={6} />
        <path className="cc-spin-companion" d={MARK_COMPANION} stroke="var(--peri)" strokeWidth={4} />
      </g>
    </svg>
  );
}

/** Copy. */
export function CopyIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="8" y="8" width="12" height="12" rx="1.5" /><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
    </svg>
  );
}

/** Write it again. */
export function RetryIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 4v4h-4" />
    </svg>
  );
}

/** Edit or rename. */
export function EditIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 20l.9-3.8L16 5.1a2 2 0 0 1 2.9 2.9L7.8 19.1z" />
    </svg>
  );
}

/** Export. */
export function ExportIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 15V4M8 8l4-4 4 4" /><path d="M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14" />
    </svg>
  );
}

/** Delete. */
export function DeleteIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
  );
}

/** Undo. */
export function UndoIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M9 14L4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" />
    </svg>
  );
}

/** Review part by part: the notes icon. */
export function PartsIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 7h10M4 12h7M4 17h5" /><path d="M14 20l.8-3.4 5-5a1.4 1.4 0 0 1 2 2l-5 5z" />
    </svg>
  );
}

/** Your account. */
export function AccountIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

/** What the companion learned. */
export function LearnIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15" /><path d="M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" strokeDasharray="1.5 2.5" />
    </svg>
  );
}

/** Brand voice. */
export function BrandVoiceIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" />
    </svg>
  );
}

/** Privacy. */
export function PrivacyIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="5" y="10" width="14" height="10" rx="1.5" /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** Talk back: a speaker, with sound waves, or a cross when muted. */
export function SpeakerIcon({ className = "h-4 w-4", muted = false }: IconProps & { muted?: boolean }) {
  return (
    <svg {...base} className={className}>
      <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
      {muted ? <path d="M16 10l4 4M20 10l-4 4" /> : <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" />}
    </svg>
  );
}

/** Help and the guided tour: a signpost. */
export function TourIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 3v18M12 5h6l2 2.5L18 10h-6M12 12H6l-2 2.5L6 17h6" />
    </svg>
  );
}

/** Send feedback: a speech bubble. */
export function FeedbackIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4 3.5V16H5.5A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z" /><path d="M8 9.5h8M8 12.5h5" />
    </svg>
  );
}

/** Sign out. */
export function SignOutIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" /><path d="M14 8l4 4-4 4M18 12H9" />
    </svg>
  );
}

/** Following an editing session. */
export function FollowIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 12h12M12 7l5 5-5 5" />
    </svg>
  );
}

/** A video timeline. */
export function TimelineIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3 7h9M3 12h18M3 17h6M15 4v16" />
    </svg>
  );
}
