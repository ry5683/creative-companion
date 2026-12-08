import { AppError, badRequest } from "./errors";
import { featureOn } from "./readinessServer";
import { reviewStatus } from "./reviewServer";
import { getStorage } from "./storage";
import { copyPhotos, createProject, getProject, updateProject } from "./store";
import type { Project } from "./types";

/**
 * Quote posts on the server (lib/testimonials.ts has the whole flow).
 * The words are read again from the shoot's review link, never taken from
 * the request, so a quote post only ever carries what the client wrote and
 * agreed to share.
 */

/** A quote post shows a few of the shoot's photos: the ones the client approved first. */
const QUOTE_PHOTOS = 4;

/**
 * Makes a quote post from a shoot's kind words: a new shoot, "Kind words:
 * <shoot>", with the words, the shoot's details and "OK to post?" answer,
 * and up to four of its photos (the social post's first), ready to write.
 * Asking twice for the same words opens the one already made.
 */
export async function makeQuotePost(projectId: string): Promise<Project> {
  if (!(await featureOn("kindWords"))) throw new AppError(503, "WORDS_SETUP", "Quote posts aren't available yet.");
  const from = await getProject(projectId);
  const { words } = await reviewStatus(projectId);
  if (!words) throw badRequest("Your client hasn't left kind words on this shoot yet.", "NO_WORDS");
  if (!words.share) throw badRequest("Your client kept these words just for you, so they can't be posted.", "WORDS_PRIVATE");
  if (from.okToPost === "no") throw new AppError(409, "NOT_OK_TO_POST", "The client asked not to post this shoot, so its photos can't go with the words.");

  const made = (await getStorage().listJson<Project>("projects")).find(
    (p) => p.testimonial?.fromProjectId === from.id && p.testimonial.quote === words.text,
  );
  if (made) return made;

  const quote = await createProject(`Kind words: ${from.name}`.slice(0, 120), from.creatorId);
  await updateProject(quote.id, (p) => {
    p.testimonial = { quote: words.text, name: words.name, shoot: from.name, fromProjectId: from.id };
    p.make = ["carousel"];
    p.details = structuredClone(from.details);
    if (from.namedPeople) p.namedPeople = structuredClone(from.namedPeople);
    if (from.okToPost) p.okToPost = from.okToPost;
    if (from.postLimits?.length) p.postLimits = [...from.postLimits];
    if (from.postLimitNote) p.postLimitNote = from.postLimitNote;
  });
  const approved = (from.carousel?.slides ?? []).map((s) => s.photoId).filter((id): id is string => !!id);
  const order = [...new Set([...approved, ...from.photos.map((p) => p.id)])];
  return copyPhotos(from.id, quote.id, order.slice(0, QUOTE_PHOTOS));
}
