/**
 * Where a piece of context came from. Only "manual" exists in Milestone 1.
 * Editor imports (for example Lightroom Classic or DaVinci Resolve) would add
 * their own values here without changing the rest of the model.
 */
export type ContextSource = "manual";

/** A fact the photographer has confirmed. Drafts may state these. */
export interface Detail {
  id: string;
  label: string;
  value: string;
  source: ContextSource;
}

/** The photographer's own words about the day. */
export interface Note {
  id: string;
  text: string;
  source: ContextSource;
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
  narrative: NarrativeDraft | null;
  carousel: CarouselDraft | null;
  blog: BlogDraft | null;
}

export type DraftKind = "narrative" | "carousel" | "blog";

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  photoCount: number;
}
