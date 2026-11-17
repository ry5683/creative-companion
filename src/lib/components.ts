import type { ComponentMark, DraftKind, Project } from "./types";

/**
 * Splits a draft into parts the creator can approve or reject on their own:
 * paragraphs of the narrative, the title and sections of a blog post, and the
 * concept, slides and post caption of a carousel.
 *
 * Pure: shared by the server and the browser.
 */

export interface DraftComponent {
  id: string;
  label: string;
  text: string;
}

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

function sectionLabel(section: string, index: number, count: number): string {
  const heading = /^##\s+(.+)$/m.exec(section.split("\n")[0] ?? "");
  const position = index === 0 ? "opening" : index === count - 1 ? "ending" : `section ${index + 1}`;
  return heading ? `“${heading[1].trim()}” (${position})` : position[0].toUpperCase() + position.slice(1);
}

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
