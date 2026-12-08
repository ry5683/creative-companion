/**
 * The app's own icon set, drawn for Creative Companion (not taken from an
 * icon package, so there is no license to follow and nothing to credit).
 *
 * The style comes from the logo, two rounded squares with an idea between them:
 * - a 24px grid with a 1.75px outline, round ends and round joins;
 * - boxes have soft corners (3 to 4px), like the squares in the mark;
 * - circles become rounded squares where the meaning allows (your head, the
 *   help badge, slider knobs, the day on the calendar);
 * - many icons carry one small solid square, "the idea": the photo's sun,
 *   the house's door, the lock's keyhole. It is drawn by <Idea>, filled with
 *   --cc-icon-idea, which is the text color unless a place sets it (the
 *   page you're on in the navigation paints it in your color).
 *
 * Every icon has the class "cc-icon", so the Bigger buttons setting can
 * grow them with the buttons they sit in (globals.css, --cc-icon-scale).
 * Icons are decoration: the button or link around them carries the words.
 *
 * Platform logos are not here: see platformIcons.tsx and its BrandMark.
 */

import { useId, type ReactNode } from "react";
import { COMPANION_AT, ideaRect, MOAT_RECT, OVERLAP, SQUARE, SQUARE_R, YOU_AT } from "@/lib/mark";

type IconProps = { className?: string };

/** The frame every icon shares: the grid, the outline and the class. */
function Icon({ className, children }: { className: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`cc-icon ${className}`}
    >
      {children}
    </svg>
  );
}

/** The idea: a small solid rounded square, the brand's signature in each icon. */
function Idea({ x, y, size = 4 }: { x: number; y: number; size?: number }) {
  return <rect className="cc-icon-idea" x={x} y={y} width={size} height={size} rx={size * 0.28} fill="var(--cc-icon-idea, currentColor)" stroke="none" />;
}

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

/** A carousel post: a square with another behind it, and the idea on the front one. */
export function SocialIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="8" y="3.5" width="12.5" height="12.5" rx="3.5" />
      <path d="M4 8v9a3 3 0 0 0 3 3h9" />
      <Idea x={12.25} y={7.75} />
    </Icon>
  );
}

/** A page of writing: a picture block (the idea) and two lines. */
export function BlogIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="4.5" y="3" width="15" height="18" rx="3.5" />
      <Idea x={8} y={6.5} />
      <path d="M8 14h8M8 17.5h5" />
    </Icon>
  );
}

/** A tall video frame with a play mark. */
export function ReelIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="6" y="2.75" width="12" height="18.5" rx="3.5" />
      <path d="M10.5 9.25v5.5l4.25-2.75z" fill="currentColor" />
    </Icon>
  );
}

/** The story: the companion's corners around lines of text. */
export function StoryIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 10V7a3 3 0 0 1 3-3h3" />
      <path d="M20 14v3a3 3 0 0 1-3 3h-3" />
      <path d="M8 10.5h8M8 14h5" />
    </Icon>
  );
}

export function MicIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="8.75" y="2.75" width="6.5" height="11.5" rx="3.25" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </Icon>
  );
}

/** Send what was typed: an arrow up. */
export function SendIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />
    </Icon>
  );
}

/** Stop listening: a solid rounded square, the shape of the mark. */
export function StopIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="3" fill="currentColor" />
    </Icon>
  );
}

export function CheckIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  );
}

export function ChevronLeftIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M15 5l-7 7 7 7" />
    </Icon>
  );
}

export function ChevronRightIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M9 5l7 7-7 7" />
    </Icon>
  );
}

export function ChevronDownIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 9l7 7 7-7" />
    </Icon>
  );
}

/** Play a video: a solid triangle with soft corners. */
export function PlayIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M8.5 5.75v12.5L18.5 12z" fill="currentColor" strokeWidth={2} />
    </Icon>
  );
}

/** More: three small squares in a row. */
export function MoreIcon({ className = "h-5 w-5" }: IconProps) {
  return (
    <Icon className={className}>
      <Idea x={3.75} y={10.25} size={3.5} />
      <Idea x={10.25} y={10.25} size={3.5} />
      <Idea x={16.75} y={10.25} size={3.5} />
    </Icon>
  );
}

/** Photos: a frame with hills, and the idea for the sun. */
export function PhotoStackIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3" y="4.5" width="18" height="15" rx="3.5" />
      <path d="M3.5 16.5l4.5-4.5 4.5 4.5 3-3 5 5" />
      <Idea x={14.5} y={7.5} size={3.5} />
    </Icon>
  );
}

export function CloseIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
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

/** Copy: two overlapping rounded squares. */
export function CopyIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="8.5" y="8.5" width="12" height="12" rx="3" />
      <path d="M15.5 8.5V6.5a3 3 0 0 0-3-3h-6a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h2" />
    </Icon>
  );
}

/** Write it again: a circling arrow. */
export function RetryIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <path d="M19.5 4v4h-4" />
    </Icon>
  );
}

/** Edit or rename: a pencil. */
export function EditIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 20l.9-3.8L15.6 5.5a2.1 2.1 0 0 1 3 3L7.8 19.1z" />
      <path d="M13.5 7.5l3 3" />
    </Icon>
  );
}

/** Delete: a bin with soft corners. */
export function DeleteIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 7h16M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2" />
      <path d="M6.25 7l.85 11.15A2.5 2.5 0 0 0 9.6 20.5h4.8a2.5 2.5 0 0 0 2.5-2.35L17.75 7" />
    </Icon>
  );
}

/** Undo: an arrow turning back. */
export function UndoIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
    </Icon>
  );
}

/** Review part by part: notes with a pencil. */
export function PartsIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 7h10M4 12h7M4 17h5" />
      <path d="M14 20l.8-3.4 5-5a1.4 1.4 0 0 1 2 2l-5 5z" />
    </Icon>
  );
}

/** Your account: a rounded-square head, like the companion's, over shoulders. */
export function AccountIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="8" y="3.5" width="8" height="8" rx="2.75" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </Icon>
  );
}

/** What the companion learned: its corners closing around an idea (one corner still dotted, still learning). */
export function LearnIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 9V7a3 3 0 0 1 3-3h2M15 4h2a3 3 0 0 1 3 3v2M20 15v2a3 3 0 0 1-3 3h-2" />
      <path d="M9 20H7a3 3 0 0 1-3-3v-2" strokeDasharray="1.5 2.5" />
      <Idea x={10} y={10} />
    </Icon>
  );
}

/** Privacy: a lock with a square keyhole. */
export function PrivacyIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="4.75" y="10" width="14.5" height="10.5" rx="3" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      <Idea x={10.25} y={13.5} size={3.5} />
    </Icon>
  );
}

/** Talk back: a speaker, with sound waves, or a cross when muted. */
export function SpeakerIcon({ className = "h-4 w-4", muted = false }: IconProps & { muted?: boolean }) {
  return (
    <Icon className={className}>
      <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
      {muted ? <path d="M16 10l4 4M20 10l-4 4" /> : <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" />}
    </Icon>
  );
}

/** The guided tour: a signpost. */
export function TourIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 3v18M12 5h5.5l2.5 2.5-2.5 2.5H12M12 12H6.5L4 14.5 6.5 17H12" />
    </Icon>
  );
}

/** Help: a question mark in a rounded square. */
export function HelpIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3.25" y="3.25" width="17.5" height="17.5" rx="5" />
      <path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6" />
      <Idea x={10.6} y={15.9} size={2.8} />
    </Icon>
  );
}

/** Send feedback: a speech bubble holding an idea. */
export function FeedbackIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M7 4.5h10a3 3 0 0 1 3 3v5.5a3 3 0 0 1-3 3h-6l-4 3.5V16a3 3 0 0 1-3-3V7.5a3 3 0 0 1 3-3z" />
      <Idea x={10} y={8.25} />
    </Icon>
  );
}

/** Settings: three sliders with square knobs. */
export function SettingsIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 7h8M18 7h2M4 12h2.5M12.5 12H20M4 17h10" />
      <Idea x={13} y={5} />
      <Idea x={7.5} y={10} />
      <Idea x={15} y={15} />
    </Icon>
  );
}

/** Sign out: an arrow leaving a door. */
export function SignOutIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M10 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h3" />
      <path d="M14 8l4 4-4 4M18 12H9" />
    </Icon>
  );
}

/** Following an editing session: an arrow forward. */
export function FollowIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 12h12M12 7l5 5-5 5" />
    </Icon>
  );
}

/** A video timeline: tracks and a playhead topped with the idea. */
export function TimelineIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M3 8h8M3 13h18M3 18h6M15 7.5V21" />
      <Idea x={13} y={2.75} />
    </Icon>
  );
}

/** New: a plus. */
export function PlusIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

/** Home: a house with soft corners and the idea for its door. */
export function HomeIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M3.5 11.25 12 4.5l8.5 6.75" />
      <path d="M5.75 9.75v8a2.75 2.75 0 0 0 2.75 2.75h7a2.75 2.75 0 0 0 2.75-2.75v-8" />
      <Idea x={10} y={13.5} />
    </Icon>
  );
}

/** Approved posts: a rounded square with a tick. */
export function ApprovedIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3.75" y="3.75" width="16.5" height="16.5" rx="4.5" />
      <path d="M8.25 12.5l2.75 2.75 4.75-5.25" />
    </Icon>
  );
}

/** Type instead of talking: a keyboard with square keys. */
export function KeyboardIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="2.75" y="5.5" width="18.5" height="13" rx="3" />
      <Idea x={6} y={8.75} size={2.5} />
      <Idea x={10.75} y={8.75} size={2.5} />
      <Idea x={15.5} y={8.75} size={2.5} />
      <path d="M7.5 15h9" />
    </Icon>
  );
}

/** Always on ("Hey Companion"): the idea sending out waves both ways, like a live signal. */
export function AlwaysOnIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <Idea x={10} y={10} />
      <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
    </Icon>
  );
}

/** Calendar: a page with two rings and the idea for the day. */
export function CalendarIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3.5" />
      <path d="M3.5 9.75h17M8 3.25v3.5M16 3.25v3.5" />
      <Idea x={10} y={12.75} />
    </Icon>
  );
}

/** Plan: a card, for your plan and billing, with its chip. */
export function PlanIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3" y="5.25" width="18" height="13.5" rx="3" />
      <path d="M3 9.75h18M11.5 15h3.5" />
      <Idea x={6.5} y={13.25} size={3.5} />
    </Icon>
  );
}

/** Admin board: a dashboard of tiles, one of them the idea. */
export function AdminIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3.5" y="3.5" width="7.5" height="9" rx="2" />
      <rect x="13" y="3.5" width="7.5" height="5" rx="2" />
      <rect x="3.5" y="14.5" width="7.5" height="6" rx="2" />
      <rect x="13" y="10.5" width="7.5" height="10" rx="2" />
      <Idea x={15.25} y={13.75} size={3} />
    </Icon>
  );
}

/** Replies: two speech bubbles. */
export function RepliesIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 5h8.5a2.5 2.5 0 0 1 2.5 2.5v4A2.5 2.5 0 0 1 13.5 14H8.75L5.5 16.75V14H5a2.5 2.5 0 0 1-2.5-2.5v-4A2.5 2.5 0 0 1 5 5z" />
      <path d="M18.5 9.25h.5a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5h-.25v2.5l-3.25-2.5H12a2.5 2.5 0 0 1-2.5-2.25" />
    </Icon>
  );
}

/** Link out: a box with an arrow leaving it. */
export function OpenIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M13.5 4.5h6v6M19.5 4.5l-8 8" />
      <path d="M17.5 13.5v3a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3h3" />
    </Icon>
  );
}

/** Results: three bars rising, the tallest topped with the idea. */
export function ResultsIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5.5 20v-5.5M12 20v-9M18.5 20v-9.5M3.5 20h17" />
      <Idea x={16.5} y={3.5} />
    </Icon>
  );
}

/** Notifications: a bell. */
export function BellIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.75H5l1.5-1.75Z" />
      <path d="M10 20.5a2.1 2.1 0 0 0 4 0" />
    </Icon>
  );
}

/** Download: an arrow into a tray. */
export function DownloadIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 4v11M7.5 10.75 12 15.25l4.5-4.5" />
      <path d="M4.5 15.5v2a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-2" />
    </Icon>
  );
}

/** A folder: your shoot groups (Organize shoots). */
export function FolderIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M3 8a2.5 2.5 0 0 1 2.5-2.5h3.4a2 2 0 0 1 1.4.6l1.7 1.65h6.5A2.5 2.5 0 0 1 21 10.25v7.25a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z" />
    </Icon>
  );
}
