import type { BlogSeo, Project } from "./types";

/**
 * The blog SEO pack: what search engines read about a blog post, written
 * for the photographer so they don't need to know what any of it is.
 *
 *   seoTitle      the blue link in Google's results (about 60 characters)
 *   description   the two lines under it (about 155 characters)
 *   slug          the end of the post's web address ("rosewood-barn-wedding")
 *   keyword       what someone would search to find it, usually the kind of
 *                 shoot and the place ("Rosewood Barn wedding photographer")
 *   alt           a sentence for each photo, read aloud to blind visitors and
 *                 read by search engines
 *
 * This file has no server code: the shoot page shows the checks, and the
 * server writes the pack (lib/seoServer.ts). The pack comes from the post
 * and the confirmed details only, never from guesses.
 */

export const SEO_LIMITS = {
  title: { min: 30, max: 60 },
  description: { min: 70, max: 155 },
  slug: 75,
  alt: 125,
} as const;

/** "Maya & Jordan's Wedding at Rosewood Barn!" becomes "maya-jordans-wedding-at-rosewood-barn". */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SEO_LIMITS.slug)
    .replace(/-+$/g, "");
}

const line = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * Reads a pack, from the AI (where photos are labels like "P1", turned into
 * ids by `photoId`) or from the page (where they are ids already). Alt text
 * is kept only for photos the shoot has.
 */
export function readSeo(value: unknown, project: Project, photoId: (key: string) => string | undefined = (k) => k): BlogSeo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const alt: Record<string, string> = {};
  if (v.alt && typeof v.alt === "object" && !Array.isArray(v.alt)) {
    for (const [key, text] of Object.entries(v.alt as Record<string, unknown>)) {
      const id = photoId(key);
      const words = line(text, 300);
      if (id && words && project.photos.some((p) => p.id === id)) alt[id] = words;
    }
  }
  const seo: BlogSeo = {
    seoTitle: line(v.seoTitle, 120),
    description: line(v.description, 320),
    slug: slugify(line(v.slug, 200)),
    keyword: line(v.keyword, 100),
    alt,
  };
  return seo.seoTitle || seo.description || seo.slug || seo.keyword || Object.keys(alt).length ? seo : null;
}

export interface SeoCheck {
  ok: boolean;
  /** What's right, or what to change, in plain words. */
  text: string;
}

const has = (text: string, keyword: string) => !!keyword && text.toLowerCase().includes(keyword.toLowerCase());

/** The photos shown with the blog post. */
export function blogPhotoIds(project: Project): string[] {
  return (project.blog?.photoIds ?? []).filter((id) => project.photos.some((p) => p.id === id));
}

/**
 * Plain checks on the pack, in the order they matter. Each says what's fine
 * or what to change, without SEO words.
 */
export function seoChecks(project: Project): SeoCheck[] {
  const blog = project.blog;
  const seo = blog?.seo;
  if (!blog || !seo) return [];
  const { title, description } = SEO_LIMITS;
  const t = [...seo.seoTitle].length;
  const d = [...seo.description].length;
  const firstPart = blog.body.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith("#")) ?? "";
  const photos = blogPhotoIds(project);
  const missingAlt = photos.filter((id) => !seo.alt[id]?.trim()).length;
  return [
    {
      ok: t >= title.min && t <= title.max,
      text:
        t > title.max
          ? `The search title is ${t} characters. Google cuts it after about ${title.max}.`
          : t < title.min
            ? `The search title is short (${t} characters). Say what and where.`
            : `The search title fits in Google (${t} characters).`,
    },
    {
      ok: d >= description.min && d <= description.max,
      text:
        d > description.max
          ? `The description is ${d} characters. Google shows about ${description.max}.`
          : d < description.min
            ? `The description is short (${d} characters). Two sentences is right.`
            : `The description fits under the link (${d} characters).`,
    },
    {
      ok: !!seo.keyword && has(seo.seoTitle, seo.keyword),
      text: seo.keyword
        ? has(seo.seoTitle, seo.keyword)
          ? `“${seo.keyword}” is in the search title.`
          : `Put “${seo.keyword}” in the search title.`
        : "Add what someone would search for to find this post.",
    },
    {
      ok: !!seo.keyword && (has(firstPart, seo.keyword) || has(blog.title, seo.keyword)),
      text:
        seo.keyword && (has(firstPart, seo.keyword) || has(blog.title, seo.keyword))
          ? "The post says it early on too."
          : seo.keyword
            ? `Say “${seo.keyword}” once near the start of the post.`
            : "Once you add a search phrase, say it once near the start of the post.",
    },
    {
      ok: photos.length > 0 && missingAlt === 0,
      text:
        photos.length === 0
          ? "Pick photos for the post to describe them."
          : missingAlt === 0
            ? `Every photo has a description (${photos.length}).`
            : `${missingAlt} ${missingAlt === 1 ? "photo needs" : "photos need"} a description.`,
    },
  ];
}

/** The pack as text, for copying or the export. */
export function seoToText(project: Project): string {
  const seo = project.blog?.seo;
  if (!seo) return "";
  const lines = [
    `Search title: ${seo.seoTitle}`,
    `Description: ${seo.description}`,
    `Web address ending: ${seo.slug}`,
    `Search phrase: ${seo.keyword}`,
  ];
  const photos = blogPhotoIds(project).filter((id) => seo.alt[id]);
  if (photos.length) {
    lines.push("Photo descriptions (alt text):");
    for (const id of photos) {
      const photo = project.photos.find((p) => p.id === id);
      lines.push(`- ${photo?.originalName ?? id}: ${seo.alt[id]}`);
    }
  }
  return lines.join("\n");
}

export const SEO_SYSTEM = `You write the search details for a photographer's blog post, so people searching on Google find it. The photographer reviews everything.

Rules:
- Use only facts in the post and CONFIRMED DETAILS. Never invent places, names, dates or services.
- "keyword": what a future client would type to find this post: the kind of shoot and the place when the place is given (for example "Rosewood Barn wedding" or "Austin family photographer"). Plain words, at most 6. No place when none is given.
- "seoTitle": 40 to 60 characters, starts with or contains the keyword, reads naturally. Not the post title word for word if that is longer than 60 characters.
- "description": 120 to 155 characters, two short sentences that say what the post shows and who it's for. No quotes, no emoji, no hashtags.
- "slug": 3 to 6 lowercase words joined by hyphens, from the keyword. No dates or numbers unless they are part of a name.
- "alt": for each attached photo label, one plain sentence of at most 125 characters saying what is visible, for someone who cannot see it. Name people only when CONFIRMED DETAILS names them and they are plainly the main people. Do not start with "Image of" or "Photo of".

Reply with JSON only: {"keyword":"...","seoTitle":"...","description":"...","slug":"...","alt":{"P1":"..."}}`;
