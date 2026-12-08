import { readFile } from "node:fs/promises";
import path from "node:path";
import { deleteProjectCompletely } from "./deletion";
import { AppError } from "./errors";
import { readMake } from "./newShoot";
import { getStorage } from "./storage";
import { addPhoto, createProject, getProject, updateProject } from "./store";
import type { OutputKind, Project } from "./types";
import { SAMPLE_NAME, SAMPLE_NOTE, SAMPLE_PHOTOS } from "./companion/tourSample";

/**
 * The sample shoot the guided tour makes, so a new photographer sees the
 * whole path from photos to approved posts without uploading anything.
 *
 * - Its photos come with the app (public/sample-shoot), and its posts are
 *   written ahead of time (below): making it never calls the AI.
 * - It isn't counted against the plan's shoots, and nothing done on it
 *   teaches the companion (approvals, edits) or shows in reports.
 * - Writing, rewriting and other AI requests on it are refused with a
 *   friendly line (`refuseOnSample`); background ones quietly do nothing
 *   (`quietOnSample`).
 * - It's marked `sample: true`, its name starts with "Sample:" in every
 *   list, and the tour deletes it when it ends (or, if the tab was closed,
 *   on the next visit). Making a new one deletes any left behind.
 *
 * Photos: "coffee" (Rachel Michetti) and "chelsea" (Stefan van der Walt)
 * from scikit-image's sample data, both CC0 (no copyright restrictions).
 * The café, the cat's name and the story are made up.
 */

/** Where the sample photos are kept: the New shoot page shows the same files while he "uploads" them. */
const SAMPLE_PHOTO_DIR = "public/sample-shoot";

const DESCRIPTIONS = [
  "The first latte of the day, with a fern on top",
  "Miso, the café cat, on the window seat",
  "Close on the latte and the spoon",
  "Miso, looking straight down the lens",
];
const SEEN = [["coffee cup", "saucer"], ["cat"], ["coffee cup"], ["cat"]];

/** The posts, written ahead of time in a warm, plain voice. Photo ids are filled in when the shoot is made. */
function samplePosts(ids: string[], make: OutputKind[]): Pick<Project, "narrative" | "carousel" | "blog" | "reel"> {
  const now = new Date().toISOString();
  const meta = { approved: false, generatedAt: now, provider: "sample", version: 1 };
  const story =
    "A slow Saturday morning at Juniper, a little corner café. The first latte of the day came out with a fern on top, and Miso, the café's orange tabby, took the window seat and supervised the whole shoot. Soft window light, no rush, and a second cup nobody planned on.";
  const carousel = {
    concept: "A slow morning at the corner café",
    slides: [
      { photoId: ids[0] ?? null, caption: "First latte of the day" },
      { photoId: ids[1] ?? null, caption: "The real client" },
      { photoId: ids[2] ?? null, caption: "Window light doing all the work" },
      { photoId: ids[3] ?? null, caption: "Approved by Miso" },
    ],
    postCaption:
      "Slow Saturday at Juniper ☕\n\nFirst latte of the day, a fern on top, and window light doing all the work. Miso, the café cat, supervised every frame from the window seat.\n\nSome mornings you just stay for a second cup.\n\n#cafephotography #slowmorning #cafecat",
  };
  const blog = {
    title: "A slow Saturday at the corner café",
    body:
      "Some shoots are big and loud. This one was a latte and a cat.\n\nJuniper is the kind of corner café where the windows do half the work. I got there just after opening, when the light was still soft and the room was quiet. The first latte of the day came out with a fern on top, and I had about ten seconds before it went cold in my head.\n\nThen Miso showed up. Miso is the café's orange tabby, and Miso takes the window seat very seriously. For the next hour I wasn't really in charge. I just followed the light and the cat.\n\nIf you've been meaning to slow down on a Saturday, this is your sign. Order the second cup.",
    photoIds: ids,
  };
  const reel = {
    hook: "POV: the café cat is the real client",
    shots: [
      { photoId: ids[1] ?? null, seconds: 2, text: "POV: the café cat is the real client", voiceover: "", role: "hook" as const, camera: "punch" as const, sound: "soft record crackle" },
      { photoId: ids[0] ?? null, seconds: 3, text: "First latte of the day", voiceover: "Slow Saturday at Juniper.", role: "setup" as const, camera: "push" as const, sound: "" },
      { photoId: ids[2] ?? null, seconds: 3, text: "Window light does the work", voiceover: "Just window light and a fern on top.", role: "build" as const, camera: "drift" as const, sound: "" },
      { photoId: ids[3] ?? null, seconds: 3, text: "Approved by Miso", voiceover: "And one very serious supervisor.", role: "payoff" as const, camera: "pull" as const, sound: "tiny meow on the cut" },
    ],
    caption: "Miso approved every frame. Slow Saturday at Juniper ☕ #cafecat #slowmorning",
    music: "Warm lo-fi, slow tempo, soft vinyl crackle",
    cover: "The real client",
    coverPhotoId: ids[1],
    captions: true,
  };
  return {
    narrative: { ...meta, generated: { text: story, paragraphs: [{ text: story, basis: ["Note"] }] }, text: story },
    carousel: make.includes("carousel") ? { ...meta, ...carousel, generated: structuredClone(carousel), narrativeSnapshot: story } : null,
    blog: make.includes("blog") ? { ...meta, ...blog, generated: structuredClone(blog), narrativeSnapshot: story } : null,
    reel: make.includes("reel") ? { ...meta, ...reel, generated: structuredClone(reel), narrativeSnapshot: story } : null,
  };
}

/** A sample older than this was left behind (a tab closed mid-tour), not one another tab is showing right now. */
const LEFT_BEHIND_MS = 30 * 60 * 1000;

/** Sample shoots in this account: all of them, or only those made before `before` (ISO time). */
async function sampleIds(before?: string): Promise<string[]> {
  const ids: string[] = [];
  for (const project of await getStorage().listJson<Project>("projects")) {
    if (project?.sample !== true || typeof project.id !== "string") continue;
    if (!before || project.createdAt < before) ids.push(project.id);
  }
  return ids;
}

/**
 * Deletes the sample shoot `id`, or every sample shoot when no id is given.
 * Only ever a sample: any other shoot's id is ignored. Returns how many went.
 */
export async function deleteSampleShoots(id?: string): Promise<number> {
  const ids = id ? (await sampleIds()).filter((one) => one === id) : await sampleIds();
  for (const one of ids) await deleteProjectCompletely(one);
  return ids.length;
}

/**
 * Makes the sample shoot with its photos and its posts already written,
 * deleting any sample left behind. `make` is what the New shoot page had
 * picked (all three when it doesn't say). Never counted, never the AI.
 */
export async function createSampleShoot(input: { make?: unknown } = {}): Promise<Project> {
  // Samples left behind go; one a tour in another tab is showing right now stays.
  for (const id of await sampleIds(new Date(Date.now() - LEFT_BEHIND_MS).toISOString())) await deleteProjectCompletely(id);
  const asked = readMake(input.make);
  const make: OutputKind[] = asked.length ? asked : ["carousel", "blog", "reel"];
  const project = await createProject(SAMPLE_NAME);
  // Marked first, so a failure part-way still leaves something the tour (or the next sample) cleans up.
  await updateProject(project.id, (p) => {
    p.sample = true;
  });
  for (const [index, photo] of SAMPLE_PHOTOS.entries()) {
    const folder = path.join(process.cwd(), SAMPLE_PHOTO_DIR);
    const [bytes, thumb] = await Promise.all([readFile(path.join(folder, `${index + 1}.jpg`)), readFile(path.join(folder, `${index + 1}-thumb.jpg`))]);
    await addPhoto(project.id, { bytes, mimeType: "image/jpeg", originalName: photo.name }, { bytes: thumb, mimeType: "image/jpeg" });
  }
  return updateProject(project.id, (p) => {
    const ids = p.photos.map((photo) => photo.id);
    p.photos.forEach((photo, i) => {
      photo.description = DESCRIPTIONS[i] ?? "";
      photo.seen = SEEN[i] ?? [];
      // Looked at already, so the people step never asks about them.
      photo.peopleSeen = photo.description;
    });
    p.notes = [{ id: "sample-note", text: SAMPLE_NOTE, source: "manual" }];
    p.details = [{ id: "sample-place", label: "Place", value: "Juniper, a corner café (made up for the tour)", source: "manual" }];
    // Nothing left for the details step to suggest.
    p.suggestSeen = SAMPLE_NOTE;
    p.make = make;
    Object.assign(p, samplePosts(ids, make));
  });
}

/** True for the tour's sample shoot. */
export const isSample = (project: Pick<Project, "sample">): boolean => project.sample === true;

/** What he says when asked to write on the sample shoot. */
export const SAMPLE_REFUSED =
  "This is the sample shoot from the tour, so I don't write or rewrite anything here. Make a shoot of your own and I'll write it in your voice.";

/** Refuses an AI request (or anything that would teach him) on the sample shoot. */
export async function refuseOnSample(projectId: string): Promise<void> {
  if (isSample(await getProject(projectId))) throw new AppError(409, "SAMPLE_SHOOT", SAMPLE_REFUSED);
}

/** The sample shoot as it is, for background requests that would otherwise ask the AI; null for any other shoot. */
export async function quietOnSample(projectId: string): Promise<Project | null> {
  const project = await getProject(projectId);
  return isSample(project) ? project : null;
}
