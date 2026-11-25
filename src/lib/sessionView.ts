import type { LightroomSession, Project } from "./types";

/** Pure helpers about Lightroom sessions, shared by the server and the browser. */

/** The session still running, if any: started, not stopped, and heard from in the last ten minutes. */
export function activeSession(project: Project, now = Date.now()): LightroomSession | null {
  const last = project.sessions?.at(-1);
  if (!last || last.endedAt) return null;
  return now - Date.parse(last.updatedAt) < 10 * 60 * 1000 ? last : null;
}

/** Counts for the companion: photos looked at, picks, and how many arrived as photos in this wedding. */
export function sessionCounts(project: Project, session: LightroomSession): { seen: number; picks: number; uploaded: number } {
  const ids = new Set(session.photos.map((p) => p.lrId));
  return {
    seen: session.seen,
    picks: session.photos.filter((p) => p.pick === "pick" || p.rating >= 4).length,
    uploaded: project.photos.filter((p) => p.lrId && ids.has(p.lrId)).length,
  };
}
