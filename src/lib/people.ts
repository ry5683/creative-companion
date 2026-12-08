import { createHash } from "node:crypto";
import { getProvider, type AIProvider } from "./ai/provider";
import { AppError, badRequest } from "./errors";
import { getProject, updateProject } from "./store";
import type { LightroomPhoto, Project } from "./types";

/**
 * Fills in "who is in it" for photos that came from Lightroom or Resolve,
 * from the names tagged there (Lightroom's People view and keywords,
 * Resolve's keywords and marker notes) and names said while a photo was
 * selected ("That's Priya"). The photographer's notes, typed or spoken, add
 * who that person is ("Juhi's sister") when they mention the same name.
 *
 * Faces are never looked at here: Lightroom and Resolve match faces on the
 * photographer's own Mac, and only the names they confirmed reach the
 * companion. Nothing the photographer typed into "who is in it" is ever
 * replaced.
 */

const MAX_PHOTOS = 30;
const MAX_WHO = 200;
const MAX_NAMES_PER_PHOTO = 10;

type Candidate = {
  photoId: string;
  source: "lightroom" | "resolve";
  tags: LightroomPhoto;
  named: string[];
  seen: string;
};

/** The latest Lightroom or Resolve record for each photo, with where it came from. */
function editorRecords(project: Project): Map<string, { photo: LightroomPhoto; source: "lightroom" | "resolve" }> {
  const byId = new Map<string, { photo: LightroomPhoto; source: "lightroom" | "resolve" }>();
  for (const session of project.sessions ?? []) {
    for (const photo of session.photos) byId.set(photo.lrId, { photo, source: session.source ?? "lightroom" });
  }
  return byId;
}

function notesText(project: Project): string {
  return [
    ...project.details.filter((d) => d.value.trim()).map((d) => `${d.label}: ${d.value}`),
    ...project.notes.filter((n) => n.text.trim()).map((n) => n.text),
  ]
    .join("\n")
    .slice(0, 8000);
}

/** Photos the companion may fill in now: from an editor, not described by the photographer, with something new to go on. */
export function peopleCandidates(project: Project): Candidate[] {
  const records = editorRecords(project);
  const out: Candidate[] = [];
  for (const photo of project.photos) {
    if (!photo.lrId) continue;
    if (photo.description.trim() && !photo.descriptionFrom) continue;
    const record = records.get(photo.lrId);
    const named = project.namedPeople?.[photo.lrId] ?? [];
    if (!record && named.length === 0) continue;
    const tags = record?.photo ?? { lrId: photo.lrId, name: "", rating: 0, pick: null, label: "", keywords: [], caption: "", title: "", edits: "", seconds: 0 };
    if (!tags.keywords.length && !tags.caption && !tags.title && named.length === 0) continue;
    const seen = createHash("sha256")
      // Only new tags or names ask again; notes add roles but don't, on their own, warrant another AI request.
      .update(JSON.stringify([tags.keywords, tags.caption, tags.title, named]))
      .digest("hex")
      .slice(0, 16);
    if (photo.peopleSeen === seen) continue;
    out.push({ photoId: photo.id, source: record?.source ?? "lightroom", tags, named, seen });
  }
  return out.slice(0, MAX_PHOTOS);
}

export const PEOPLE_SYSTEM = `You fill in "who is in this photo" for a wedding and event photographer, from what they tagged in Lightroom or DaVinci Resolve and what they said or wrote about the shoot.

Rules:
- Only name a person whose name appears in THAT photo's own tags: its keywords, caption, title, or the names said while it was selected. Never name anyone from the notes alone, and never guess.
- Ignore tags that are not people (places, moments, styles, gear, ratings: "ceremony", "golden hour", "venue").
- When the photographer's notes clearly mention the same name, you may add who they are, in a few words from the notes ("Priya, Juhi's sister"). Use only what the notes say.
- Keep each answer short: names, with roles where known, separated by commas. Under 150 characters.
- If a photo has no person's name in its own tags, answer with an empty string.

Reply with JSON only: {"photos": [{"id": "P1", "who": "..."}]}.`;

export function peoplePrompt(project: Project, candidates: Candidate[]): string {
  const lines = candidates.map((c, i) => {
    const parts = [
      c.tags.keywords.length ? `keywords: ${c.tags.keywords.join(", ")}` : "",
      c.tags.caption ? `caption: ${c.tags.caption}` : "",
      c.tags.title ? `title: ${c.tags.title}` : "",
      c.named.length ? `names said while it was selected: ${c.named.join(", ")}` : "",
    ].filter(Boolean);
    return `P${i + 1} (${c.source === "resolve" ? "Resolve clip" : "Lightroom photo"}): ${parts.join("; ")}`;
  });
  const notes = notesText(project);
  return `PHOTOS AND THEIR TAGS\n${lines.join("\n")}\n\nTHE PHOTOGRAPHER'S NOTES AND DETAILS\n${notes || "(none)"}`;
}

/** The AI's answers by P-number, or an empty map when the reply can't be read. */
export function parsePeople(raw: string): Map<string, string> {
  const answers = new Map<string, string>();
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return answers;
  try {
    const photos = (JSON.parse(match[0]) as { photos?: unknown }).photos;
    if (!Array.isArray(photos)) return answers;
    for (const entry of photos) {
      const { id, who } = (entry ?? {}) as { id?: unknown; who?: unknown };
      if (typeof id === "string" && typeof who === "string") answers.set(id, who.replace(/\s+/g, " ").trim().slice(0, MAX_WHO));
    }
  } catch {
    // unreadable: nothing filled
  }
  return answers;
}

/**
 * Fills in "who is in it" where Lightroom or Resolve gave names. Makes no AI
 * call when nothing is new. Returns the updated project.
 */
export async function fillPeople(projectId: string, options: { provider?: AIProvider } = {}): Promise<Project> {
  const project = await getProject(projectId);
  const candidates = peopleCandidates(project);
  if (candidates.length === 0) return project;
  const provider = options.provider ?? (await getProvider());
  const reply = await provider.complete({
    kind: "people",
    // A short judgment: the small model does it as well, for a fraction of the cost.
    size: "small",
    system: PEOPLE_SYSTEM,
    user: peoplePrompt(project, candidates),
    images: [],
    project,
    effort: "low",
  });
  const answers = parsePeople(reply);
  return updateProject(projectId, (current) => {
    candidates.forEach((candidate, index) => {
      const photo = current.photos.find((p) => p.id === candidate.photoId);
      // The photographer may have typed something meanwhile: theirs wins.
      if (!photo || (photo.description.trim() && !photo.descriptionFrom)) return;
      photo.peopleSeen = candidate.seen;
      const who = answers.get(`P${index + 1}`) ?? "";
      if (who) {
        photo.description = who;
        photo.descriptionFrom = candidate.source;
      } else if (photo.descriptionFrom) {
        // The names it was filled from are gone: so is the line.
        photo.description = "";
        delete photo.descriptionFrom;
      }
    });
  });
}

/**
 * "That's Priya": remembers the name against the photo selected in the
 * running Lightroom session. Returns the name of the photo it went to.
 */
export async function nameCurrentPhoto(projectId: string, name: string): Promise<{ project: Project; photoName: string }> {
  const clean = name.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").slice(0, 80);
  if (!clean) throw badRequest("Say who it is.");
  let photoName = "";
  const project = await updateProject(projectId, (p) => {
    const session = [...(p.sessions ?? [])].reverse().find((s) => !s.endedAt && s.current);
    if (!session?.current) {
      throw new AppError(409, "NO_CURRENT_PHOTO", "Select a photo in Lightroom with a session running, then say who it is.");
    }
    const lrId = session.current;
    photoName = session.photos.find((ph) => ph.lrId === lrId)?.name ?? "";
    p.namedPeople = p.namedPeople ?? {};
    const names = p.namedPeople[lrId] ?? [];
    if (!names.some((n) => n.toLowerCase() === clean.toLowerCase())) names.push(clean);
    p.namedPeople[lrId] = names.slice(-MAX_NAMES_PER_PHOTO);
    const ids = Object.keys(p.namedPeople);
    if (ids.length > 500) delete p.namedPeople[ids[0]];
  });
  return { project, photoName };
}
