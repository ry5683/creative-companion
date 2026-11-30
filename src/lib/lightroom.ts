import { randomUUID } from "node:crypto";
import { badRequest, notFound } from "./errors";
import { updateProject } from "./store";
import type { LightroomPhoto, LightroomSession, Project } from "./types";

export { activeSession } from "./sessionView";

/**
 * Editing sessions from the Lightroom Classic plugin. The plugin records only
 * while the photographer has started a session, and sends a summary of what
 * they did with each photo (rating, pick, keywords, caption, a short edit
 * summary, time spent), never the RAW files. Small copies of the best photos
 * arrive separately through the photos route, tagged with Lightroom's id.
 */

const MAX_SESSIONS = 20;
const MAX_SESSION_PHOTOS = 500;
/** Lightroom's colour labels and Resolve's clip colours. */
const LABELS = new Set([
  "red", "yellow", "green", "blue", "purple",
  "orange", "apricot", "lime", "olive", "teal", "navy", "violet", "pink", "tan", "beige", "brown", "chocolate",
]);

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");
const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Reads one photo from the plugin, keeping only what the companion uses and within sensible limits. */
export function readLightroomPhoto(value: unknown): LightroomPhoto | null {
  const entry = asRecord(value);
  const lrId = text(entry.lrId, 64);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(lrId)) return null;
  const rating = typeof entry.rating === "number" && Number.isFinite(entry.rating) ? Math.round(entry.rating) : 0;
  const seconds = typeof entry.seconds === "number" && Number.isFinite(entry.seconds) ? entry.seconds : 0;
  const label = text(entry.label, 20).toLowerCase();
  return {
    lrId,
    name: text(entry.name, 200),
    rating: Math.min(5, Math.max(0, rating)),
    pick: entry.pick === "pick" || entry.pick === "reject" ? entry.pick : null,
    label: LABELS.has(label) ? label : "",
    keywords: (Array.isArray(entry.keywords) ? entry.keywords : [])
      .map((k) => text(k, 60))
      .filter(Boolean)
      .slice(0, 30),
    caption: text(entry.caption, 1000),
    title: text(entry.title, 200),
    edits: text(entry.edits, 200),
    seconds: Math.round(Math.min(24 * 3600, Math.max(0, seconds))),
  };
}

/** True when a photo says something about the photographer's choices. */
export function isTelling(photo: LightroomPhoto): boolean {
  return (
    photo.rating > 0 || photo.pick !== null || !!photo.label || photo.keywords.length > 0 || !!photo.caption || !!photo.title
  );
}

/** Starts a session, ending any that was left open. */
export async function startSession(
  projectId: string,
  from: { source?: unknown; timeline?: unknown } = {},
): Promise<{ project: Project; session: LightroomSession }> {
  const now = new Date().toISOString();
  const session: LightroomSession = {
    id: randomUUID(),
    ...(from.source === "resolve" ? { source: "resolve" as const, timeline: text(from.timeline, 200) } : { source: "lightroom" as const }),
    startedAt: now,
    updatedAt: now,
    seen: 0,
    photos: [],
  };
  const project = await updateProject(projectId, (p) => {
    p.sessions = (p.sessions ?? []).map((s) => (s.endedAt ? s : { ...s, endedAt: now }));
    p.sessions.push(session);
    p.sessions = p.sessions.slice(-MAX_SESSIONS);
  });
  return { project, session };
}

/** Adds what the plugin saw since its last update. Photos are matched by Lightroom's id; the latest wins. */
export async function updateSession(
  projectId: string,
  sessionId: string,
  update: { seen?: unknown; photos?: unknown; current?: unknown },
): Promise<LightroomSession> {
  if (update.photos !== undefined && !Array.isArray(update.photos)) throw badRequest("Photos must be a list.");
  const incoming = ((update.photos as unknown[] | undefined) ?? []).slice(0, MAX_SESSION_PHOTOS).map(readLightroomPhoto);
  let result: LightroomSession | null = null;
  await updateProject(projectId, (p) => {
    const session = p.sessions?.find((s) => s.id === sessionId);
    if (!session) throw notFound("Session");
    if (session.endedAt) throw badRequest("This session has ended. Start a new one.", "SESSION_ENDED");
    const byId = new Map(session.photos.map((photo) => [photo.lrId, photo]));
    for (const photo of incoming) {
      if (!photo) continue;
      if (isTelling(photo) || byId.has(photo.lrId)) byId.set(photo.lrId, photo);
    }
    session.photos = [...byId.values()].slice(-MAX_SESSION_PHOTOS);
    if (typeof update.seen === "number" && Number.isFinite(update.seen)) {
      session.seen = Math.max(session.seen, Math.min(100000, Math.round(update.seen)));
    }
    const current = text(update.current, 64);
    if (/^[A-Za-z0-9-]{1,64}$/.test(current)) session.current = current;
    session.updatedAt = new Date().toISOString();
    result = session;
  });
  return result!;
}

export async function stopSession(projectId: string, sessionId: string): Promise<LightroomSession> {
  let result: LightroomSession | null = null;
  await updateProject(projectId, (p) => {
    const session = p.sessions?.find((s) => s.id === sessionId);
    if (!session) throw notFound("Session");
    session.endedAt ??= new Date().toISOString();
    result = session;
  });
  return result!;
}

/** Every photo from every session, latest wins, for the drafts. */
export function sessionPhotos(project: Project): LightroomPhoto[] {
  const byId = new Map<string, LightroomPhoto>();
  for (const session of project.sessions ?? []) for (const photo of session.photos) byId.set(photo.lrId, photo);
  return [...byId.values()];
}
