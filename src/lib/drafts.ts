import type { BlogContent, CarouselContent, DraftKind, Project } from "./types";

/** Pure helpers shared by the server and the browser. */

export function carouselContent(c: CarouselContent): CarouselContent {
  return {
    concept: c.concept,
    slides: c.slides.map((s) => ({ photoId: s.photoId, caption: s.caption })),
    postCaption: c.postCaption,
  };
}

export function blogContent(b: BlogContent): BlogContent {
  return { title: b.title, body: b.body, ...(b.photoIds ? { photoIds: b.photoIds } : {}) };
}

/** True when the photographer has changed the AI's original text. */
export function isEdited(project: Project, kind: DraftKind): boolean {
  if (kind === "narrative") {
    const n = project.narrative;
    return !!n && n.text !== n.generated.text;
  }
  if (kind === "carousel") {
    const c = project.carousel;
    return !!c && JSON.stringify(carouselContent(c)) !== JSON.stringify(carouselContent(c.generated));
  }
  const b = project.blog;
  return !!b && JSON.stringify(blogContent(b)) !== JSON.stringify(blogContent(b.generated));
}

/** True when the narrative changed after this draft was generated from it. */
export function isStale(project: Project, kind: "carousel" | "blog"): boolean {
  const draft = project[kind];
  return !!draft && !!project.narrative && draft.narrativeSnapshot !== project.narrative.text;
}

export function carouselToText(project: Project): string {
  const c = project.carousel;
  if (!c) return "";
  const lines = [`Concept: ${c.concept}`, ""];
  c.slides.forEach((slide, index) => {
    const photo = project.photos.find((p) => p.id === slide.photoId);
    lines.push(`Slide ${index + 1}${photo ? ` (${photo.originalName})` : ""}: ${slide.caption}`);
  });
  lines.push("", "Post caption:", c.postCaption);
  return lines.join("\n");
}

export function blogToMarkdown(project: Project): string {
  const b = project.blog;
  if (!b) return "";
  const photos = (b.photoIds ?? [])
    .map((id) => project.photos.find((p) => p.id === id))
    .filter((p) => !!p)
    .map((p, i) => `${i + 1}. ${p.originalName}${p.description.trim() ? ` (${p.description.trim()})` : ""}`);
  return `# ${b.title}\n\n${b.body}${photos.length ? `\n\nPhotos to use, in order:\n${photos.join("\n")}` : ""}`;
}

/** One Markdown file containing every approved draft. */
export function buildExportMarkdown(project: Project): string {
  const parts: string[] = [`<!-- ${project.name}: approved drafts exported from Creative Companion -->`];
  if (project.blog?.approved) parts.push(blogToMarkdown(project));
  if (project.carousel?.approved) parts.push(`## Instagram carousel\n\n${carouselToText(project)}`);
  if (project.narrative?.approved) parts.push(`## Wedding narrative\n\n${project.narrative.text}`);
  return parts.join("\n\n---\n\n") + "\n";
}

export function approvedCount(project: Project): number {
  return [project.narrative, project.carousel, project.blog].filter((d) => d?.approved).length;
}
