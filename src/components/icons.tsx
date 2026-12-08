/**
 * The brand's icon set (see the brand guide): a 24px grid, 1.5px outline,
 * round ends, corners rounded at 1.5px. Drawn here, not taken
 * from an icon package, and never another company's logo.
 */

import { useId } from "react";
import { COMPANION_AT, ideaRect, MOAT_RECT, OVERLAP, SQUARE, SQUARE_R, YOU_AT } from "@/lib/mark";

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
 * The logo: two rounded squares, yours (bottom-left, your color) and the
 * companion's (top-right, its color). Where they overlap, a moat is cut out
 * of both and the idea square sits inside it. "idea" scales the idea square
 * (0 hides it). "draw" plays the arrival used on the sign-in page: the
 * squares slide together, then the idea pops. "thinking" shrinks the idea
 * and marches a dashed outline around it.
 */
export function CompanionMark({
  className = "h-6 w-6",
  idea = 1,
  draw = false,
  thinking = false,
}: IconProps & { idea?: number; draw?: boolean; thinking?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const i = ideaRect(thinking ? 0.5 : idea);
  const square = (p: { x: number; y: number }, fill: string, shadow: number, cls?: string) => (
    <g className={cls}>
      <rect x={p.x} y={p.y + 3} width={SQUARE} height={SQUARE} rx={SQUARE_R} fill="#000" opacity={shadow} />
      <rect x={p.x} y={p.y} width={SQUARE} height={SQUARE} rx={SQUARE_R} fill={`url(#${id}${fill})`} />
      <rect x={p.x} y={p.y} width={SQUARE} height={SQUARE} rx={SQUARE_R} fill={`url(#${id}h)`} />
    </g>
  );
  const lit = (key: string, color: string) => (
    <linearGradient id={`${id}${key}`} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" style={{ stopColor: `color-mix(in srgb, ${color}, #fff 16%)` }} />
      <stop offset="1" style={{ stopColor: `color-mix(in srgb, ${color}, #000 12%)` }} />
    </linearGradient>
  );
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={className}>
      <defs>
        {lit("y", "var(--you)")}
        {lit("c", "var(--comp)")}
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".36" />
          <stop offset=".08" stopColor="#fff" stopOpacity=".2" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120">
          <rect x="-10" y="-10" width="120" height="120" fill="#fff" />
          <rect x={MOAT_RECT.x} y={MOAT_RECT.y} width={MOAT_RECT.size} height={MOAT_RECT.size} rx={SQUARE_R} fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#${id}m)`}>
        {square(YOU_AT, "y", 0.16, draw ? "cc-mark-you" : undefined)}
        {square(COMPANION_AT, "c", 0.2, draw ? "cc-mark-companion" : undefined)}
      </g>
      {i.size > 0.5 && (
        <g className={draw ? "cc-mark-idea" : undefined}>
          <rect x={i.x} y={i.y} width={i.size} height={i.size} rx={i.rx} fill="var(--ink)" />
          <rect x={i.x} y={i.y} width={i.size} height={i.size} rx={i.rx} fill={`url(#${id}h)`} />
        </g>
      )}
      {thinking && (
        <rect
          className="cc-mark-think"
          x={OVERLAP.x + 0.5}
          y={OVERLAP.y + 0.5}
          width={OVERLAP.size - 1}
          height={OVERLAP.size - 1}
          rx={5}
          fill="none"
          stroke="var(--ink)"
          strokeWidth={1.8}
          strokeDasharray="3 3"
        />
      )}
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
 * Shown while the companion works: the mark thinking, a small idea inside a
 * dashed outline that marches around it. For people who turn off motion it
 * holds still.
 */
export function ThinkingFrame({ className = "h-9 w-9" }: IconProps) {
  return <CompanionMark className={className} thinking />;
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

/** The guided tour: a signpost. */
export function TourIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 3v18M12 5h6l2 2.5L18 10h-6M12 12H6l-2 2.5L6 17h6" />
    </svg>
  );
}

/** Help: a question mark in a circle. */
export function HelpIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01" />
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

/** Settings: three sliders. */
export function SettingsIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="17" r="2" />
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

/** New: a plus. */
export function PlusIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** Home: a simple house. */
export function HomeIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 11l8-6.5 8 6.5" /><path d="M6 9.5V19a1 1 0 0 0 1 1h3.5v-5h3v5H17a1 1 0 0 0 1-1V9.5" />
    </svg>
  );
}

/** Approved posts: a square with a tick. */
export function ApprovedIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8.5 12.5l2.5 2.5 4.5-5" />
    </svg>
  );
}

/** Type instead of talking: a keyboard. */
export function KeyboardIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
    </svg>
  );
}

/** Always on ("Hey Companion"): a dot sending out waves both ways, like a live signal. */
export function AlwaysOnIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="12" cy="12" r="2" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
    </svg>
  );
}

/** Calendar: a page with two rings and a dot for the day. */
export function CalendarIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3.75" y="5" width="16.5" height="15.25" rx="2" />
      <path d="M3.75 9.75h16.5M8 3.25v3.5M16 3.25v3.5" />
      <circle cx="12" cy="14.75" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Plan: a card, for your plan and billing. */
export function PlanIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3.25" y="5.5" width="17.5" height="13" rx="2" />
      <path d="M3.25 9.75h17.5M7 15h3.5" />
    </svg>
  );
}

/** Replies: two speech bubbles. */
export function RepliesIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 5.5h10a1.5 1.5 0 0 1 1.5 1.5v5.5A1.5 1.5 0 0 1 14 14H8.5L5 16.75V14H4a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 4 5.5Z" />
      <path d="M18 9.25h1.5A1.5 1.5 0 0 1 21 10.75v5.5a1.5 1.5 0 0 1-1.5 1.5H19v2.5l-3.25-2.5H11a1.5 1.5 0 0 1-1.5-1.5" />
    </svg>
  );
}

/** Link out: a box with an arrow leaving it. */
export function OpenIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M13.5 4.5h6v6M19.5 4.5l-8 8M17.5 13.5v4.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V8A1.5 1.5 0 0 1 6 6.5h4.5" />
    </svg>
  );
}

/** Results: three bars rising. */
export function ResultsIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M5 19.5V14M12 19.5V9M19 19.5V4.5M3.5 19.5h17" />
    </svg>
  );
}

/** Notifications: a bell. */
export function BellIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.75H5l1.5-1.75Z" />
      <path d="M10 20.5a2.1 2.1 0 0 0 4 0" />
    </svg>
  );
}

/** Download: an arrow into a tray. */
export function DownloadIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 4v11M7.5 10.75 12 15.25l4.5-4.5M4.5 16.5v2A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-2" />
    </svg>
  );
}

/** A folder: your shoot groups (Organize shoots). */
export function FolderIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.38a1.5 1.5 0 0 1 1.06.44L11.5 8h8A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
    </svg>
  );
}
