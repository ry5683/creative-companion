import type { ComponentMark, DraftKind, Project } from "./types";
import { coverPhotoOf } from "./beats";

/**
 * Splits a draft into parts the creator can approve or reject on their own:
 * paragraphs of the narrative, the title and sections of a blog post, and the
 * concept, slides and post caption of a carousel.
 *
 * Pure: shared by the server and the browser.
 */

/** One part of a draft: a stable id (such as "p2" or "caption"), a label for people, and its text. */
export interface DraftComponent {
  id: string;
  label: string;
  text: string;
}

/** Paragraphs, split at blank lines. */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Blog sections: an optional opening before the first "## ", then one per heading. */
export function splitSections(body: string): string[] {
  const sections: string[] = [];
  let current: string[] = [];
  for (const line of body.split("\n")) {
    if (/^##\s/.test(line) && current.join("\n").trim()) {
      sections.push(current.join("\n").trim());
      current = [];
    }
    current.push(line);
  }
  if (current.join("\n").trim()) sections.push(current.join("\n").trim());
  return sections;
}

/** A blog section's name for people: its heading and where it sits ("opening", "section 2", "ending"). */
function sectionLabel(section: string, index: number, count: number): string {
  const heading = /^##\s+(.+)$/m.exec(section.split("\n")[0] ?? "");
  const position = index === 0 ? "opening" : index === count - 1 ? "ending" : `section ${index + 1}`;
  return heading ? `“${heading[1].trim()}” (${position})` : position[0].toUpperCase() + position.slice(1);
}

/** The carousel's slides as text (which photo, which caption), so a yes or no can be recorded against them. */
export function slidesText(project: Project): string {
  const c = project.carousel;
  if (!c) return "";
  return c.slides
    .map((slide, index) => {
      const photoIndex = project.photos.findIndex((p) => p.id === slide.photoId);
      return `Slide ${index + 1} (${photoIndex >= 0 ? `photo ${photoIndex + 1}` : "no photo"}): ${slide.caption}`;
    })
    .join("\n");
}

/** The blog post's chosen photos, as text, so a yes or no can be recorded against them. */
export function blogPhotosText(project: Project): string {
  const ids = project.blog?.photoIds ?? [];
  return ids
    .map((id, index) => {
      const photoIndex = project.photos.findIndex((p) => p.id === id);
      const description = project.photos[photoIndex]?.description.trim();
      return `${index + 1}. ${photoIndex >= 0 ? `photo ${photoIndex + 1}` : "a removed photo"}${description ? `: ${description}` : ""}`;
    })
    .join("\n");
}

/** Which parts of a draft are its photos; everything else is its writing. */
export const PHOTO_PARTS = new Set(["slides", "photos", "shots"]);
export type PartGroup = "writing" | "photos";

/** Whether a part belongs to the draft's photos or its writing. */
export function groupOf(partId: string): PartGroup {
  return PHOTO_PARTS.has(partId) ? "photos" : "writing";
}

export type GroupVerdict = "yes" | "no" | "waiting";

/**
 * Where the writing and the photos of a draft stand: yes when every part in
 * the group is approved (or the whole draft is), no when any part was turned
 * down, waiting otherwise. Photos are null for a draft that has none.
 */
export function verdicts(project: Project, kind: DraftKind): { writing: GroupVerdict; photos: GroupVerdict | null } {
  const parts = listComponents(project, kind);
  const marks = activeMarks(project, kind);
  const approved = !!project[kind]?.approved;
  const of = (group: PartGroup): GroupVerdict | null => {
    const inGroup = parts.filter((p) => groupOf(p.id) === group);
    if (inGroup.length === 0) return null;
    if (approved || inGroup.every((p) => marks[p.id]?.verdict === "approved")) return "yes";
    if (inGroup.some((p) => marks[p.id]?.verdict === "rejected")) return "no";
    return "waiting";
  };
  return { writing: of("writing") ?? "waiting", photos: of("photos") };
}

/** The TikTok's beats as text (photo, seconds, words, voiceover, role, camera, sound), so a yes or no can be recorded against them. */
export function shotsText(project: Project): string {
  const r = project.reel;
  if (!r) return "";
  return r.shots
    .map((shot, index) => {
      const photoIndex = project.photos.findIndex((p) => p.id === shot.photoId);
      const parts = [
        `Shot ${index + 1} (${photoIndex >= 0 ? `photo ${photoIndex + 1}` : "no photo"}, ${shot.seconds} s)`,
        shot.text ? `on screen: ${shot.text}` : "",
        shot.voiceover ? `voiceover: ${shot.voiceover}` : "",
        shot.role ? `role: ${shot.role}` : "",
        shot.camera ? `camera: ${shot.camera}` : "",
        shot.sound ? `sound: ${shot.sound}` : "",
      ].filter(Boolean);
      return parts.join(", ");
    })
    .join("\n");
}

/** The reel's cover as one part: its photo and the words on it. */
export function coverText(project: Project): string {
  const r = project.reel;
  if (!r) return "";
  const photoIndex = project.photos.findIndex((p) => p.id === coverPhotoOf(r));
  const photo = photoIndex >= 0 ? `photo ${photoIndex + 1}${r.coverPhotoId ? "" : " (the first beat's)"}` : "no photo";
  return `${photo}, ${r.cover ? `words: ${r.cover}` : "no words"}`;
}

/** Every part of one draft that can be approved or turned down on its own, in reading order. */
export function listComponents(project: Project, kind: DraftKind): DraftComponent[] {
  if (kind === "narrative") {
    const n = project.narrative;
    if (!n) return [];
    return splitParagraphs(n.text).map((text, i) => ({ id: `p${i + 1}`, label: `Paragraph ${i + 1}`, text }));
  }
  if (kind === "blog") {
    const b = project.blog;
    if (!b) return [];
    const sections = splitSections(b.body);
    return [
      { id: "title", label: "Title", text: b.title },
      ...sections.map((text, i) => ({ id: `s${i + 1}`, label: sectionLabel(text, i, sections.length), text })),
      ...(b.photoIds?.length ? [{ id: "photos", label: "Photos", text: blogPhotosText(project) }] : []),
    ];
  }
  if (kind === "reel") {
    const r = project.reel;
    if (!r) return [];
    return [
      { id: "hook", label: "Hook", text: r.hook },
      { id: "shots", label: "Shots", text: shotsText(project) },
      { id: "caption", label: "Caption", text: r.caption },
      { id: "music", label: "Music", text: r.music },
      { id: "cover", label: "Cover", text: coverText(project) },
    ];
  }
  const c = project.carousel;
  if (!c) return [];
  return [
    { id: "concept", label: "Concept", text: c.concept },
    { id: "slides", label: "Photos and slide captions", text: slidesText(project) },
    { id: "postCaption", label: "Post caption", text: c.postCaption },
  ];
}

/** Marks that still apply: the component exists and its text has not changed. */
export function activeMarks(project: Project, kind: DraftKind): Record<string, ComponentMark> {
  const draft = project[kind];
  if (!draft?.marks) return {};
  const current = new Map(listComponents(project, kind).map((c) => [c.id, c.text]));
  const out: Record<string, ComponentMark> = {};
  for (const [id, mark] of Object.entries(draft.marks)) {
    if (current.get(id) === mark.text) out[id] = mark;
  }
  return out;
}
