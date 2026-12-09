import { withCredits } from "./credits";
import { FRAME_RATIO, captionFor, focusOf, frameOf } from "./postFrame";
import type { Platform } from "./platforms";
import type { PhotoFocus, Project } from "./types";

/**
 * A shoot's social post as it goes out: its photos in order (with each
 * one's crop), the frame they're cropped to, and the words for each
 * platform. The review desk previews it, "Post it for me" schedules it
 * (components/SchedulePost.tsx), and the companion schedules it when he
 * fills your week (lib/fillWeek.ts), so all three send the same post.
 * Pure; runs in the browser and on the server.
 */

export interface PostPhoto {
  /** Where the browser reads it, to crop it. */
  url: string;
  focus?: PhotoFocus;
  kind: "image" | "video";
  seconds?: number;
}

export interface SocialPost {
  photos: PostPhoto[];
  /** Width over height of the post's frame. */
  ratio: number;
  /** The words that go to a platform: its caption with the vendor credits added (lib/credits.ts). */
  wordsFor: (platform: Platform) => string;
}

/** A shoot's photo or clip, by id, as the app serves it. */
export const photoUrl = (project: Pick<Project, "id">, photoId: string) => `/api/projects/${project.id}/photos/${photoId}`;

/** True for a clip rather than a photo. */
export function isVideoItem(item: Project["photos"][number] | undefined): boolean {
  return !!item && (item.mediaKind === "video" || !!item.original?.mimeType?.startsWith("video/") || item.original?.mimeType === "application/mxf");
}

/** The shoot's social post, or null when it has none. */
export function socialPostOf(project: Project): SocialPost | null {
  const draft = project.carousel;
  if (!draft) return null;
  const photoIds = draft.slides.map((s) => s.photoId).filter((id): id is string => !!id);
  return {
    photos: photoIds.map((id) => {
      const item = project.photos.find((p) => p.id === id);
      return { url: photoUrl(project, id), focus: focusOf(draft, id), kind: isVideoItem(item) ? "video" : "image", seconds: item?.durationSeconds };
    }),
    ratio: FRAME_RATIO[frameOf(draft)],
    wordsFor: (platform) => withCredits(captionFor(draft, platform), project.credits, platform),
  };
}
