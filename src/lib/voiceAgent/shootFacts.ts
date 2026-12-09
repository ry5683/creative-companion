import { featureOn } from "../readinessServer";
import { draftStates } from "../stage";
import { getStorage } from "../storage";
import { CHANNEL_LABELS } from "../social/accounts";
import type { Project } from "../types";
import type { ShootInfo } from "./plan";

/** How many of your shoots he's told about, newest first: enough for "last month's wedding". */
const SHOOTS = 40;

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");

/**
 * Your shoots as he's told about them when you talk to him (server only):
 * where each one's posts stand, plus the facts that answer questions about
 * your work ("when did I post the Lee engagement?", "what did I shoot in
 * November?"): when it was made, the shoot's own date, and what went out on
 * the Calendar and when. No AI, nothing from the photos.
 */
export async function shootFacts(): Promise<ShootInfo[]> {
  const projects = (await getStorage().listJson<Project>("projects"))
    .filter((p) => !p.sample)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, SHOOTS);
  const posted = await postedByShoot();
  return projects.map((p) => {
    const date = p.details.find((d) => /^(date|when|shoot date|wedding date)$/i.test(d.label.trim()))?.value.trim();
    return {
      id: p.id,
      name: p.name,
      updated: day(p.updatedAt),
      drafts: draftStates(p).map((d) => `${d.kind}: ${d.state === "check" ? "written, not approved" : d.state === "write" ? "not written" : "approved"}`),
      made: day(p.createdAt),
      ...(date ? { date: date.slice(0, 40) } : {}),
      ...(posted.get(p.id)?.length ? { posted: posted.get(p.id)!.slice(0, 6) } : {}),
    };
  });
}

/** "Instagram 2026-11-20" for each post that went out, by shoot; empty while the Calendar isn't set up. */
async function postedByShoot(): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  try {
    if (!(await featureOn("planReminders"))) return out;
    const { publishStore } = await import("../social/store");
    for (const post of await publishStore().posts()) {
      if (post.status !== "published") continue;
      const when = day(post.publishedAt ?? post.publishAt);
      out.set(post.projectId, [...(out.get(post.projectId) ?? []), `${CHANNEL_LABELS[post.platform]} ${when}`]);
    }
  } catch {
    // Answers just leave out the Calendar.
  }
  return out;
}
