import { AppError, badRequest } from "./errors";
import { NOT_OK_MESSAGE, mayPost } from "./okToPost";
import { KIT_HOURS, kitExtras, kitFraming, kitPagePath, type PostKit } from "./kit";
import { getSettings } from "./settings";
import { getStorage } from "./storage";
import { getProject, photoKey } from "./store";
import { SupabaseStorage } from "./supabaseStorage";

/**
 * Makes (or remakes) a shoot's post kit and returns the kit page's address.
 * Hosted only: the kit and its photo links are made with the signed-in
 * user's own token, never the secret key, and stop working after
 * KIT_HOURS. Locally there is no kit to make (a phone can't reach this
 * computer's private server), so the page opens the shoot directly.
 */
export async function makeKit(projectId: string): Promise<{ path: string; expiresAt: string | null }> {
  const project = await getProject(projectId);
  if (!mayPost(project)) throw new AppError(409, "NOT_OK_TO_POST", NOT_OK_MESSAGE);
  const post = project.carousel;
  if (!post && !project.reel) throw badRequest("Write the social post or the TikTok first.", "NO_POST");
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) {
    return { path: `/kit?project=${encodeURIComponent(project.id)}`, expiresAt: null };
  }
  const seconds = KIT_HOURS * 60 * 60;
  const expiresAt = new Date(Date.now() + seconds * 1000).toISOString();
  // One link per photo, made the first time it's needed and shared by the post and the TikTok.
  const links = new Map<string, Promise<string>>();
  const link = async (photoId: string) => {
    const photo = project.photos.find((p) => p.id === photoId);
    if (!photo) return null;
    const made = links.get(photoId) ?? storage.shareBlob(photoKey(project.id, photo), seconds);
    links.set(photoId, made);
    return made;
  };
  const photoIds = (post?.slides ?? []).flatMap(({ photoId }) => (photoId && project.photos.some((p) => p.id === photoId) ? [photoId] : []));
  const photos = (await Promise.all(photoIds.map(link))).filter((url) => url !== null);
  const kit: PostKit = {
    v: 1,
    name: project.name,
    caption: post?.postCaption ?? "",
    platforms: (await getSettings()).platforms,
    photos,
    expiresAt,
    ...kitFraming(project, photoIds),
    ...(await kitExtras(project, link)),
  };
  const { path, token } = await storage.saveKit(project.id, kit, seconds);
  return { path: kitPagePath(path, token), expiresAt };
}
