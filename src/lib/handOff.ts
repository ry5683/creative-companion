import { coverPhotoOf } from "./beats";
import { withCredits } from "./credits";
import { bodyParts } from "./newHome";
import { numbered, reelWords, safeName } from "./postYourself";
import { blogPhotoIds } from "./seo";
import { framedFile } from "./shareToApp";
import type { PhotoFocus, Project } from "./types";
import { makeZip, type ZipInput } from "./zipWrite";

/**
 * In the browser: everything "I'll post it myself" hands over, ready to
 * save or copy. The post's photos come out cropped to the post's shape,
 * named in order (01.jpg, 02.jpg...) so they line up on any phone or
 * computer. See lib/postYourself.ts for the steps that use them.
 */

const FRAME_RATIO = { portrait: 4 / 5, square: 1, landscape: 1.91 } as const;
const photoUrl = (shoot: string, photo: string) => `/api/projects/${shoot}/photos/${photo}`;

export type Part = "post" | "reel" | "blog";

/** The photo ids in each part, in order. */
export function photoIdsOf(project: Project, part: Part): string[] {
  const there = (id: string | null | undefined): id is string => !!id && project.photos.some((p) => p.id === id);
  if (part === "post") return (project.carousel?.slides ?? []).map((s) => s.photoId).filter(there);
  if (part === "blog") return blogPhotoIds(project);
  const reel = project.reel;
  if (!reel) return [];
  return reel.shots.map((s) => s.photoId).filter(there);
}

/** One part's photos as files, one at a time so a phone never holds two big ones at once. */
export async function partFiles(project: Project, part: Part, prefix = ""): Promise<File[]> {
  const post = project.carousel;
  const ratio = part === "post" ? FRAME_RATIO[post?.frame ?? "portrait"] : part === "reel" ? 9 / 16 : null;
  const files: File[] = [];
  for (const [i, id] of photoIdsOf(project, part).entries()) {
    const focus: PhotoFocus | undefined = part === "post" ? post?.focus?.[id] : undefined;
    const file = await framedFile(photoUrl(project.id, id), `${prefix}${String(i + 1).padStart(2, "0")}`, ratio, focus);
    files.push(file);
  }
  return files;
}

/** The Reel's cover, cut to 9:16. */
export async function coverFile(project: Project): Promise<File | null> {
  const id = project.reel ? coverPhotoOf(project.reel) : null;
  if (!id || !project.photos.some((p) => p.id === id)) return null;
  return framedFile(photoUrl(project.id, id), "cover", 9 / 16);
}

/* ---------- words ---------- */

export const postCaption = (project: Project) => (project.carousel ? withCredits(project.carousel.postCaption, project.credits, "instagram") : "");
export const facebookCaption = (project: Project) =>
  project.carousel ? withCredits(project.carousel.captions?.facebook ?? project.carousel.postCaption, project.credits, "facebook") : "";
export const reelCaption = (project: Project) => project.reel?.caption ?? "";
export const reelWordsText = (project: Project) => reelWords(project.reel?.shots ?? []);
export const googleUpdate = (project: Project) => (project.carousel?.captions?.google ?? project.carousel?.postCaption ?? "").slice(0, 1500);
export const pinText = (project: Project) => {
  const c = project.carousel;
  if (!c) return "";
  const title = c.pin?.title || c.concept;
  return [title, c.captions?.pinterest ?? c.postCaption.slice(0, 500)].filter(Boolean).join("\n\n");
};
export const pinLink = (project: Project) => project.carousel?.pin?.link ?? "";

export function seoText(project: Project): string {
  const seo = project.blog?.seo;
  if (!seo) return "";
  return `${seo.seoTitle}\n\n${seo.description}`;
}

export function altText(project: Project): string {
  const seo = project.blog?.seo;
  if (!seo) return "";
  return blogPhotoIds(project)
    .map((id, i) => (seo.alt[id] ? `Photo ${i + 1}: ${seo.alt[id]}` : ""))
    .filter(Boolean)
    .join("\n");
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The blog as plain text, with "[Photo 1]" where each photo goes. */
export function blogText(project: Project): string {
  const b = project.blog;
  if (!b) return "";
  const parts = bodyParts(b.body);
  const photos = blogPhotoIds(project).length;
  const lines = [b.title, ""];
  parts.forEach((p, i) => {
    lines.push(p.text, "");
    if (i === 0 && photos > 0) lines.push("[Photo 1]", "");
  });
  for (let n = 2; n <= photos; n++) lines.push(`[Photo ${n}]`, "");
  return lines.join("\n").trim() + "\n";
}

/** The blog as a web page fragment: headings stay headings when pasted into WordPress, Squarespace or Wix. */
export function blogHtml(project: Project, withImages = false): string {
  const b = project.blog;
  if (!b) return "";
  const ids = blogPhotoIds(project);
  const photo = (n: number) =>
    withImages ? `<figure><img src="${numbered(n - 1)}" alt="${escape(project.blog?.seo?.alt[ids[n - 1]] ?? "")}"></figure>` : `<p>[Photo ${n}]</p>`;
  const out = [`<h1>${escape(b.title)}</h1>`];
  bodyParts(b.body).forEach((p, i) => {
    out.push(p.heading ? `<h2>${escape(p.text)}</h2>` : `<p>${escape(p.text).replace(/\n/g, "<br>")}</p>`);
    if (i === 0 && ids.length) out.push(photo(1));
  });
  for (let n = 2; n <= ids.length; n++) out.push(photo(n));
  return out.join("\n");
}

/** Copies with formatting where the browser allows it (headings paste as headings), else as plain text. */
export async function copyRich(html: string, text: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      return true;
    }
  } catch {
    // Falls through to plain text.
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The one download on a computer: a ZIP named after the shoot holding
 * post/, reel/, blog/ and the words, in the order you'll use them.
 */
export async function everythingZip(project: Project, parts: Part[], onStep?: (done: number, total: number) => void): Promise<File> {
  const folder = safeName(project.name);
  const entries: ZipInput[] = [];
  const total = parts.reduce((n, p) => n + photoIdsOf(project, p).length, 0);
  let done = 0;
  const step = () => onStep?.(++done, total);
  const words: [string, string][] = [];
  if (parts.includes("post") && project.carousel) {
    for (const [i, id] of photoIdsOf(project, "post").entries()) {
      const c = project.carousel;
      const file = await framedFile(photoUrl(project.id, id), "p", FRAME_RATIO[c.frame ?? "portrait"], c.focus?.[id]);
      entries.push({ name: `${folder}/post/${numbered(i, file.name.split(".").pop())}`, data: file });
      step();
    }
    words.push(["THE POST'S CAPTION", postCaption(project)]);
  }
  if (parts.includes("reel") && project.reel) {
    for (const [i, id] of photoIdsOf(project, "reel").entries()) {
      const file = await framedFile(photoUrl(project.id, id), "r", 9 / 16);
      entries.push({ name: `${folder}/reel/${numbered(i, file.name.split(".").pop())}`, data: file });
      step();
    }
    const cover = await coverFile(project);
    if (cover) entries.push({ name: `${folder}/reel/cover.${cover.name.split(".").pop()}`, data: cover });
    words.push(["THE REEL'S CAPTION", reelCaption(project)], ["THE WORDS ON EACH PHOTO OF THE REEL", reelWordsText(project)]);
  }
  if (parts.includes("blog") && project.blog) {
    for (const [i, id] of photoIdsOf(project, "blog").entries()) {
      const file = await framedFile(photoUrl(project.id, id), "b", null);
      entries.push({ name: `${folder}/blog/${numbered(i, file.name.split(".").pop())}`, data: file });
      step();
    }
    entries.push({ name: `${folder}/blog/blog.html`, data: `<!doctype html><meta charset="utf-8"><title>${escape(project.blog.title)}</title>\n${blogHtml(project, true)}\n` });
    entries.push({ name: `${folder}/blog/blog.txt`, data: blogText(project) });
    words.push(["THE BLOG'S SEARCH TITLE AND DESCRIPTION", seoText(project)]);
    words.push(["THE BLOG PHOTOS' ALT TEXT", altText(project)]);
  }
  entries.push({ name: `${folder}/words.txt`, data: words.filter(([, body]) => body.trim()).map(([title, body]) => `${title}\n${body.trim()}`).join("\n\n") + "\n" });
  const zip = await makeZip(entries);
  return new File([zip], `${folder}.zip`, { type: "application/zip" });
}
