import { randomUUID } from "node:crypto";
import { readCaptions, readFocus, readFrame, readLocal, readPin } from "./postFrame";
import { readBeatExtras, splitOldCover } from "./beats";
import { AppError, badRequest } from "./errors";
import { NOT_OK_MESSAGE, mayPost, readLimitNote, readOkToPost, readPostLimits } from "./okToPost";
import { cancelProjectPosts } from "./social/publishServer";
import { getProvider, type AIImage, type AIProvider } from "./ai/provider";
import { shrinkForAI } from "./ai/shrink";
import { activeProfile, buildVoiceSection } from "./brandVoice";
import { whoseAccountSection } from "./clientVoices";
import { buildExamplesSection, examplesFor } from "./examples";
import { DEFAULT_CREATOR_ID, creatorOf } from "./creators";
import { resultsPromptSection } from "./social/results";
import { confirmUsedLessons } from "./editLessons";
import { hasMaterial, isEdited } from "./drafts";
import {
  applicablePreferences,
  buildLearningSection,
  buildSaidSection,
  getLearning,
  localInstructions,
  logEvent,
} from "./learning";
import {
  SYSTEM_PROMPT,
  buildBlogPrompt,
  buildReelPrompt,
  buildCarouselPrompt,
  buildLabels,
  buildNarrativePrompt,
} from "./prompts";
import { cleanSeen } from "./seen";
import { readCredits } from "./credits";
import { readSeo } from "./seo";
import { rememberVendors } from "./vendors";
import { getSettings } from "./settings";
import { buildWritingRulesSection } from "./writingRules";
import { PAID_PLATFORMS, PLANS } from "./plans";
import { PIN_TITLE_LIMIT, PLATFORM_RULES, type Platform } from "./platforms";
import { currentPlanId } from "./billing/plan";
import { getProject, readPhoto, updateProject } from "./store";
import type {
  BlogContent,
  ReelContent,
  ReelShot,
  CarouselContent,
  DraftKind,
  NarrativeParagraph,
  NoteTranscription,
  Preference,
  Project,
  TranscriptToken,
  VoiceProfile,
} from "./types";
import { recordAppEvent } from "./analytics";
import { readPlaces } from "./places";

/** The rules of the workflow: what may be generated, edited and approved. */

const MAX_AI_PHOTOS = 12;

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

/**
 * The JSON object in an AI reply, even with text around it. Anything unreadable becomes an AI_UNREADABLE error the person can retry,
 * with the raw reply kept on the error for diagnosis (never sent to the browser).
 */
export function parseJson(raw: string): Record<string, unknown> {
  const unreadable = new AppError(
    502,
    "AI_UNREADABLE",
    "The AI returned something this app could not read. Try generating again.",
  );
  unreadable.aiReply = raw.slice(0, 20_000);
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw unreadable;
  try {
    const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw unreadable;
    return parsed as Record<string, unknown>;
  } catch {
    throw unreadable;
  }
}

/** Turns the AI's labels for what a paragraph drew on (D2, N1, P3) into words the photographer recognizes ("Venue", "Your note 1", "Photo 3"). */
function readableBasis(project: Project, labels: unknown): string[] {
  if (!Array.isArray(labels)) return [];
  const out: string[] = [];
  for (const label of labels) {
    if (typeof label !== "string") continue;
    const index = Number(label.slice(1)) - 1;
    if (label.startsWith("D") && project.details[index]) {
      out.push(project.details[index].label.trim() || `Detail ${index + 1}`);
    } else if (label.startsWith("N") && project.notes[index]) {
      out.push(`Your note ${index + 1}`);
    } else if (label.startsWith("P") && project.photos[index]) {
      out.push(`Photo ${index + 1}`);
    }
  }
  return [...new Set(out)];
}

/** Reads the story the AI wrote: its paragraphs, each with what it drew on. */
export function parseNarrative(project: Project, raw: string): NarrativeParagraph[] {
  const parsed = parseJson(raw);
  const list = Array.isArray(parsed.paragraphs) ? parsed.paragraphs : [];
  const paragraphs = list
    .map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      return { text: text(entry.text, 4000).trim(), basis: readableBasis(project, entry.basis) };
    })
    .filter((p) => p.text);
  if (paragraphs.length === 0) {
    throw new AppError(502, "AI_UNREADABLE", "The AI returned an empty narrative. Try generating again.");
  }
  return paragraphs;
}

/** Reads the social post the AI wrote: the idea, up to 12 slides (photo and caption) and the post caption. */
export function parseCarousel(project: Project, raw: string): CarouselContent {
  const parsed = parseJson(raw);
  const labels = buildLabels(project);
  const list = Array.isArray(parsed.slides) ? parsed.slides : [];
  const slides = list
    .map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      const label = typeof entry.photo === "string" ? entry.photo : "";
      return { photoId: labels.photos.get(label) ?? null, caption: text(entry.caption, 600).trim() };
    })
    .filter((s) => s.caption)
    .slice(0, 12);
  const content = {
    concept: text(parsed.concept, 1000).trim(),
    slides,
    postCaption: text(parsed.postCaption, 4000).trim(),
  };
  if (slides.length === 0 && !content.postCaption) {
    throw new AppError(502, "AI_UNREADABLE", "The AI returned an empty carousel. Try generating again.");
  }
  return content;
}

/** Photo labels ("P3") to photo ids, keeping order, dropping unknown and repeated ones. */
export function readPhotoLabels(project: Project, value: unknown, max = 12): string[] {
  if (!Array.isArray(value)) return [];
  const labels = buildLabels(project);
  const ids: string[] = [];
  for (const label of value) {
    const id = typeof label === "string" ? labels.photos.get(label.trim()) : undefined;
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, max);
}

/** Reads reel shots, keeping only real photos and sensible hold times. */
export function readShots(project: Project, value: unknown): ReelShot[] {
  if (!Array.isArray(value)) return [];
  const labels = buildLabels(project);
  return value
    .map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      const label = typeof entry.photo === "string" ? entry.photo.trim() : "";
      const seconds = typeof entry.seconds === "number" && Number.isFinite(entry.seconds) ? entry.seconds : 2.5;
      return {
        photoId: labels.photos.get(label) ?? null,
        seconds: Math.round(Math.min(6, Math.max(1, seconds)) * 2) / 2,
        text: text(entry.text, 120).trim(),
        voiceover: text(entry.voiceover, 400).trim(),
        ...readBeatExtras(entry),
      };
    })
    .filter((shot) => shot.photoId)
    .slice(0, 12);
}

/**
 * The reel's cover from what Claude wrote: its photo by label, saved as the
 * photo's id, and the words on it. An older reply named the photo inside the
 * words ("P1 with “Fog lifted”"); the label is read from there and taken off.
 */
export function readCover(project: Project, photo: unknown, words: unknown): Pick<ReelContent, "cover" | "coverPhotoId"> {
  const labels = buildLabels(project);
  let cover = text(words, 200).trim();
  let coverPhotoId = typeof photo === "string" ? labels.photos.get(photo.trim()) : undefined;
  const old = coverPhotoId ? null : splitOldCover(cover);
  const id = old ? labels.photos.get(old.label) : undefined;
  if (old && id) {
    coverPhotoId = id;
    cover = old.words;
  }
  return { ...(cover ? { cover } : {}), ...(coverPhotoId ? { coverPhotoId } : {}) };
}

/** Reads the TikTok the AI wrote: the hook, the beats, the caption, the music idea and the cover. */
export function parseReel(project: Project, raw: string): ReelContent {
  const parsed = parseJson(raw);
  const content: ReelContent = {
    hook: text(parsed.hook, 200).trim(),
    shots: readShots(project, parsed.shots),
    caption: text(parsed.caption, 2200).trim(),
    music: text(parsed.music, 600).trim(),
  };
  Object.assign(content, readCover(project, parsed.coverPhoto, parsed.cover));
  if (content.shots.length === 0) {
    throw new AppError(502, "AI_UNREADABLE", "The AI returned a reel without shots. Try generating again.");
  }
  return content;
}

/** Reads the blog post the AI wrote: title, body and up to 6 photos to go with it. */
export function parseBlog(project: Project, raw: string): BlogContent {
  const parsed = parseJson(raw);
  const photoIds = readPhotoLabels(project, parsed.photos, 6);
  const content: BlogContent = {
    title: text(parsed.title, 300).trim(),
    body: text(parsed.body, 20000).trim(),
    ...(photoIds.length ? { photoIds } : {}),
  };
  if (!content.body) {
    throw new AppError(502, "AI_UNREADABLE", "The AI returned an empty blog draft. Try generating again.");
  }
  return content;
}

/** The shoot's photos (up to 12) to send to the AI, each labeled P1, P2... in order. */
export async function loadImages(project: Project): Promise<AIImage[]> {
  const images: AIImage[] = [];
  for (const [index, photo] of project.photos.slice(0, MAX_AI_PHOTOS).entries()) {
    const stored = await readPhoto(project.id, photo.id);
    // A smaller copy halves what each photo costs (see ai/shrink.ts).
    const { bytes, mimeType } = await shrinkForAI(stored.bytes, photo.mimeType);
    images.push({ label: `P${index + 1}`, mimeType, base64: bytes.toString("base64") });
  }
  return images;
}

/**
 * Refuses to write a draft when it can't be written yet (no notes, no story, no photos),
 * or when it would replace the photographer's own edits or approval without `force`.
 * `photosOnly`: setup on Home writes the first shoot plainly from its photos alone, before
 * asking how you'd say it (lib/firstSetup.ts); the writing rules still allow only what is
 * plainly visible, so nothing is made up.
 */
function checkPreconditions(project: Project, kind: DraftKind, force: boolean, photosOnly = false): void {
  const hasContext = hasMaterial(project) || (photosOnly && project.photos.length > 0);
  if (!hasContext) {
    throw badRequest("Add a line about the shoot first: who it was for, where, or a moment you loved.", "NO_CONTEXT");
  }
  if (kind !== "narrative") {
    // The client said not to post: no posts to write (the story stays, as private notes).
    if (!mayPost(project)) throw new AppError(409, "NOT_OK_TO_POST", NOT_OK_MESSAGE);
    // Drafts are written straight from the story; the photographer checks the
    // finished drafts rather than approving the story first.
    if (!project.narrative?.text.trim()) {
      throw badRequest("Write the story of the shoot first.", "NO_NARRATIVE");
    }
    if ((kind === "carousel" || kind === "reel") && project.photos.length === 0) {
      throw badRequest("Add at least one photo first.", "NO_PHOTOS");
    }
  }
  const existing = project[kind];
  if (existing && !force && (isEdited(project, kind) || existing.approved)) {
    throw new AppError(
      409,
      "DRAFT_HAS_EDITS",
      "This draft has your edits or approval. Generating again would replace it.",
    );
  }
}

/**
 * Asks the provider for one draft and returns its raw reply, saving
 * nothing. "style" is an optional section about how to write; it is added
 * after the task so the facts and the task read exactly as they do without it.
 */
export async function requestDraft(
  project: Project,
  kind: DraftKind,
  provider: AIProvider,
  style = "",
  places: readonly Platform[] = [],
): Promise<string> {
  const narrative = project.narrative?.text ?? "";
  const base =
    kind === "narrative"
      ? buildNarrativePrompt(project)
      : kind === "carousel"
        ? buildCarouselPrompt(project, narrative, places)
        : kind === "reel"
          ? buildReelPrompt(project, narrative)
          : buildBlogPrompt(project, narrative);
  return provider.complete({
    kind,
    system: SYSTEM_PROMPT,
    user: style ? `${base}\n\n${style}` : base,
    // Every draft sees the photos: the blog post chooses some to go with it.
    images: await loadImages(project),
    project,
    narrative: kind === "narrative" ? undefined : narrative,
  });
}

/**
 * How to write for this shoot's creator: whose account it goes on, their
 * brand voice, examples of their own writing, what they've said and what
 * was learned. Without an approved
 * profile or anything learned, it is empty and the request reads exactly as
 * it did before. `voice` overrides the saved profile (null: none).
 */
export async function writingStyle(
  project: Project,
  kind: DraftKind,
  voiceOverride?: VoiceProfile | null,
): Promise<{ style: string; voiceSection: string; preferences: Preference[] }> {
  const creatorId = creatorOf(project);
  const voice = voiceOverride === undefined ? await activeProfile(creatorId) : voiceOverride;
  const voiceSection = voice ? buildVoiceSection(voice, kind) : "";
  const learning = await getLearning(creatorId);
  const preferences = applicablePreferences(learning, project, kind);
  const learned = buildLearningSection(preferences, localInstructions(project, kind));
  // A few real examples of their own writing (lib/examples.ts): showing the voice, not only describing it.
  const examples = buildExamplesSection(await examplesFor(project, kind));
  const style = [await whoseAccountSection(creatorId), voiceSection, examples, buildSaidSection(learning), learned].filter(Boolean).join("\n\n");
  return { style, voiceSection, preferences };
}

/**
 * The writing rules from Settings > Writing (lib/writingRules.ts) for this
 * draft. Only for posts in your own voice: a client voice posts on the
 * client's accounts, where your sign-off and call to action don't belong.
 */
export async function writingRulesFor(project: Project, kind: DraftKind): Promise<string> {
  if (creatorOf(project) !== DEFAULT_CREATOR_ID) return "";
  return buildWritingRulesSection((await getSettings()).writing, kind);
}

/**
 * What the person's own published results say works (Studio), for social
 * posts on their own accounts. A client's voice is left alone: those posts
 * go out on the client's accounts, not these.
 */
export async function withResults(style: string, project: Project, kind: DraftKind): Promise<string> {
  if (kind !== "carousel" || creatorOf(project) !== DEFAULT_CREATOR_ID) return style;
  const { measuredPosts } = await import("./social/publishServer");
  return [style, resultsPromptSection(await measuredPosts())].filter(Boolean).join("\n\n");
}

/**
 * Writes one draft and saves it. The request carries the shoot's facts, the brand voice, and what was learned about the
 * photographer. Refuses to overwrite edits or approval unless `force` is set, checked again just before saving.
 */
export async function generateDraft(
  projectId: string,
  kind: DraftKind,
  options: { force?: boolean; photosOnly?: boolean; provider?: AIProvider; voice?: VoiceProfile | null } = {},
): Promise<Project> {
  const force = options.force === true;
  const project = await getProject(projectId);
  checkPreconditions(project, kind, force, options.photosOnly);

  const provider = options.provider ?? (await getProvider());
  const narrative = project.narrative?.text ?? "";
  const { style, voiceSection, preferences } = await writingStyle(project, kind, options.voice);
  const places = kind === "carousel" ? await extraPlaces() : [];
  // The writing rules go last: they win over the voice and what was learned.
  const rules = await writingRulesFor(project, kind);
  const raw = await requestDraft(project, kind, provider, [await withResults(style, project, kind), rules].filter(Boolean).join("\n\n"), places);

  const meta = {
    approved: false,
    generatedAt: new Date().toISOString(),
    provider: provider.name,
    version: (project[kind]?.version ?? 0) + 1,
    usedPreferences: preferences.map((p) => p.id),
    ...(voiceSection ? { usedVoice: true } : {}),
  };

  return updateProject(projectId, (current) => {
    // Re-check against the latest saved state: an edit may have landed while
    // the AI was writing.
    checkPreconditions(current, kind, force, options.photosOnly);
    if (kind === "narrative") {
      const paragraphs = parseNarrative(project, raw);
      const joined = paragraphs.map((p) => p.text).join("\n\n");
      current.narrative = { ...meta, generated: { text: joined, paragraphs }, text: joined };
    } else if (kind === "carousel") {
      const content = parseCarousel(project, raw);
      // A rewrite keeps how the photos are framed: that is the photographer's choice, not the words.
      const kept = current.carousel;
      const extra = parseExtraPlaces(raw);
      const captions = { ...(extra.pinterest ? { pinterest: extra.pinterest.description } : {}), ...(extra.google ? { google: extra.google } : {}) };
      current.carousel = {
        ...meta,
        ...structuredClone(content),
        generated: content,
        narrativeSnapshot: narrative,
        ...(kept?.frame ? { frame: kept.frame } : {}),
        ...(kept?.focus ? { focus: kept.focus } : {}),
        ...(Object.keys(captions).length ? { captions } : {}),
        // Where a pin and the Google button lead is the photographer's choice: a rewrite keeps it.
        ...(extra.pinterest || kept?.pin ? { pin: { title: extra.pinterest?.title ?? kept?.pin?.title ?? "", link: kept?.pin?.link ?? "" } } : {}),
        ...(kept?.local ? { local: kept.local } : {}),
      };
    } else if (kind === "reel") {
      const content = parseReel(project, raw);
      current.reel = { ...meta, ...structuredClone(content), generated: content, narrativeSnapshot: narrative };
    } else {
      const content = parseBlog(project, raw);
      current.blog = { ...meta, ...content, generated: { ...content }, narrativeSnapshot: narrative };
    }
  });
}

/** Pinterest and Google, when they're among the places the person posts and their plan has them. */
async function extraPlaces(): Promise<Platform[]> {
  const chosen = (await getSettings()).platforms.filter((p) => PAID_PLATFORMS.includes(p));
  if (chosen.length === 0) return [];
  try {
    return PLANS[await currentPlanId()].platforms === null ? chosen : [];
  } catch {
    return [];
  }
}

/** The pin and Google update the AI wrote alongside the social post, when asked for them. */
export function parseExtraPlaces(raw: string): { pinterest?: { title: string; description: string }; google?: string } {
  let parsed: Record<string, unknown>;
  try {
    parsed = parseJson(raw);
  } catch {
    return {};
  }
  const pin = (parsed.pinterest ?? {}) as Record<string, unknown>;
  const title = text(pin.title, PIN_TITLE_LIMIT).replace(/\s+/g, " ").trim();
  const description = text(pin.description, PLATFORM_RULES.pinterest.limit).trim();
  const google = text(parsed.google, PLATFORM_RULES.google.limit).trim();
  return {
    ...(title || description ? { pinterest: { title, description } } : {}),
    ...(google ? { google } : {}),
  };
}

export interface ProjectPatch {
  name?: unknown;
  details?: unknown;
  notes?: unknown;
  photos?: unknown;
  ignoredFlags?: unknown;
  suggestedDetails?: unknown;
  dismissedSuggestions?: unknown;
  exported?: unknown;
  narrative?: unknown;
  carousel?: unknown;
  blog?: unknown;
  reel?: unknown;
  /** The shoot's vendor credits, as a whole list (lib/credits.ts). */
  credits?: unknown;
  /** "OK to post?" (lib/okToPost.ts): "yes", "limits", "no", or null to clear it, with its limits. */
  okToPost?: unknown;
  postLimits?: unknown;
  postLimitNote?: unknown;
  /** Where each piece goes, ticked on Home (lib/places.ts). */
  places?: unknown;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Validates transcription metadata sent with a newly confirmed voice note. */
function parseTranscription(value: unknown): NoteTranscription | undefined {
  const entry = asRecord(value);
  if (!Array.isArray(entry.tokens)) return undefined;
  const seconds = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const tokens: TranscriptToken[] = entry.tokens
    .slice(0, 5000)
    .map((item) => {
      const token = asRecord(item);
      return {
        text: text(token.text, 100).trim(),
        start: seconds(token.start),
        end: seconds(token.end),
        type: token.type === "audio_event" ? ("audio_event" as const) : ("word" as const),
      };
    })
    .filter((token) => token.text);
  return {
    provider: text(entry.provider, 40) || "unknown",
    model: text(entry.model, 80) || "unknown",
    durationSeconds: seconds(entry.durationSeconds),
    language: text(entry.language, 20) || null,
    tokens,
    transcribedAt: text(entry.transcribedAt, 40) || new Date().toISOString(),
  };
}

const KINDS: DraftKind[] = ["narrative", "carousel", "blog", "reel"];

/**
 * Applies the photographer's edits. Editing a draft withdraws its approval.
 * Approving or withdrawing approval of a whole draft is logged as feedback;
 * edits on their own teach nothing until the draft is approved.
 */
export async function applyPatch(projectId: string, patch: ProjectPatch): Promise<Project> {
  const before = await getProject(projectId);
  const after = await applyPatchOnly(projectId, patch);
  // Vendors credited here come back as suggestions on the next shoot.
  if (patch.credits !== undefined && !after.sample) await rememberVendors(after.credits ?? [], before.credits ?? []);
  // Set to Don't post: what's waiting on the calendar from it comes off.
  if (!mayPost(after) && mayPost(before)) await cancelProjectPosts(projectId);
  // The tour's sample shoot (lib/sampleShoot.ts) teaches nothing and isn't counted anywhere.
  if (after.sample) return after;
  for (const kind of KINDS) {
    const was = before[kind]?.approved === true;
    const now = after[kind]?.approved === true;
    if (!was && now) {
      const edited = isEdited(after, kind);
      await logEvent(after, kind, "approve", { edited });
      // For the founder's Insights page: which version was approved, and whether it was taken as written.
      const version = after[kind]?.version ?? 1;
      await recordAppEvent("approve", version);
      if (!edited) await recordAppEvent("approve_unedited", version);
      // Lessons from edits that were in use and kept count this shoot in their favour.
      await confirmUsedLessons(after, kind);
    }
    else if (was && !now && asRecord(patch[kind]).approved === false) await logEvent(after, kind, "unapprove");
  }
  return after;
}

async function applyPatchOnly(projectId: string, patch: ProjectPatch): Promise<Project> {
  return updateProject(projectId, (project) => {
    if (patch.name !== undefined) {
      const name = text(patch.name, 120).trim();
      if (!name) throw badRequest("Give the project a name.");
      project.name = name;
    }

    if (patch.details !== undefined) {
      if (!Array.isArray(patch.details)) throw badRequest("Details must be a list.");
      const previous = new Map(project.details.map((detail) => [detail.id, detail]));
      project.details = patch.details.slice(0, 40).map((item) => {
        const entry = asRecord(item);
        const id = typeof entry.id === "string" && entry.id ? entry.id : randomUUID();
        // An existing detail keeps where it came from (an answer, feedback)
        // and the photo it is about, even after its text is edited.
        const existing = previous.get(id);
        return {
          id,
          label: text(entry.label, 80),
          value: text(entry.value, 500),
          source: existing ? existing.source : ("manual" as const),
          ...(existing?.photoId ? { photoId: existing.photoId } : {}),
        };
      });
    }

    if (patch.notes !== undefined) {
      if (!Array.isArray(patch.notes)) throw badRequest("Notes must be a list.");
      const previous = new Map(project.notes.map((note) => [note.id, note]));
      project.notes = patch.notes.slice(0, 20).map((item) => {
        const entry = asRecord(item);
        const id = typeof entry.id === "string" && entry.id ? entry.id : randomUUID();
        // An existing note keeps where it came from and its transcription
        // data; editing the text of a voice note does not make it typed.
        const existing = previous.get(id);
        const transcription = existing
          ? existing.transcription
          : entry.source === "voice"
            ? parseTranscription(entry.transcription)
            : undefined;
        return {
          id,
          text: text(entry.text, 4000),
          source: existing ? existing.source : entry.source === "voice" ? ("voice" as const) : ("manual" as const),
          ...(transcription ? { transcription } : {}),
        };
      });
    }

    if (patch.photos !== undefined) {
      if (!Array.isArray(patch.photos)) throw badRequest("Photos must be a list.");
      for (const item of patch.photos) {
        const entry = asRecord(item);
        const photo = project.photos.find((p) => p.id === entry.id);
        if (photo && entry.description !== undefined) {
          const description = text(entry.description, 500);
          // The photographer's own words now: never replaced by names from Lightroom again.
          if (description !== photo.description) delete photo.descriptionFrom;
          photo.description = description;
        }
        // What the companion saw in it (New shoot sends it once the photo is in).
        if (photo && entry.seen !== undefined) photo.seen = cleanSeen(entry.seen);
      }
    }

    if (patch.suggestedDetails !== undefined) {
      // Only removing is allowed here: added (confirmed) or turned down.
      if (!Array.isArray(patch.suggestedDetails)) throw badRequest("Suggestions must be a list.");
      const keep = new Set(patch.suggestedDetails.map((item) => asRecord(item).id).filter((id) => typeof id === "string"));
      project.suggestedDetails = (project.suggestedDetails ?? []).filter((d) => keep.has(d.id));
    }
    if (patch.dismissedSuggestions !== undefined) {
      if (!Array.isArray(patch.dismissedSuggestions)) throw badRequest("Dismissed suggestions must be a list.");
      project.dismissedSuggestions = [
        ...new Set(patch.dismissedSuggestions.map((item) => text(item, 200).trim()).filter(Boolean)),
      ].slice(-200);
    }
    if (patch.ignoredFlags !== undefined) {
      if (!Array.isArray(patch.ignoredFlags)) throw badRequest("Ignored flags must be a list.");
      project.ignoredFlags = [
        ...new Set(patch.ignoredFlags.map((item) => text(item, 200).trim()).filter(Boolean)),
      ].slice(0, 200);
    }

    if (patch.credits !== undefined) {
      if (!Array.isArray(patch.credits)) throw badRequest("Credits must be a list.");
      project.credits = readCredits(patch.credits, randomUUID);
    }

    if (patch.okToPost !== undefined) {
      const said = readOkToPost(patch.okToPost);
      if (patch.okToPost !== null && !said) throw badRequest("OK to post? must be yes, limits or no.");
      if (said) project.okToPost = said;
      else delete project.okToPost;
    }
    if (patch.postLimits !== undefined) project.postLimits = readPostLimits(patch.postLimits);
    if (patch.postLimitNote !== undefined) project.postLimitNote = readLimitNote(patch.postLimitNote);

    if (patch.places !== undefined) {
      const places = readPlaces(patch.places);
      if (!places) throw badRequest("Places must be a list for each piece.");
      project.places = { ...(project.places ?? {}), ...places };
    }

    if (patch.exported === true && !project.firstExportedAt) {
      project.firstExportedAt = new Date().toISOString();
    }

    if (patch.narrative !== undefined) {
      const draft = project.narrative;
      if (!draft) throw badRequest("Generate the narrative first.");
      const change = asRecord(patch.narrative);
      if (change.text !== undefined) {
        const next = text(change.text, 20000);
        if (next !== draft.text) draft.approved = false;
        draft.text = next;
      }
      if (change.approved !== undefined) {
        if (change.approved === true && !draft.text.trim()) {
          throw badRequest("An empty narrative cannot be approved.");
        }
        draft.approved = change.approved === true;
      }
    }

    if (patch.carousel !== undefined) {
      const draft = project.carousel;
      if (!draft) throw badRequest("Generate the carousel first.");
      const change = asRecord(patch.carousel);
      const shape = () => JSON.stringify([draft.concept, draft.slides, draft.postCaption, draft.frame, draft.focus, draft.captions, draft.pin, draft.local]);
      const before = shape();
      if (change.frame !== undefined) {
        // An unknown frame is ignored; portrait is the default, so it isn't stored.
        const frame = readFrame(change.frame);
        if (frame === "portrait") delete draft.frame;
        else if (frame) draft.frame = frame;
      }
      if (change.focus !== undefined) {
        const focus = readFocus(change.focus, project.photos.map((p) => p.id));
        if (Object.keys(focus).length) draft.focus = focus;
        else delete draft.focus;
      }
      if (change.captions !== undefined) {
        const captions = readCaptions(change.captions);
        if (Object.keys(captions).length) draft.captions = captions;
        else delete draft.captions;
      }
      if (change.pin !== undefined) {
        const pin = readPin(change.pin);
        if (pin) draft.pin = pin;
        else delete draft.pin;
      }
      if (change.local !== undefined) {
        const local = readLocal(change.local);
        if (local) draft.local = local;
        else delete draft.local;
      }
      if (change.concept !== undefined) draft.concept = text(change.concept, 1000);
      if (change.postCaption !== undefined) draft.postCaption = text(change.postCaption, 4000);
      if (change.slides !== undefined) {
        if (!Array.isArray(change.slides)) throw badRequest("Slides must be a list.");
        draft.slides = change.slides.slice(0, 12).map((item) => {
          const entry = asRecord(item);
          const photoId = project.photos.some((p) => p.id === entry.photoId)
            ? (entry.photoId as string)
            : null;
          return { photoId, caption: text(entry.caption, 600) };
        });
      }
      if (before !== shape()) {
        draft.approved = false;
      }
      if (change.approved !== undefined) draft.approved = change.approved === true;
    }

    if (patch.reel !== undefined) {
      const draft = project.reel;
      if (!draft) throw badRequest("Generate the reel first.");
      const change = asRecord(patch.reel);
      const before = JSON.stringify([draft.hook, draft.shots, draft.caption, draft.music, draft.cover, draft.coverPhotoId, draft.captions]);
      if (change.hook !== undefined) draft.hook = text(change.hook, 200);
      if (change.cover !== undefined) draft.cover = text(change.cover, 200);
      if (change.coverPhotoId !== undefined) {
        // A photo of this shoot, or nothing (the first beat's photo).
        if (project.photos.some((p) => p.id === change.coverPhotoId)) draft.coverPhotoId = change.coverPhotoId as string;
        else delete draft.coverPhotoId;
      }
      if (change.captions !== undefined) draft.captions = change.captions === true;
      if (change.caption !== undefined) draft.caption = text(change.caption, 2200);
      if (change.music !== undefined) draft.music = text(change.music, 600);
      if (change.shots !== undefined) {
        if (!Array.isArray(change.shots)) throw badRequest("Shots must be a list.");
        draft.shots = change.shots.slice(0, 12).map((item) => {
          const entry = asRecord(item);
          const seconds = typeof entry.seconds === "number" && Number.isFinite(entry.seconds) ? entry.seconds : 2.5;
          return {
            photoId: project.photos.some((p) => p.id === entry.photoId) ? (entry.photoId as string) : null,
            seconds: Math.round(Math.min(6, Math.max(1, seconds)) * 2) / 2,
            text: text(entry.text, 120),
            voiceover: text(entry.voiceover, 400),
            ...readBeatExtras(entry),
          };
        });
      }
      if (before !== JSON.stringify([draft.hook, draft.shots, draft.caption, draft.music, draft.cover, draft.coverPhotoId, draft.captions])) {
        draft.approved = false;
      }
      if (change.approved !== undefined) draft.approved = change.approved === true;
    }

    if (patch.blog !== undefined) {
      const draft = project.blog;
      if (!draft) throw badRequest("Generate the blog draft first.");
      const change = asRecord(patch.blog);
      const before = draft.title + "\u0000" + draft.body;
      if (change.title !== undefined) draft.title = text(change.title, 300);
      if (change.body !== undefined) draft.body = text(change.body, 20000);
      if (before !== draft.title + "\u0000" + draft.body) draft.approved = false;
      // The SEO pack is edited apart from the post, so it leaves the approval alone.
      if (change.seo !== undefined) {
        const seo = readSeo(change.seo, project);
        if (seo) draft.seo = seo;
        else delete draft.seo;
      }
      if (change.approved !== undefined) {
        if (change.approved === true && !draft.body.trim()) {
          throw badRequest("An empty blog draft cannot be approved.");
        }
        draft.approved = change.approved === true;
      }
    }
  });
}
