/**
 * A good time to post, suggested when scheduling. Until the person's own
 * results say otherwise (lib/social/results.ts), it uses broad habits from
 * the platforms' published engagement studies: late morning and early
 * evening for most feeds, mornings for LinkedIn. Pure; runs in the browser.
 */
import type { Platform } from "./accounts";

/** Usual good hours of the day for each platform, local time, best first. */
export const USUAL_HOURS: Record<Platform, number[]> = {
  instagram: [11, 19, 13],
  facebook: [9, 13, 19],
  threads: [10, 20],
  linkedin: [8, 12],
  x: [9, 12, 17],
  bluesky: [10, 17],
  pinterest: [20, 14],
  google: [9, 12],
};

/** Never suggest a time sooner than this, so there's a moment to change your mind. */
const LEAD_MINUTES = 30;

/**
 * The next good time to post, as a local Date. `hours` are the person's own
 * best hours when known (best first); otherwise the first platform's usual ones.
 */
export function nextGoodTime(platforms: Platform[], now = new Date(), hours?: number[]): Date {
  const wanted = hours?.length ? hours : USUAL_HOURS[platforms[0] ?? "instagram"];
  const earliest = now.getTime() + LEAD_MINUTES * 60_000;
  for (let day = 0; day < 3; day++) {
    // The best hour today if it's still ahead, else the best one tomorrow, and so on.
    for (const hour of wanted) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour, 0, 0, 0);
      if (at.getTime() >= earliest) return at;
    }
  }
  return new Date(earliest);
}

/** "2026-12-09T11:00" for a datetime-local field, in local time. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "Tue, Dec 9 at 11:00 AM", or "today at 7:00 PM" / "tomorrow at…". */
export function whenWords(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(at) - startOf(now)) / 86_400_000);
  if (days === 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  if (days === -1) return `yesterday at ${time}`;
  const date = at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(at.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
  return `${date} at ${time}`;
}
