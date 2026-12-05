import { getStorage } from "./storage";
import type { Project } from "./types";

/** The kinds of post shown in Approved, as people name them. */
export type ApprovedKind = "social" | "blog" | "tiktok";

/** One approved post, for the Approved history and Home. */
export interface ApprovedPost {
  /** Unique within the list: the shoot's id and the kind. */
  id: string;
  projectId: string;
  projectName: string;
  kind: ApprovedKind;
  /** The post's title (blog) or opening line. */
  title: string;
  /** The text you'd copy: the caption, the blog post, or the TikTok caption. */
  text: string;
  /** A photo to show beside it, if the post has one. */
  photoId: string | null;
  /** When it was last written or changed. */
  at: string;
}

const firstLine = (text: string) => text.split(/\n+/).find((line) => line.trim())?.trim().slice(0, 120) ?? "";

/** Every approved post in a shoot, social first. */
export function approvedPosts(project: Project): ApprovedPost[] {
  const base = { projectId: project.id, projectName: project.name, at: project.updatedAt };
  const cover = project.photos[0]?.id ?? null;
  const posts: ApprovedPost[] = [];
  const { carousel, blog, reel } = project;
  if (carousel?.approved) {
    posts.push({
      ...base,
      id: `${project.id}:social`,
      kind: "social",
      title: firstLine(carousel.postCaption) || carousel.concept,
      text: carousel.postCaption,
      photoId: carousel.slides.find((s) => s.photoId)?.photoId ?? cover,
    });
  }
  if (blog?.approved) {
    posts.push({
      ...base,
      id: `${project.id}:blog`,
      kind: "blog",
      title: blog.title || firstLine(blog.body),
      text: blog.title ? `${blog.title}\n\n${blog.body}` : blog.body,
      photoId: blog.photoIds?.[0] ?? cover,
    });
  }
  if (reel?.approved) {
    posts.push({
      ...base,
      id: `${project.id}:tiktok`,
      kind: "tiktok",
      title: reel.hook || firstLine(reel.caption),
      text: reel.caption,
      photoId: reel.shots.find((s) => s.photoId)?.photoId ?? cover,
    });
  }
  return posts;
}

/** Every approved post across the signed-in person's shoots, newest first. */
export async function listApproved(): Promise<ApprovedPost[]> {
  const posts: ApprovedPost[] = [];
  for (const project of await getStorage().listJson<Project>("projects")) {
    try {
      posts.push(...approvedPosts(project));
    } catch {
      // Skip malformed documents so one bad project cannot hide the others.
    }
  }
  return posts.sort((a, b) => b.at.localeCompare(a.at));
}
