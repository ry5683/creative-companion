import type { LightroomSession, Project } from "./types";

/** Pure helpers about Lightroom sessions, shared by the server and the browser. */

/** The session still running, if any: started, not stopped, and heard from in the last ten minutes. */
export function activeSession(project: Project, now = Date.now()): LightroomSession | null {
  const last = project.sessions?.at(-1);
  if (!last || last.endedAt) return null;
  return now - Date.parse(last.updatedAt) < 10 * 60 * 1000 ? last : null;
}

/**
 * Where the latest editing session stands, in words the panel can show:
 * - following: running and heard from in the last ten minutes;
 * - quiet: never stopped, but nothing heard for over ten minutes;
 * - ended: stopped in Lightroom (Resolve timelines are sent once, so they
 *   count as ended).
 * Null when the shoot has no session.
 */
export type SessionState = "following" | "quiet" | "ended";

export function sessionState(project: Project, now = Date.now()): SessionState | null {
  const last = project.sessions?.at(-1);
  if (!last) return null;
  if (last.source === "resolve" || last.endedAt) return "ended";
  return activeSession(project, now) ? "following" : "quiet";
}
