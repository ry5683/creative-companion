"use client";

import { api, jsonRequest } from "./client";
import { uploadPostPhotos } from "./postPhotos";
import type { AccountView, Platform, PostMode, ScheduledPost } from "./social/accounts";
import type { SocialPost } from "./socialPost";

/**
 * Puts a shoot's social post on the calendar: the photos are cropped as
 * previewed and uploaded once (lib/postPhotos.ts), then the post is planned
 * for each platform with that platform's own words. Used by "Post it for
 * me" (components/SchedulePost.tsx) and by the companion when he fills
 * your week (lib/voiceAgent/run.ts). Browser only, since the cropping
 * happens here.
 */
export async function scheduleSocialPost(
  projectId: string,
  post: Pick<SocialPost, "photos" | "ratio" | "wordsFor">,
  options: {
    platforms: Platform[];
    /** ISO time, or "now". */
    at: string;
    mode: PostMode;
    /** Called as each stage starts, for a busy label ("Uploading…"). */
    onStage?: (stage: "photos" | "saving") => void;
  },
): Promise<{ posts: ScheduledPost[]; accounts: AccountView[] }> {
  options.onStage?.("photos");
  const keys = await uploadPostPhotos(projectId, post.photos, post.ratio);
  options.onStage?.("saving");
  return api<{ posts: ScheduledPost[]; accounts: AccountView[] }>(
    "/api/schedule",
    jsonRequest("POST", {
      projectId,
      ref: "social",
      platforms: options.platforms,
      at: options.at,
      texts: Object.fromEntries(options.platforms.map((p) => [p, post.wordsFor(p)])),
      photos: keys.map((key) => ({ key })),
      tz: new Date().getTimezoneOffset(),
      mode: options.mode,
    }),
  );
}
