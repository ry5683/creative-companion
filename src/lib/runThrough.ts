import type { ScheduledStatus } from "./social/accounts";
import type { ProjectSummary } from "./types";

/**
 * The daily run-through: on the first open of the day, Home's "Today" card
 * says what needs you ("2 shoots ready, Thursday is empty, 4 replies
 * waiting"), each line one tap from doing it, and he says it out loud when
 * Read aloud is on (components/DailyRunThrough.tsx). Worked out here from
 * what Home already loads: no AI call, so it costs nothing. Pure, so the
 * rules can be tested.
 */

export interface RunLine {
  id: "leads" | "ready" | "review" | "writing" | "planned" | "replies" | "empty";
  /** What needs you, as one short sentence. */
  text: string;
  /** The one tap: a page to open, or a part of Home to glide to (`#id`). */
  action: { label: string; href: string };
}

export interface RunInputs {
  projects: ProjectSummary[];
  /** Planned posts whose time came and wait for you (Calendar's "Ready for you"). */
  plannedWaiting?: { waiting: number; first: string | null } | null;
  /** Comments and messages to answer (Studio), with people asking to book or buy. */
  replies?: { waiting: number; leads: number } | null;
  /** Posts on the calendar, when planned posts are on; for spotting an empty day. */
  calendar?: { publishAt: string; status: ScheduledStatus }[] | null;
  /** Now, in milliseconds. */
  now: number;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
const DAY = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" in this device's own calendar. */
export function localDay(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The next day in the coming three (tomorrow first) with nothing planned,
 * but only for someone who keeps a rhythm: posts on at least three
 * different days over the last two weeks. Without that, "Thursday is empty"
 * is just noise.
 */
export function emptyDay(calendar: RunInputs["calendar"], now: number): string | null {
  if (!calendar?.length) return null;
  const live = calendar.filter((p) => p.status !== "canceled" && p.status !== "failed");
  const days = new Set(live.map((p) => localDay(Date.parse(p.publishAt))));
  const pastDays = [...days].filter((d) => d < localDay(now) && d >= localDay(now - 14 * DAY));
  if (pastDays.length < 3) return null;
  for (let ahead = 1; ahead <= 3; ahead++) {
    const day = localDay(now + ahead * DAY);
    if (!days.has(day)) return ahead === 1 ? "Tomorrow" : new Date(now + ahead * DAY).toLocaleDateString("en-US", { weekday: "long" });
  }
  return null;
}

/** Everything that needs you today, most pressing first. Empty when nothing does. */
export function runThrough(input: RunInputs): RunLine[] {
  const lines: RunLine[] = [];
  const ready = input.projects.filter((p) => p.ready);
  const review = input.projects.filter((p) => p.stage === "drafts" && !p.ready);
  const writing = input.projects.filter((p) => p.writing);

  if (input.replies && input.replies.leads > 0) {
    lines.push({
      id: "leads",
      text: `${plural(input.replies.leads, "Someone is", "people are")} asking to book or buy.`,
      action: { label: "Answer", href: "/replies" },
    });
  }
  if (ready.length > 0) {
    lines.push({
      id: "ready",
      text: ready.length === 1 ? `${ready[0].name} is ready for your yes.` : `${ready.length} shoots are ready for your yes.`,
      action: { label: "See", href: "#ready-title" },
    });
  }
  if (input.plannedWaiting && input.plannedWaiting.waiting > 0) {
    const one = input.plannedWaiting.waiting === 1 && input.plannedWaiting.first;
    lines.push({
      id: "planned",
      text: `${plural(input.plannedWaiting.waiting, "A planned post is", "planned posts are")} ready to go out.`,
      action: { label: "Post", href: one ? `/shoots?ready=${input.plannedWaiting.first}#ready` : "/shoots#ready" },
    });
  }
  if (review.length > 0) {
    lines.push({
      id: "review",
      text: review.length === 1 ? `${review[0].name} waits for your review.` : `${review.length} shoots wait for your review.`,
      action: { label: "Review", href: review.length === 1 ? `/projects/${review[0].id}` : "#waiting" },
    });
  }
  if (input.replies && input.replies.waiting > input.replies.leads) {
    const rest = input.replies.waiting - input.replies.leads;
    lines.push({
      id: "replies",
      text: `${plural(rest, "1 reply is", "replies are")} written and waiting.`,
      action: { label: "Answer", href: "/replies" },
    });
  }
  const empty = emptyDay(input.calendar, input.now);
  if (empty) {
    lines.push({ id: "empty", text: `${empty} has nothing planned.`, action: { label: "Plan", href: "/shoots#planned" } });
  }
  if (writing.length > 0) {
    lines.push({
      id: "writing",
      text: writing.length === 1 ? `I'm writing ${writing[0].name}'s posts now.` : `I'm writing posts for ${writing.length} shoots now.`,
      action: { label: "Watch", href: writing.length === 1 ? `/projects/${writing[0].id}` : "#waiting" },
    });
  }
  return lines;
}

/** What he says out loud on the first open of the day: the lines, joined, at most four. */
export function spokenRunThrough(lines: RunLine[]): string {
  if (lines.length === 0) return "";
  const said = lines.slice(0, 4).map((l) => l.text);
  return lines.length > 4 ? `${said.join(" ")} And a little more below.` : said.join(" ");
}
