/**
 * Where a piece of context came from: typed by hand, or spoken and
 * transcribed. Editor imports (for example Lightroom Classic or DaVinci
 * Resolve) would add their own values here without changing the rest of the
 * model.
 */
export type ContextSource = "manual" | "voice" | "conversation";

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

export interface Photo {
  id: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  /** Optional description written by the photographer. */
  description: string;
  source: ContextSource;
  addedAt: string;
}

interface DraftMeta {
  approved: boolean;
  generatedAt: string;
  /** Which AI provider produced the original text ("anthropic" or "mock"). */
  provider: string;
  /** True when an approved brand voice profile guided this draft. */
  usedVoice?: boolean;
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

export interface CarouselDraft extends DraftMeta, CarouselContent {
  generated: CarouselContent;
  /** The narrative text this was generated from, to detect staleness. */
  narrativeSnapshot: string;
}

export interface BlogContent {
  title: string;
  body: string;
}

export interface BlogDraft extends DraftMeta, BlogContent {
  generated: BlogContent;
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
  /** When approved drafts were first downloaded or copied, for timing. */
  firstExportedAt?: string;
  narrative: NarrativeDraft | null;
  carousel: CarouselDraft | null;
  blog: BlogDraft | null;
  /** Who this wedding belongs to. Missing means the default creator. */
  creatorId?: string;
  /** Questions the companion asked about this wedding. */
  questions?: CompanionQuestion[];
}

export type DraftKind = "narrative" | "carousel" | "blog";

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
 * is never a source of facts about a wedding.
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
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  photoCount: number;
  creatorId: string;
}

/* --------------------------------------------------------------- learning */

/** A person whose voice and preferences the companion learns. */
export interface Creator {
  id: string;
  name: string;
  /** True for invented profiles used during development and evaluation. */
  fictional: boolean;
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
