import type { AutoDraft, ReadyCard } from "./exportReady";
import type { Credit } from "./credits";
import type { GalleryLink } from "./gallery";
import type { OkToPost, PostLimit } from "./okToPost";
import type { GoogleButton, Platform } from "./platforms";
import type { ThrowbackOf } from "./throwback";
import type { Testimonial } from "./testimonials";

/**
 * Where a piece of context came from: typed by hand, or spoken and
 * transcribed. Editor imports (for example Lightroom Classic or DaVinci
 * Resolve) would add their own values here without changing the rest of the
 * model.
 */
export type ContextSource = "manual" | "voice" | "conversation" | "lightroom";

/** One word or non-speech sound from a transcription, with its timing. */
export interface TranscriptToken {
  text: string;
  /** Seconds from the start of the recording. */
  start: number | null;
  end: number | null;
  type: "word" | "audio_event";
}

/**
 * Structured data from a transcription, kept apart from the readable note.
 * It records what was observable (words, timing, sounds such as laughter)
 * and is never sent to the writing AI by the main application.
 */
export interface NoteTranscription {
  provider: string;
  model: string;
  durationSeconds: number | null;
  language: string | null;
  tokens: TranscriptToken[];
  transcribedAt: string;
}

/** A fact the photographer has confirmed. Drafts may state these. */
export interface Detail {
  id: string;
  label: string;
  value: string;
  source: ContextSource;
  /** The photo this fact is about, when it came from a question or feedback on one. */
  photoId?: string;
}

/** The photographer's own words about the day. */
export interface Note {
  id: string;
  text: string;
  source: ContextSource;
  /** Present only for notes that began as a voice recording. */
  transcription?: NoteTranscription;
}

export interface PhotoOriginal {
  /** The stored type: JPEG, PNG, WebP, HEIC/HEIF or DNG. */
  mimeType: string;
  /** Size in bytes, as storage reported it. */
  bytes: number;
  /** Its name on the photographer's computer or phone, for downloading it again. */
  name: string;
}

export type PlayableCopy =
  /** The copy is stored beside the original. */
  | { bytes: number; madeAt: string }
  /** No copy could be made (too long to convert in time, or ffmpeg couldn't read it), so it isn't tried again for this original. */
  | { failed: "too-long" | "unreadable"; madeAt: string; converter?: number };

/**
 * Bumped when the converter itself is fixed. A failure recorded by an older
 * converter isn't trusted: the copy is tried again. (Version 2: the original
 * is downloaded before ffmpeg runs; version 1 crashed on Vercel for every
 * video and marked them all "unreadable".)
 */
export const PLAYABLE_CONVERTER = 2;

/** The recorded failure, if it still holds for the current converter. */
export function playableFailure(playable: PlayableCopy | undefined): "too-long" | "unreadable" | undefined {
  if (!playable || !("failed" in playable)) return undefined;
  return playable.converter === PLAYABLE_CONVERTER ? playable.failed : undefined;
}

export interface Photo {
  id: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  /** "video" when this item's original is a video clip (its working file is the video poster frame). */
  mediaKind?: "image" | "video";
  /** Duration in seconds for uploaded video clips, when known. */
  durationSeconds?: number;
  /** Transcript of spoken audio extracted from an uploaded video, used for TikTok/captions. */
  videoTranscript?: string;
  /** Optional description written by the photographer. */
  description: string;
  source: ContextSource;
  addedAt: string;
  /** True when a small thumbnail was stored with it, for showing on screen. */
  hasThumb?: boolean;
  /** Lightroom Classic's id for the photo, when the plugin uploaded it. */
  lrId?: string;
  /**
   * The file exactly as it came from the camera or phone, kept untouched
   * beside the working copy above (which is what the app shows and the AI
   * reads). Absent for photos added before originals were kept, and for
   * ones whose original couldn't be stored.
   */
  original?: PhotoOriginal;
  /**
   * For videos: a copy every browser can play (H.264 and AAC in MP4, at
   * most 1080p), made on the server from the original, which stays
   * untouched. Only the previews use it; posting and downloads use the
   * original. Absent until it has been made.
   */
  playable?: PlayableCopy;
  /**
   * Where "who is in it" came from when the companion filled it in from the
   * names tagged in Lightroom or Resolve (or said while editing). Cleared
   * as soon as the photographer edits it themselves.
   */
  descriptionFrom?: "lightroom" | "resolve";
  /** What the people step last looked at for this photo, so it isn't asked twice. */
  peopleSeen?: string;
  /**
   * Up to three plain nouns for what is in the photo ("cat", "coffee cup"),
   * so the companion can react to it on screen. Never sent to the writer.
   */
  seen?: string[];
}

/** What the photographer did with one photo in Lightroom Classic during a session. */
export interface LightroomPhoto {
  /** Lightroom's id for the photo in its catalog. */
  lrId: string;
  /** The file name, for the photographer's eyes only. */
  name: string;
  /** Star rating, 0 to 5. */
  rating: number;
  pick: "pick" | "reject" | null;
  /** The colour label, if any (red, yellow, green, blue, purple). */
  label: string;
  keywords: string[];
  caption: string;
  title: string;
  /** A short summary of the edit, such as "warmer, brighter, cropped". */
  edits: string;
  /** When it was taken (ISO date and time), from the camera, via Lightroom. */
  takenAt?: string;
  /** Location fields the photographer filled in Lightroom (never GPS). */
  place?: { venue?: string; city?: string; region?: string; country?: string };
  /** Seconds it was selected while the session ran. */
  seconds: number;
}

/**
 * One editing session, started and stopped by the photographer: in Lightroom
 * Classic (photos), or a timeline sent from DaVinci Resolve Studio (video,
 * where each entry is a clip and its "caption" holds the marker notes).
 */
export interface LightroomSession {
  id: string;
  /** Missing on sessions from before Resolve was supported: those are Lightroom. */
  source?: "lightroom" | "resolve";
  /** For Resolve: the timeline's name. */
  timeline?: string;
  startedAt: string;
  updatedAt: string;
  endedAt?: string;
  /** How many photos were looked at, including ones not kept. */
  seen: number;
  /** Lightroom's id for the photo selected at the last update, for "That's Priya". */
  current?: string;
  /** Photos with something to say: rated, picked, rejected, labelled, keyworded or captioned. */
  photos: LightroomPhoto[];
}

interface DraftMeta {
  approved: boolean;
  generatedAt: string;
  /** Which AI provider produced the original text ("anthropic" or "mock"). */
  provider: string;
  /** True when an approved brand voice profile guided this draft. */
  usedVoice?: boolean;
  /** 1 for the first generation; each generation or revision adds one. */
  version?: number;
  /** Ids of the creator preferences included when this version was written. */
  usedPreferences?: string[];
  /**
   * Approval or rejection of parts of this draft, keyed by component id
   * ("p2", "s1", "title", "slides", "postCaption"). Each mark keeps the text
   * it was given for, so a mark on text that has since changed is ignored.
   */
  marks?: Record<string, ComponentMark>;
}

export interface ComponentMark {
  verdict: "approved" | "rejected";
  text: string;
  /** What should change, in the creator's words. Empty for a bare "no". */
  note: string;
  at: string;
}

export interface NarrativeParagraph {
  text: string;
  /** Labels of the details, notes and photos the AI says it drew on. */
  basis: string[];
}

export interface NarrativeDraft extends DraftMeta {
  /** The AI's original output, kept unchanged so edits can be detected. */
  generated: { text: string; paragraphs: NarrativeParagraph[] };
  /** The current text, including the photographer's edits. */
  text: string;
}

export interface CarouselSlide {
  photoId: string | null;
  caption: string;
}

export interface CarouselContent {
  concept: string;
  slides: CarouselSlide[];
  postCaption: string;
}

/** The shape every photo of the post is cropped to: Instagram's portrait 4:5, square, or landscape 1.91:1. */
export const POST_FRAMES = ["portrait", "square", "landscape"] as const;
export type PostFrame = (typeof POST_FRAMES)[number];

/** Where a photo's crop sits, from 0 (left or top) to 1 (right or bottom). */
export interface PhotoFocus {
  x: number;
  y: number;
}

export interface CarouselDraft extends DraftMeta, CarouselContent {
  generated: CarouselContent;
  /** The post's frame. Missing means portrait, the shape the preview always showed. */
  frame?: PostFrame;
  /** Where each photo is cropped, by photo id (so reordering and rewrites keep it). Missing means centered. */
  focus?: Record<string, PhotoFocus>;
  /** The photographer's own caption for a platform, where the main one doesn't fit or suit it. */
  captions?: Partial<Record<Platform, string>>;
  /** Pinterest: the pin's title, and where a tap on it goes (lib/platforms.ts). */
  pin?: { title: string; link: string };
  /** Google Business Profile: the update's button, and where it goes. */
  local?: { button: GoogleButton; link: string };
  /** The narrative text this was generated from, to detect staleness. */
  narrativeSnapshot: string;
}

export interface BlogContent {
  title: string;
  body: string;
  /** Photos chosen to go with the post, in order. Older drafts have none. */
  photoIds?: string[];
}

/** What search engines read about a blog post (lib/seo.ts). */
export interface BlogSeo {
  /** The blue link in Google's results. */
  seoTitle: string;
  /** The lines under it. */
  description: string;
  /** The end of the post's web address. */
  slug: string;
  /** What someone would search to find the post. */
  keyword: string;
  /** A description of each photo, by photo id, read aloud to blind visitors and by search engines. */
  alt: Record<string, string>;
}

export interface BlogDraft extends DraftMeta, BlogContent {
  generated: BlogContent;
  narrativeSnapshot: string;
  /** The SEO pack, once written. Editing it never withdraws the post's approval. */
  seo?: BlogSeo;
}

/** One photo in a short vertical video, held for a few seconds. */
/** What a beat does in the video, in the order a good TikTok uses them. */
export const BEAT_ROLES = ["hook", "setup", "story", "build", "twist", "payoff", "cta", "loop"] as const;
export type BeatRole = (typeof BEAT_ROLES)[number];

/** How the photo moves during its beat. */
export const CAMERA_MOVES = ["punch", "push", "pull", "panRight", "panLeft", "drift"] as const;
export type CameraMove = (typeof CAMERA_MOVES)[number];

export interface ReelShot {
  photoId: string | null;
  seconds: number;
  /** On-screen text, or empty. */
  text: string;
  /** What the photographer could say over it, or empty. */
  voiceover: string;
  /** Its job in the video (hook, setup, twist…). Missing on older reels. */
  role?: BeatRole;
  /** How the photo moves. Missing on older reels (a gentle drift). */
  camera?: CameraMove;
  /** A sound cue for the beat ("record scratch on the cut"), or empty. */
  sound?: string;
}

export interface ReelContent {
  /** The opening line, on screen in the first seconds. */
  hook: string;
  shots: ReelShot[];
  caption: string;
  /** The kind of sound to look for (mood, tempo, genre). Never a named song. */
  music: string;
  /**
   * The words on the cover. Older reels hold a description of the whole
   * cover here ("P1 with “Fog lifted”"), written before the photo had its own field.
   */
  cover?: string;
  /** The cover's photo, by id so it survives photos being added or reordered. Missing: the first beat's photo. */
  coverPhotoId?: string;
  /** Burn the voiceover in as captions (most people watch with the sound off). */
  captions?: boolean;
}

export interface ReelDraft extends DraftMeta, ReelContent {
  generated: ReelContent;
  narrativeSnapshot: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  details: Detail[];
  notes: Note[];
  photos: Photo[];
  /**
   * Flagged phrases the photographer has dismissed as not being facts.
   * They silence the flag but are never sent to the AI.
   */
  ignoredFlags?: string[];
  /** Facts found in the notes, offered for one-tap confirming (see lib/suggestDetails). */
  suggestedDetails?: { id: string; label: string; value: string }[];
  /** Suggested values the photographer turned down, never offered again. */
  dismissedSuggestions?: string[];
  /** What the suggestion step last looked at, so it isn't asked twice. */
  suggestSeen?: string;
  /** Labels of details already filled in automatically once (so one removed is not added back). */
  autoDetails?: string[];
  /** Names the photographer said or typed while a photo was selected in Lightroom ("That's Priya"), by Lightroom's id. */
  namedPeople?: Record<string, string[]>;
  /** When approved drafts were first downloaded or copied, for timing. */
  firstExportedAt?: string;
  narrative: NarrativeDraft | null;
  carousel: CarouselDraft | null;
  blog: BlogDraft | null;
  /** The TikTok Reel script. Missing on shoots created before it existed. */
  reel?: ReelDraft | null;
  /** Who this shoot belongs to. Missing means the default creator. */
  creatorId?: string;
  /**
   * The client gallery the shoot was started from (Pixieset, Pic-Time...),
   * kept only to open it again. Never sent to the AI: client galleries are private.
   */
  gallery?: GalleryLink;
  /** What the client agreed to: "yes", "limits" or "no" (lib/okToPost.ts). Missing means not said. */
  okToPost?: OkToPost;
  /** With "limits": which ones. */
  postLimits?: PostLimit[];
  /** With "limits": anything else the client asked, in the photographer's words. */
  postLimitNote?: string;
  /** The vendors credited on its posts (planner, florist, venue...). See lib/credits.ts. */
  credits?: Credit[];
  /** Instructions that apply only inside this project. */
  instructions?: LocalInstruction[];
  /**
   * The piece as it was before the last "Not quite" on Home (lib/notQuite.ts),
   * so "Put it back" can restore it, and the instruction that rewrite added.
   */
  notQuiteUndo?: NotQuiteUndo;
  /** All three pieces as they were before "How would you say it?" on the first shoot (lib/yourWords.ts). */
  yourWordsUndo?: YourWordsUndo;
  /** Where each piece goes, as picked on Home (lib/places.ts). Missing means the usual places. */
  places?: Partial<Record<OutputKind, string[]>>;
  /** Questions the companion asked about this shoot. */
  questions?: CompanionQuestion[];
  /**
   * What the photographer asked for when they made the shoot in the browser
   * (New shoot), in order. Missing means the usual social post and blog post.
   */
  make?: OutputKind[];
  /** Creator preferences the creator said do not fit this shoot. */
  excludedPreferences?: string[];
  /** Editing sessions recorded by the Lightroom Classic plugin. */
  sessions?: LightroomSession[];
  /** The companion handling a new export start to finish: writing its posts, then asking for your yes (lib/exportReady.ts). */
  autoDraft?: AutoDraft;
  /** A week of posts made from this shoot (Studio's week planner, lib/weekPlan.ts). */
  weekPlan?: WeekPlan | null;
  /** The guided tour's sample shoot (lib/sampleShoot.ts): prewritten, never counted, teaches nothing, deleted after. */
  sample?: boolean;
  /** A throwback: a past shoot shared again, and when it really happened (lib/throwback.ts). */
  throwbackOf?: ThrowbackOf;
  /** A quote post: the client's kind words it is built around (lib/testimonials.ts). */
  testimonial?: Testimonial;
}

/** Where a week-plan post goes: a social platform, TikTok, or the photographer's blog. */
export type WeekChannel = Platform | "tiktok" | "blog";

/** One post in a week plan. */
export interface WeekPost {
  id: string;
  /** Days after the week starts, 0 to 6. */
  day: number;
  /** Local time to post, "HH:MM". */
  time: string;
  channel: WeekChannel;
  /** What this post is about, in a few words ("The first look"). */
  angle: string;
  /** The words to post. For the blog, a line to share it with. */
  caption: string;
  /** The shoot's photos for this post, in order. */
  photoIds: string[];
  /** Ticked off once posted. */
  done?: boolean;
}

export interface WeekPlan {
  /** The first day of the week, "YYYY-MM-DD", in the photographer's own calendar. */
  startsOn: string;
  posts: WeekPost[];
  generatedAt: string;
  provider: string;
}

export type DraftKind = "narrative" | "carousel" | "blog" | "reel";

/** The drafts a photographer can ask for: everything but the story they're written from. */
export const OUTPUT_KINDS = ["carousel", "blog", "reel"] as const;
export type OutputKind = (typeof OUTPUT_KINDS)[number];

/* ------------------------------------------------------------ brand voice */

export type SampleKind = "blog" | "caption";

/** A piece of the studio's own published writing, used to learn its voice. */
export interface VoiceSample {
  id: string;
  kind: SampleKind;
  text: string;
}

/** Conventions that differ between blog posts and Instagram captions. */
export interface FormatVoice {
  conventions: string;
  /** Sentence shapes with specifics replaced by [placeholders], one per line. */
  openings: string;
  closings: string;
}

/**
 * A short description of how the studio writes. It describes style only and
 * is never a source of facts about a shoot.
 */
export interface VoiceProfile {
  tone: string;
  vocabulary: string;
  sentences: string;
  storytelling: string;
  /** Words and habits to avoid, one per line. */
  avoid: string;
  blog: FormatVoice;
  caption: FormatVoice;
}

/** Studio-wide: one set of samples and one profile for every project. */
export interface BrandVoice {
  samples: VoiceSample[];
  /** The current profile, including the photographer's edits. */
  profile: VoiceProfile | null;
  /** The AI's original profile, kept unchanged so edits can be detected. */
  generated: VoiceProfile | null;
  /** Only an approved profile is used for writing. */
  approved: boolean;
  generatedAt: string | null;
  provider: string | null;
  /** The profile was written from the person's own published posts and put to use without asking (lib/pastWork.ts). */
  fromPosts?: boolean;
}

/** One draft of a shoot, for lists: to check (written, not approved), to write (asked for, not written yet), or approved. */
export interface DraftState {
  kind: OutputKind;
  state: "check" | "write" | "approved";
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  photoCount: number;
  creatorId: string;
  /** The first photo, shown as the shoot's cover. */
  coverPhotoId?: string;
  /** The first few photos (up to four), fanned out in lists. */
  photoIds?: string[];
  /** Where the shoot came from: the editing app of its latest session, or uploaded in the browser. */
  source?: "lightroom" | "resolve" | "upload";
  /** How many drafts are left: written but not approved yet, or asked for and not written yet. */
  waitingCount?: number;
  /** Where the shoot stands, for the list: no story yet, story waiting, drafts waiting, or all approved. */
  stage: "start" | "drafts" | "done";
  /** Each draft the shoot should have, and where it stands. */
  drafts?: DraftState[];
  /** How many of the drafts (social post, blog post) are written. */
  draftCount: number;
  /** True while Lightroom is connected to this shoot (a session running and heard from recently). */
  connected?: boolean;
  /** The guided tour's sample shoot: shown with a Sample badge. */
  sample?: boolean;
  /** True while the companion is writing this export's posts (lib/exportReady.ts). */
  writing?: boolean;
  /** The companion wrote this export's posts and they wait, untouched, for your yes: Home's "ready" card. */
  ready?: ReadyCard;
}

/* --------------------------------------------------------------- learning */

/** A person whose voice and preferences the companion learns. */
export interface Creator {
  id: string;
  name: string;
  /** True for invented profiles used during development and evaluation. */
  fictional: boolean;
  /** True for a client voice (Studio): posts written as the client, in a voice learned just for them. */
  client?: boolean;
  createdAt: string;
}

/**
 * Where a piece of feedback applies:
 * - "draft": only the next revision of this one draft
 * - "project": every draft of this shoot
 * - "creator": a preference to remember for future shoots
 * - "fact": something true about this shoot, which becomes a confirmed detail
 */
export type FeedbackScope = "draft" | "project" | "creator" | "fact";

/** Which kind of writing a preference applies to. */
export type PreferenceTarget = "all" | DraftKind;

export type NotQuiteUndo =
  | { kind: "carousel"; content: CarouselContent; instructionId?: string; at: string }
  | { kind: "blog"; content: BlogContent; instructionId?: string; at: string }
  | { kind: "reel"; content: ReelContent; instructionId?: string; at: string };

export interface YourWordsUndo {
  carousel?: CarouselContent;
  blog?: BlogContent;
  reel?: ReelContent;
  /** The shoot note and the instructions the rewrite added, taken away again on put back. */
  noteId: string;
  instructionIds: string[];
  at: string;
}

export interface LocalInstruction {
  id: string;
  scope: "draft" | "project";
  /** For "draft" scope: the draft it belongs to. */
  kind?: DraftKind;
  text: string;
  source: ContextSource;
  /** Set once a revision has used a draft instruction. */
  usedAt?: string;
  createdAt: string;
}

export interface CompanionQuestion {
  id: string;
  photoId: string | null;
  question: string;
  why: string;
  askedAt: string;
  provider: string;
  answer?: string;
  answerSource?: ContextSource;
  answeredAt?: string;
  /** The confirmed detail created from the answer. */
  detailId?: string;
  dismissed?: boolean;
}

export interface PreferenceEvidence {
  eventId: string;
  at: string;
  projectId: string;
  /**
   * stated: the creator said it; repeated: a matching instruction on another
   * shoot; contradicted: the creator said it did not fit; edited/confirmed:
   * changed or confirmed on the learning page.
   */
  type: "stated" | "repeated" | "contradicted" | "edited" | "confirmed";
  text: string;
}

export interface Preference {
  id: string;
  text: string;
  appliesTo: PreferenceTarget;
  /** explicit: the creator asked for it to be remembered. inferred: from repeated choices. */
  origin: "explicit" | "inferred";
  /** Inferred preferences start tentative; explicit ones start established. */
  strength: "tentative" | "established";
  /** "review" means later feedback disagreed with an explicit preference. */
  status: "active" | "review" | "retired";
  /**
   * Earlier preferences this one contradicts, found when it was saved. Until
   * the creator says which wins, this one applies and those are held back.
   */
  conflictsWith?: string[];
  evidence: PreferenceEvidence[];
  createdAt: string;
  updatedAt: string;
}

export type FeedbackVerdict = "approve" | "reject" | "comment" | "revise" | "unapprove";

/** One yes, no, comment or revision, attached to a version and component. */
export interface FeedbackEvent {
  id: string;
  at: string;
  projectId: string;
  kind: DraftKind | "question";
  /** Component id, or "whole" for the entire draft. */
  component: string;
  version: number;
  verdict: FeedbackVerdict;
  /** The creator's words. Empty for a bare yes or no. */
  text: string;
  scope: FeedbackScope | null;
  source: ContextSource;
  /** The component's text when the feedback was given, so it stays interpretable. */
  snapshot: string;
  /** For approvals: whether the creator had edited the text first. */
  edited?: boolean;
  /** "facts" when the creator flagged something wrong or made up. */
  reason?: string;
  /** Set when the creator forgot a preference this event taught; the text is erased. */
  forgotten?: boolean;
}

export interface CreatorLearning {
  preferences: Preference[];
  events: FeedbackEvent[];
  /** How each tone the companion offers has gone (lib/tones). Missing until one is offered. */
  tones?: Partial<Record<ToneId, ToneState>>;
  /** Things the creator said or typed to teach their voice ("Teach me"), newest last. Style only, never facts. */
  said?: SaidSample[];
  /** How they talk, carried into writing: learned from questions they answered out loud (lib/talkVoice). */
  talk?: TalkNotes;
}

/** Notes on how someone talks, for writing in their voice. Editable; style only, never facts. */
export interface TalkNotes {
  /** One note per line, as shown in Teach me (with the person's edits). */
  notes: string;
  /** What the AI wrote, kept so edits can be told apart. */
  generated: string;
  /** When they were last learned or edited. */
  at: string;
  /** How many answers they were learned from. */
  answers: number;
}

export type ToneId = "punchier" | "warmer" | "story" | "playful" | "lens" | "understated";

export interface ToneState {
  /** Times you said yes to it, and the shoots where you did (it settles after three). */
  liked: number;
  likedOn: string[];
  /** Times you said Not now, and how many in a row. */
  passed: number;
  streak: number;
  /** It rests until this many shoots have been reviewed (see lib/tones shootClock). */
  restUntil: number;
  /** When it was last passed on, so your own words since can bring it back early. */
  passedAt?: string;
  /** Three Not nows in a row: not for you, unless your own edits lean that way. */
  retired?: boolean;
  /** You turned it off on the learning page. Never offered until you turn it on. */
  off?: boolean;
  /** Settled: written that way by default (a preference was added). */
  settled?: string;
  /** Shoots it was offered on, for which draft, and what you said. */
  /** Offers made, and the answer and when it was given (offers are in the order they were made). */
  offered: { projectId: string; kind: DraftKind; answer?: "yes" | "no"; answeredAt?: string }[];
}

export interface SaidSample {
  id: string;
  text: string;
  at: string;
  how: "said" | "typed";
  /** The question it answered, when it came from Talk to me's questions (lib/talkVoice). */
  question?: string;
}
