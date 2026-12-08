import { seoToText } from "./seo";
import { CAMERA_NAMES, ROLE_NAMES, coverPhotoOf, coverWords } from "./beats";
import { collaboratorsOf, creditsMarkdown, withCredits } from "./credits";
import type { BlogContent, CarouselContent, DraftKind, OutputKind, Project, ReelContent } from "./types";

/** Pure helpers shared by the server and the browser. */

export function carouselContent(c: CarouselContent): CarouselContent {
  return {
    concept: c.concept,
    slides: c.slides.map((s) => ({ photoId: s.photoId, caption: s.caption })),
    postCaption: c.postCaption,
  };
}

export function reelContent(r: ReelContent): ReelContent {
  return {
    hook: r.hook,
    shots: r.shots.map((s) => ({
      photoId: s.photoId,
      seconds: s.seconds,
      text: s.text,
      voiceover: s.voiceover,
      ...(s.role ? { role: s.role } : {}),
      ...(s.camera ? { camera: s.camera } : {}),
      ...(s.sound ? { sound: s.sound } : {}),
    })),
    caption: r.caption,
    music: r.music,
    ...(r.cover ? { cover: r.cover } : {}),
    ...(r.coverPhotoId ? { coverPhotoId: r.coverPhotoId } : {}),
    ...(r.captions ? { captions: true } : {}),
  };
}

export function blogContent(b: BlogContent): BlogContent {
  return { title: b.title, body: b.body, ...(b.photoIds ? { photoIds: b.photoIds } : {}) };
}

/**
 * Enough to write from: a confirmed detail, a note, or the photographer's own
 * words in Lightroom (a caption, title or keyword on a photo from a session).
 */
/**
 * Whether there are any of the photographer's own words to write from: a
 * detail, a note, who is in a photo, or their Lightroom captions. Photos
 * alone are not enough: posts would only describe what is visible.
 */
/** The drafts "Write my posts" writes: what New shoot asked for, otherwise the social post and blog post. */
export function postsToWrite(project: Project | null | undefined): OutputKind[] {
  return project?.make?.length ? project.make : ["carousel", "blog"];
}

export function hasMaterial(project: Project): boolean {
  return (
    project.details.some((d) => d.value.trim()) ||
    project.notes.some((n) => n.text.trim()) ||
    project.photos.some((p) => p.description.trim()) ||
    (project.sessions ?? []).some((s) => s.photos.some((p) => p.caption || p.title || p.keywords.length))
  );
}

/** A draft's words, as checked for names and numbers to confirm. */
export function checkTextOf(project: Project, kind: DraftKind): string {
  if (kind === "carousel" && project.carousel) {
    const c = project.carousel;
    return [c.concept, ...c.slides.map((s) => s.caption), c.postCaption].join("\n");
  }
  if (kind === "blog" && project.blog) return `# ${project.blog.title}\n${project.blog.body}`;
  if (kind === "reel" && project.reel) {
    const r = project.reel;
    return [r.hook, ...r.shots.flatMap((s) => [s.text, s.voiceover]), r.caption, ...(r.cover ? [r.cover] : [])].join("\n");
  }
  if (kind === "narrative" && project.narrative) return project.narrative.text;
  return "";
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
  if (kind === "reel") {
    const r = project.reel;
    return !!r && JSON.stringify(reelContent(r)) !== JSON.stringify(reelContent(r.generated));
  }
  const b = project.blog;
  return !!b && JSON.stringify(blogContent(b)) !== JSON.stringify(blogContent(b.generated));
}

/** True when the narrative changed after this draft was generated from it. */
export function isStale(project: Project, kind: "carousel" | "blog" | "reel"): boolean {
  const draft = project[kind];
  return !!draft && !!project.narrative && draft.narrativeSnapshot !== project.narrative.text;
}

/** The reel script as plain text, ready to follow while editing the video. */
export function reelToText(project: Project): string {
  const r = project.reel;
  if (!r) return "";
  const total = r.shots.reduce((sum, s) => sum + s.seconds, 0);
  const lines = [`Hook (on screen first): ${r.hook}`, "", `Shots (about ${Math.round(total)} seconds):`];
  r.shots.forEach((shot, index) => {
    const photo = project.photos.find((p) => p.id === shot.photoId);
    const role = shot.role ? ` (${ROLE_NAMES[shot.role]})` : "";
    lines.push(`${index + 1}. ${photo ? photo.originalName : "No photo"}, ${shot.seconds} s${role}`);
    if (shot.text) lines.push(`   On screen: ${shot.text}`);
    if (shot.voiceover) lines.push(`   Voiceover: ${shot.voiceover}`);
    const direction = [shot.camera ? CAMERA_NAMES[shot.camera] : "", shot.sound ?? ""].filter(Boolean).join(". ");
    if (direction) lines.push(`   Camera and sound: ${direction}`);
  });
  if (r.captions) lines.push("", "Captions: burn the voiceover in as captions.");
  const coverPhoto = project.photos.find((p) => p.id === coverPhotoOf(r));
  const words = coverWords(r);
  if (words || coverPhoto) lines.push("", `Cover: ${[coverPhoto?.originalName, words].filter(Boolean).join(", with ")}`);
  lines.push("", "Sound to look for:", r.music, "", "Caption:", r.caption);
  return lines.join("\n");
}

export function carouselToText(project: Project): string {
  const c = project.carousel;
  if (!c) return "";
  const lines = [`Concept: ${c.concept}`, ""];
  c.slides.forEach((slide, index) => {
    const photo = project.photos.find((p) => p.id === slide.photoId);
    lines.push(`Slide ${index + 1}${photo ? ` (${photo.originalName})` : ""}: ${slide.caption}`);
  });
  lines.push("", "Post caption:", withCredits(c.postCaption, project.credits, "instagram"));
  const collabs = collaboratorsOf(project.credits);
  if (collabs.length) lines.push("", `Invite as collaborators: ${collabs.map((h) => `@${h}`).join(", ")}`);
  return lines.join("\n");
}

export function blogToMarkdown(project: Project): string {
  const b = project.blog;
  if (!b) return "";
  const photos = (b.photoIds ?? [])
    .map((id) => project.photos.find((p) => p.id === id))
    .filter((p) => !!p)
    .map((p, i) => `${i + 1}. ${p.originalName}${p.description.trim() ? ` (${p.description.trim()})` : ""}`);
  const credits = creditsMarkdown(project.credits);
  return `# ${b.title}\n\n${b.body}${credits ? `\n\n${credits}` : ""}${photos.length ? `\n\nPhotos to use, in order:\n${photos.join("\n")}` : ""}`;
}

/** One Markdown file containing every approved draft. */
export function buildExportMarkdown(project: Project): string {
  const parts: string[] = [`<!-- ${project.name}: approved drafts exported from Creative Companion -->`];
  if (project.blog?.approved) {
    parts.push(blogToMarkdown(project));
    if (project.blog.seo) parts.push(`## Found on Google (SEO)\n\n${seoToText(project)}`);
  }
  if (project.carousel?.approved) parts.push(`## Instagram carousel\n\n${carouselToText(project)}`);
  if (project.reel?.approved) parts.push(`## TikTok Reel script\n\n${reelToText(project)}`);
  if (project.narrative?.approved) parts.push(`## Story\n\n${project.narrative.text}`);
  return parts.join("\n\n---\n\n") + "\n";
}

/** How many drafts (social post, blog post, reel script) are approved. The story is not a draft. */
export function approvedCount(project: Project): number {
  return [project.carousel, project.blog, project.reel].filter((d) => d?.approved).length;
}
