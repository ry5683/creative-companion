"use client";

/*
 * One open shoot (/projects/...): its photos and notes, the posts written from
 * them, and approving each one. The center of the app.
 *
 * This file decides what is on screen and calls the server (/api/projects/[id]
 * and the addresses under it). The parts it shows, such as the photos and each
 * kind of post, are in sections.tsx. The writing itself happens on the server,
 * in lib/service.ts.
 *
 * Many other components borrow its types and small helpers, so a mistake here
 * can show up on Home too.
 */

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api, jsonRequest } from "@/lib/client";
import { BACKGROUND_HEADER, reportActivity } from "@/lib/idle";
import { blogToMarkdown, carouselToText, checkTextOf, hasMaterial, isEdited, postsToWrite, reelToText } from "@/lib/drafts";
import type { BlogSeo, Creator, DraftKind, NoteTranscription, Preference, Project, ReelShot } from "@/lib/types";
import type { Credit } from "@/lib/credits";
import { mayPost, type OkToPost, type PostLimit } from "@/lib/okToPost";
import { CalendarIcon, ChevronRightIcon, DeleteIcon, FollowIcon, PhotoStackIcon, SendIcon, StoryIcon, TimelineIcon } from "./icons";
import { SourceBadge } from "./ShootQueue";
import { stageOf } from "@/lib/stage";
import { companionHold, companionPet, companionReact } from "@/lib/companion/store";
import { describeCommand, parseAction, parseCommand, parseNaming, replaceOnce, type Action } from "@/lib/commands";
import { findUnconfirmedInProject } from "@/lib/verify";
import { writingNow } from "@/lib/exportReady";
import { closeTop, pressButton, scrollPage, typeInto } from "@/lib/pressButton";
import { verdicts } from "@/lib/components";
import { DraftProgress, DraftTabs, ExportBar, OPEN_STORY_EVENT, StartCard, StoryCard, SuggestedDetails, uploadPhotos, decide, defaultTab, type Decision, type OutputKind } from "./sections";
import { activeSession, sessionState } from "@/lib/sessionView";
import { VoiceCommands } from "./VoiceContext";
import { Button, Hint } from "./ui";
import { ShootMaterial } from "./ShootMaterial";
import { Collapsible, Menu } from "./brand";
import { ConfirmDialog } from "./ConfirmDialog";
import { AllDone, OPEN_WEEK_EVENT } from "./AllDone";
import { reduceMotion } from "@/lib/access";
import { ReviewLinkPanel } from "./ReviewLinkPanel";
import { useFeature } from "@/lib/useFeatures";
import { WeekPlanner } from "./WeekPlanner";
import { ShootNameField } from "./ShootNameField";
import { SHOOTS_CHANGED } from "./AccountBar";
import { BACK } from "./PageMotion";
import { usePresence } from "./usePresence";
import { CompanionTipCard } from "./companion/CompanionTipCard";
import { SuggestionsLog, useSuggestionCount } from "./companion/SuggestionsLog";
import { TipMarksContext } from "./companion/TipMarks";
import { bornSoon, bornWatch } from "@/lib/companion/born";
import { photoSwatches, setShootLook } from "@/lib/look";
import { usePlan } from "@/lib/planClient";
import { PLANS } from "@/lib/plans";
import { draftSpot, draftTipSource, holdApproval, useDraftTips, warnTipSource } from "./companion/useDraftTips";
import { toneTipSource, useToneTips } from "./companion/useToneTips";
import { useSeenTags } from "./companion/useSeenTags";
import { squareSaved } from "@/lib/yourSquare";

/**
 * The shoot page. Workspace() loads one shoot and owns everything that changes it; the pieces it lays
 * out (start card, story, draft tabs, the desk for each draft, export) live in sections.tsx and get
 * what they need through WorkspaceActions below.
 *
 * How it works, in the order the code runs:
 * - Edits change the shoot on screen at once and are saved a moment later (edit, flush), so typing
 *   never waits on the server. Waiting edits are saved before any other request and when the page
 *   is hidden or left.
 * - Anything that goes to the server and returns the updated shoot (writing a draft, a revision, an
 *   answer) goes through run(), which also makes the companion think while it waits and plays the
 *   idea-born moment when a rewrite lands.
 * - While a Lightroom or Resolve session runs, the page checks for news; when it ends, or straight
 *   after New shoot, the posts write themselves once.
 * - Spoken or typed commands from the voice bar ("yes to the writing", "make it shorter", "post it")
 *   are turned into the same actions as the buttons, with a moment to undo.
 * - The companion's tips for the draft on screen come from useDraftTips and useToneTips.
 */

/** A partial update sent to the server. Mirrors the PATCH route. */
export type Patch = {
  name?: string;
  details?: { id: string; label: string; value: string }[];
  notes?: { id: string; text: string; source?: "voice"; transcription?: NoteTranscription }[];
  photos?: { id: string; description: string }[];
  ignoredFlags?: string[];
  suggestedDetails?: { id: string; label: string; value: string }[];
  dismissedSuggestions?: string[];
  exported?: true;
  /** The whole list of vendor credits (lib/credits.ts). */
  credits?: Credit[];
  /** "OK to post?" and its limits (lib/okToPost.ts). */
  okToPost?: OkToPost;
  postLimits?: PostLimit[];
  postLimitNote?: string;
  narrative?: { text?: string; approved?: boolean };
  reel?: {
    hook?: string;
    shots?: ReelShot[];
    caption?: string;
    music?: string;
    cover?: string;
    coverPhotoId?: string | null;
    captions?: boolean;
    approved?: boolean;
  };
  carousel?: {
    concept?: string;
    slides?: { photoId: string | null; caption: string }[];
    postCaption?: string;
    approved?: boolean;
  };
  blog?: { title?: string; body?: string; approved?: boolean; seo?: BlogSeo };
};

/** Every post the shoot should have is written and approved: the moment the companion celebrates. */
function allApproved(project: Project | null): boolean {
  return !!project && stageOf(project) === "done";
}

function mergePatch(base: Patch | null, next: Patch): Patch {
  const merged: Patch = { ...(base ?? {}), ...next };
  for (const key of ["narrative", "carousel", "blog", "reel"] as const) {
    if (base?.[key] && next[key]) {
      (merged[key] as object) = { ...base[key], ...next[key] };
    }
  }
  return merged;
}

/**
 * "Change 'golden' to 'warm'": the first place those words appear in the
 * draft on screen, as an edit to save. Null when they aren't there.
 */
function replaceInDraft(project: Project, kind: DraftKind, from: string, to: string): { patch: Patch; apply: (p: Project) => void } | null {
  if (kind === "carousel" && project.carousel) {
    const c = project.carousel;
    const caption = replaceOnce(c.postCaption, from, to);
    if (caption !== null) return { patch: { carousel: { postCaption: caption } }, apply: (p) => { if (p.carousel) { p.carousel.postCaption = caption; p.carousel.approved = false; } } };
    const concept = replaceOnce(c.concept, from, to);
    if (concept !== null) return { patch: { carousel: { concept } }, apply: (p) => { if (p.carousel) { p.carousel.concept = concept; p.carousel.approved = false; } } };
    const index = c.slides.findIndex((sl) => replaceOnce(sl.caption, from, to) !== null);
    if (index >= 0) {
      const slides = c.slides.map((sl, i) => (i === index ? { ...sl, caption: replaceOnce(sl.caption, from, to)! } : sl));
      return { patch: { carousel: { slides } }, apply: (p) => { if (p.carousel) { p.carousel.slides = slides; p.carousel.approved = false; } } };
    }
  }
  if (kind === "blog" && project.blog) {
    const title = replaceOnce(project.blog.title, from, to);
    if (title !== null) return { patch: { blog: { title } }, apply: (p) => { if (p.blog) { p.blog.title = title; p.blog.approved = false; } } };
    const body = replaceOnce(project.blog.body, from, to);
    if (body !== null) return { patch: { blog: { body } }, apply: (p) => { if (p.blog) { p.blog.body = body; p.blog.approved = false; } } };
  }
  if (kind === "reel" && project.reel) {
    const r = project.reel;
    const hook = replaceOnce(r.hook, from, to);
    if (hook !== null) return { patch: { reel: { hook } }, apply: (p) => { if (p.reel) { p.reel.hook = hook; p.reel.approved = false; } } };
    const caption = replaceOnce(r.caption, from, to);
    if (caption !== null) return { patch: { reel: { caption } }, apply: (p) => { if (p.reel) { p.reel.caption = caption; p.reel.approved = false; } } };
    const index = r.shots.findIndex((sh) => replaceOnce(sh.text, from, to) !== null || replaceOnce(sh.voiceover, from, to) !== null);
    if (index >= 0) {
      const shots = r.shots.map((sh, i) =>
        i === index
          ? { ...sh, text: replaceOnce(sh.text, from, to) ?? sh.text, voiceover: replaceOnce(sh.text, from, to) === null ? (replaceOnce(sh.voiceover, from, to) ?? sh.voiceover) : sh.voiceover }
          : sh,
      );
      return { patch: { reel: { shots } }, apply: (p) => { if (p.reel) { p.reel.shots = shots; p.reel.approved = false; } } };
    }
    const cover = r.cover ? replaceOnce(r.cover, from, to) : null;
    if (cover !== null) return { patch: { reel: { cover } }, apply: (p) => { if (p.reel) { p.reel.cover = cover; p.reel.approved = false; } } };
  }
  return null;
}

/**
 * How a reply shows in the voice bar: working (…), not done (couldn't,
 * isn't, first…), or done. The words themselves go to screen readers only.
 */
function toneOf(line: string): "ok" | "miss" | "working" {
  if (/…$/.test(line)) return "working";
  if (/^no\b|\b(couldn't|can't|isn't|aren't|didn't|nothing|first|needs? a tap|already|not written|which|what isn't|try)\b/i.test(line)) return "miss";
  return "ok";
}

/**
 * Drop photos anywhere on the shoot's page to add them: a quiet frame shows
 * while they're held over it.
 */
function PhotoDrop({ project, actions, onError }: { project: Project; actions: WorkspaceActions; onError: (m: string) => void }) {
  const [over, setOver] = useState(false);
  const latest = useRef({ project, actions });
  useEffect(() => {
    latest.current = { project, actions };
  });
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setOver(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const overPage = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setOver(false);
      const { project: p, actions: a } = latest.current;
      void uploadPhotos(p, a, event.dataTransfer?.files ?? null, onError);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", overPage);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", overPage);
      window.removeEventListener("drop", drop);
    };
  }, [onError]);
  const frame = usePresence(over, 200);
  if (!frame.mounted) return null;
  return (
    <div
      aria-hidden
      className={`${frame.leaving ? "cc-shade-out" : "cc-shade-in"} pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-3xl border-2 border-dashed border-[var(--peri)] bg-[var(--peri-tint)]/80`}
    >
      <span className="flex items-center gap-2 text-base font-medium text-stone-900">
        <PhotoStackIcon className="h-5 w-5" /> Drop to add photos
      </span>
    </div>
  );
}

/** What each section needs from the workspace. */
export interface WorkspaceActions {
  /** Change the project on screen now and save it shortly afterwards. */
  edit: (patch: Patch, apply: (draft: Project) => void) => void;
  /** Run a server action that returns the updated project. */
  run: (label: string, action: () => Promise<{ project: Project }>) => Promise<boolean>;
  /** Writes one draft (the story first, if there isn't one yet). True when it was written. */
  generate: (kind: DraftKind) => Promise<boolean>;
  /** Writes the social post and blog post, and the story they come from, in one go. */
  writePosts: () => Promise<void>;
  /** True while writePosts is working through its drafts. */
  writingPosts: boolean;
  setApproved: (kind: DraftKind, approved: boolean) => Promise<void>;
  busy: string | null;
  /** Which transcriber is active: "elevenlabs", "mock", or null while unknown. */
  transcription: string | null;
  /** Preferences learned for this project's creator (not retired). */
  preferences: Preference[];
  /** Reload preferences after feedback that may have taught something. */
  refreshLearning: () => Promise<void>;
  /** The creator's name, as it would show on a social post; null while loading. */
  creatorName: string | null;
  /** What the photographer's edits just taught, per draft, shown once after approving. */
  lessons: Partial<Record<DraftKind, Preference>>;
  /** Forgets a lesson just learned from edits. */
  undoLesson: (kind: DraftKind) => Promise<void>;
  /**
   * Before approving: true when he stopped you over a typo left in the
   * draft (once per draft); `approve` runs if you approve anyway.
   */
  holdApproval?: (kind: OutputKind, approve: () => void) => boolean;
}

const SAVE_DELAY_MS = 700;
/** How often the page checks for news from a running Lightroom session. */
const FOLLOW_MS = 10_000;
/** How long a heard command waits, so it can be undone. */
const UNDO_MS = 4000;

export function Workspace() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const [transcription, setTranscription] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const [creator, setCreator] = useState<Creator | null>(null);
  const [preferences, setPreferences] = useState<Preference[]>([]);
  /** Photos and notes (step 1): null until opened or closed, when it follows whether posts are written yet. */
  const [sheet, setSheetState] = useState<boolean | null>(null);
  /** Bumped when someone asks for Photos and notes, so the page scrolls to it. */
  const [materialFocus, setMaterialFocus] = useState(0);
  /** True while the photographer is typing in Photos and notes. */
  const [typingNotes, setTypingNotes] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const setSheet = useCallback((open: boolean) => {
    setSheetState(open);
    if (open) setMaterialFocus((n) => n + 1);
  }, []);
  /** The draft tab on screen; null until chosen, which shows the first draft waiting. */
  const [tab, setTab] = useState<OutputKind | null>(null);
  /** The log of what he suggested on this shoot. */
  const [logOpen, setLogOpen] = useState(false);
  /** The All done screen, once the last post is approved during this visit (with how long the review took). */
  const [finished, setFinished] = useState<{ id: string; tookMs: number | null } | null>(null);
  /** When this shoot was opened (again whenever the page moves to another shoot). */
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
  }, [id]);
  const suggestionCount = useSuggestionCount(id);
  /** A command that was heard, shown with a moment to undo before it acts. */
  const [heard, setHeardState] = useState<{ text: string; line: string; run: (() => Promise<void>) | null; key: number } | null>(null);
  const heardKey = useRef(0);
  /** Shown as a colour in the voice bar, not as text; the words go to screen readers. Clears itself. */
  const setHeard = useCallback((value: { text: string; line: string; run: (() => Promise<void>) | null } | null) => {
    heardKey.current += 1;
    setHeardState(value ? { ...value, key: heardKey.current } : null);
  }, []);
  const heardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Messages rise in and sink away; while one leaves, its last words stay on it.
  const errorBox = usePresence(error !== null, 280);
  const [shownError, setShownError] = useState(error);
  if (error !== null && error !== shownError) setShownError(error);
  // A signal without anything waiting fades after a moment.
  useEffect(() => {
    if (!heard || heard.run) return;
    // A "couldn't" shows its reason in the bar, so it stays long enough to read.
    const timer = setTimeout(() => setHeardState((h) => (h?.key === heard.key ? null : h)), toneOf(heard.line) === "miss" ? 5000 : 2600);
    return () => clearTimeout(timer);
  }, [heard]);
  const nameInput = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const loaded = project !== null;
  // A moment after opening, the screen is settled: from then on, changes animate.
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => root.current?.setAttribute("data-settled", ""), 1000);
    return () => clearTimeout(timer);
  }, [loaded]);
  const router = useRouter();
  // The week planner and client review wait until they work end to end (lib/readiness.ts).
  const planningOn = useFeature("planReminders");

  const pending = useRef<Patch | null>(null);
  /** The project as last saved or edited, for actions that run several steps in a row. */
  const latest = useRef<Project | null>(null);
  useEffect(() => {
    latest.current = project;
  }, [project]);
  const busyRef = useRef<string | null>(null);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void>>(Promise.resolve());

  // Match my editing app follows the editor this shoot came from; "Each shoot" colors him from its first photo.
  const shootSource = project?.sessions?.at(-1)?.source ?? (project?.sessions?.length ? "lightroom" : undefined);
  const coverId = project?.photos[0]?.id;
  useEffect(() => {
    if (!project) return;
    let off = false;
    setShootLook({ source: shootSource });
    if (coverId) {
      void photoSwatches(`/api/projects/${id}/photos/${coverId}?size=thumb`).then((colors) => {
        if (!off && colors[0]) setShootLook({ source: shootSource, color: colors[0] });
      });
    }
    return () => {
      off = true;
      setShootLook(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the shoot is known, and when its source or cover changes
  }, [id, !!project, shootSource, coverId]);

  useEffect(() => {
    let cancelled = false;
    api<{ project: Project }>(`/api/projects/${id}`)
      .then((result) => {
        if (!cancelled) setProject(result.project);
      })
      .catch((cause: Error) => {
        if (!cancelled) setLoadError(cause.message);
      });
    api<{ provider: string; transcription: string }>("/api/status")
      .then((result) => {
        if (cancelled) return;
        setProvider(result.provider);
        setTranscription(result.transcription);
      })
      .catch(() => undefined);
    api<{ creator: Creator; preferences: Preference[] }>(`/api/projects/${id}/learning`)
      .then((result) => {
        if (cancelled) return;
        setCreator(result.creator);
        setPreferences(result.preferences);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id]);

  const refreshLearning = useCallback(async () => {
    try {
      const result = await api<{ creator: Creator; preferences: Preference[] }>(`/api/projects/${id}/learning`);
      setPreferences(result.preferences);
    } catch {
      // Shown again on the next successful load.
    }
  }, [id]);

  /** Sends any waiting edits now. Resolves when they are saved or have failed. */
  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const patch = pending.current;
    pending.current = null;
    if (!patch) return inFlight.current;
    inFlight.current = inFlight.current.then(async () => {
      try {
        await api(`/api/projects/${id}`, jsonRequest("PATCH", patch));
        setSaveState(pending.current ? "saving" : "saved");
        if (!pending.current) squareSaved();
      } catch (cause) {
        setSaveState("failed");
        setError(`Your latest edit was not saved: ${(cause as Error).message}`);
      }
    });
    return inFlight.current;
  }, [id]);

  // While a Lightroom session is running, pick up what the plugin sends,
  // unless the photographer is in the middle of something here.
  const following = project ? activeSession(project) !== null : false;
  // The companion writing this export's posts on the server (lib/exportDrafts.ts): watch them arrive.
  const heWrites = project ? writingNow(project.autoDraft) : false;
  const watching = following || heWrites;
  useEffect(() => {
    if (!watching) return;
    let seen: string | null = null;
    const timer = setInterval(() => {
      if (pending.current || busyRef.current) return;
      // A check the page makes on its own: it does not keep the sign-in alive…
      api<{ project: Project }>(`/api/projects/${id}`, { headers: { [BACKGROUND_HEADER]: "1" } })
        .then((result) => {
          // …but news from Lightroom or Resolve means the photographer is editing there.
          if (seen !== null && seen !== result.project.updatedAt) reportActivity();
          seen = result.project.updatedAt;
          if (!pending.current && !busyRef.current) setProject(result.project);
        })
        .catch(() => undefined);
    }, FOLLOW_MS);
    return () => clearInterval(timer);
  }, [watching, id]);

  // Who is in photos from Lightroom or Resolve: filled in when new names arrive.
  // The server makes no AI call unless something changed, so this is cheap to repeat.
  const peopleKey = project
    ? JSON.stringify([
        project.photos.filter((p) => p.lrId && (!p.description.trim() || p.descriptionFrom)).map((p) => p.id),
        (project.sessions ?? []).map((s) => s.updatedAt),
        project.notes.length,
        project.details.length,
      ])
    : "";
  const hasEditorPhotos = !!project?.photos.some((p) => p.lrId);
  useEffect(() => {
    if (!hasEditorPhotos) return;
    const timer = setTimeout(() => {
      if (busyRef.current) return;
      api<{ project: Project }>(`/api/projects/${id}/people`, {
        ...jsonRequest("POST", { action: "fill" }),
        headers: { "Content-Type": "application/json", [BACKGROUND_HEADER]: "1" },
      })
        .then((result) => {
          if (!pending.current && !busyRef.current) setProject(result.project);
        })
        .catch(() => undefined);
    }, 1500);
    return () => clearTimeout(timer);
  }, [peopleKey, hasEditorPhotos, id]);

  // Facts in the notes (venue, date…) offered as one-tap details. Asked only
  // once the notes are put down (focus has left Photos and notes), not after
  // every pause in typing: each ask is an AI request and counts toward the daily limit.
  const notesKey = project && !typingNotes ? project.notes.map((n) => n.text.trim()).join("\n") : "";
  useEffect(() => {
    if (!notesKey) return;
    const timer = setTimeout(() => {
      // Never alongside the photographer's own request: only one AI request runs at a time.
      if (busyRef.current) return;
      api<{ project: Project }>(`/api/projects/${id}/suggest-details`, {
        method: "POST",
        headers: { [BACKGROUND_HEADER]: "1" },
      })
        .then((result) => {
          if (!pending.current && !busyRef.current) setProject(result.project);
        })
        .catch(() => undefined);
    }, 4000);
    return () => clearTimeout(timer);
  }, [notesKey, id]);

  // A heard command never acts after the page is left.
  useEffect(
    () => () => {
      if (heardTimer.current) clearTimeout(heardTimer.current);
    },
    [],
  );

  // Save waiting edits when the tab is hidden or the page is left.
  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
      void flush();
    };
  }, [flush]);

  const edit = useCallback<WorkspaceActions["edit"]>(
    (patch, apply) => {
      setProject((current) => {
        if (!current) return current;
        const next = structuredClone(current);
        apply(next);
        return next;
      });
      pending.current = mergePatch(pending.current, patch);
      setSaveState("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush],
  );

  const run = useCallback<WorkspaceActions["run"]>(
    async (label, action) => {
      setBusy(label);
      setError(null);
      // The companion thinks while a draft is written or revised, and nods when it's back.
      const writing = /^(generate|revise):/.test(label);
      if (writing) companionHold(`workspace:${label}`, "think");
      // A rewrite (yours or a tone he offered) develops in once it lands, like any change he made.
      const rewrite = label.match(/^revise:(\w+)$/);
      const landed = rewrite ? bornWatch(draftSpot(rewrite[1] as OutputKind)) : null;
      try {
        await flush();
        const result = await action();
        latest.current = result.project;
        setProject(result.project);
        if (writing) companionReact("nod");
        landed?.();
        return true;
      } catch (cause) {
        setError((cause as Error).message);
        return false;
      } finally {
        if (writing) companionHold(`workspace:${label}`, null);
        setBusy(null);
      }
    },
    [flush],
  );

  /** Writes one draft, asking first if it would replace edits or an approval. */
  const writeOne = useCallback(
    async (kind: DraftKind): Promise<boolean> => {
      const current = latest.current;
      if (!current) return false;
      const existing = current[kind];
      let force = false;
      if (existing && (isEdited(current, kind) || existing.approved)) {
        force = window.confirm(
          "Writing it again will replace this draft, including your edits and approval. Continue?",
        );
        if (!force) return false;
      }
      return run(`generate:${kind}`, async () => {
        const request = (withForce: boolean) =>
          api<{ project: Project }>(
            `/api/projects/${id}/generate`,
            jsonRequest("POST", { kind, force: withForce }),
          );
        try {
          return await request(force);
        } catch (cause) {
          // An edit saved between the check above and the request.
          if (cause instanceof ApiError && cause.code === "DRAFT_HAS_EDITS") {
            if (window.confirm(`${cause.message} Continue?`)) return request(true);
          }
          throw cause;
        }
      });
    },
    [id, run],
  );

  const generate = useCallback<WorkspaceActions["generate"]>(
    async (kind) => {
      // Drafts are written from the story, so write it first when there isn't one.
      if (kind !== "narrative" && !latest.current?.narrative?.text.trim()) {
        if (!(await writeOne("narrative"))) return false;
      }
      return writeOne(kind);
    },
    [writeOne],
  );

  const [writingPosts, setWritingPosts] = useState(false);
  const plan = usePlan();
  const writePosts = useCallback(async () => {
    setWritingPosts(true);
    try {
      // What was asked for when the shoot was made (New shoot), otherwise the social post and blog post.
      // Kinds the plan doesn't make (a shoot from the trial, now on Free) are left for the photographer to unlock.
      for (const kind of postsToWrite(latest.current)) {
        if (plan && !PLANS[plan.plan].outputs.includes(kind)) continue;
        const current = latest.current;
        if (!current || current[kind]) continue;
        if (kind !== "blog" && current.photos.length === 0) continue;
        if (!(await generate(kind))) return;
      }
    } finally {
      setWritingPosts(false);
    }
  }, [generate, plan]);

  // When a Lightroom or Resolve session has ended and there is something to
  // write from, the posts write themselves: no button to press. Once per visit.
  // Likewise straight after New shoot (it opens the shoot with ?write=1), once.
  const autoWrote = useRef(false);
  const [justMade, setJustMade] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("write") !== "1") return;
    // Read once on arrival: the address isn't known while rendering on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setJustMade(true);
    // Gone from the address, so a reload or a shared link doesn't write again.
    url.searchParams.delete("write");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
  // Your shoots links straight to one post (?post=carousel|blog|reel): open its tab, once.
  useEffect(() => {
    const url = new URL(window.location.href);
    const post = url.searchParams.get("post");
    if (post !== "carousel" && post !== "blog" && post !== "reel") return;
    // Read once on arrival: the address isn't known while rendering on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab(post);
    url.searchParams.delete("post");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
  const canAutoWrite =
    !!project &&
    !project.carousel &&
    !project.blog &&
    !project.reel &&
    project.photos.length > 0 &&
    hasMaterial(project) &&
    (justMade || (project.sessions ?? []).some((s) => s.endedAt)) &&
    !following &&
    // Already being written for you on the server: wait for those instead of writing them twice.
    !heWrites;
  useEffect(() => {
    if (!canAutoWrite || autoWrote.current || busy !== null || writingPosts) return;
    autoWrote.current = true;
    // Said out loud when talk back is on: the posts were written without being asked.
    void writePosts().then(() => {
      if (latest.current?.carousel || latest.current?.blog) setHeard({ text: "", line: "Your posts are ready.", run: null });
    });
  }, [canAutoWrite, busy, writingPosts, writePosts, setHeard]);

  const [lessons, setLessons] = useState<Partial<Record<DraftKind, Preference>>>({});

  const setApproved = useCallback<WorkspaceActions["setApproved"]>(
    async (kind, approved) => {
      const ok = await run(`approve:${kind}`, () =>
        api<{ project: Project }>(`/api/projects/${id}`, jsonRequest("PATCH", { [kind]: { approved } })),
      );
      setLessons((current) => ({ ...current, [kind]: undefined }));
      if (ok) window.dispatchEvent(new Event(SHOOTS_CHANGED));
      if (ok && approved) {
        // Everything approved: the pair rushes to center stage (Lively), or he celebrates in the bar.
        if (allApproved(latest.current)) {
          setFinished({ id, tookMs: Date.now() - openedAt.current });
          companionReact("joy", "stage");
        }
        else {
          companionReact("nod");
          // Sometimes a heart, when he has room.
          companionPet({ type: "approved" });
        }
      }
      if (!ok || !approved || kind === "narrative") return;
      // Approving never waits for this: what the edits teach arrives a moment later, if anything.
      void api<{ preference: Preference | null }>(`/api/projects/${id}/edit-lesson`, jsonRequest("POST", { kind }))
        .then((result) => {
          if (!result.preference) return;
          setLessons((current) => ({ ...current, [kind]: result.preference ?? undefined }));
          void refreshLearning();
        })
        .catch(() => undefined);
    },
    [id, run, refreshLearning],
  );

  const undoLesson = useCallback<WorkspaceActions["undoLesson"]>(
    async (kind) => {
      const lesson = lessons[kind];
      if (!lesson || !creator) return;
      setLessons((current) => ({ ...current, [kind]: undefined }));
      try {
        await api(`/api/creators/${creator.id}/preferences/${lesson.id}`, { method: "DELETE" });
      } catch (cause) {
        setError((cause as Error).message);
      }
      await refreshLearning();
    },
    [lessons, creator, refreshLearning],
  );

  // What he notices in the draft on screen, with a fix for each.
  const tipMarks = useDraftTips(project, tab ?? (project ? defaultTab(project) : "carousel"), edit, busy !== null, latest);
  // What is in each photo, for the companion to react to.
  useSeenTags(project);
  // Tones he thinks could suit the draft on screen (lib/tones).
  useToneTips(project, tab ?? (project ? defaultTab(project) : "carousel"), { run, busy });

  if (loadError) {
    return (
      <div className="space-y-4">
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {loadError}
        </p>
        <Link href="/" transitionTypes={BACK} className="text-sm font-medium text-stone-700 underline">
          Back to shoots
        </Link>
      </div>
    );
  }
  if (!project) return <Hint>Loading…</Hint>;
  const showDone = finished?.id === project.id && allApproved(project);

  const actions: WorkspaceActions = {
    edit,
    run,
    generate,
    writePosts,
    writingPosts: writingPosts || heWrites,
    setApproved,
    busy,
    transcription,
    preferences,
    refreshLearning,
    creatorName: creator?.name ?? null,
    lessons,
    undoLesson,
    holdApproval: (kind, approve) => holdApproval(project, kind, edit, approve, latest),
  };

  const clearHeard = () => {
    if (heardTimer.current) clearTimeout(heardTimer.current);
    heardTimer.current = null;
    setHeard(null);
  };

  /** Turns "yes to the writing, no to the photos" into the same actions as the buttons. */
  const handleCommand = (text: string) => {
    clearHeard();
    // "That's Priya": names the photo selected in Lightroom right now.
    const name = parseNaming(text);
    if (name && following) {
      setHeard({ text, line: `Naming the photo you're on: ${name}…`, run: null });
      void api<{ project: Project; photoName: string }>(`/api/projects/${id}/people`, jsonRequest("POST", { action: "name", name }))
        .then((result) => {
          if (!pending.current && !busyRef.current) setProject(result.project);
          setHeard({ text, line: `Got it: ${name}${result.photoName ? `, on ${result.photoName}` : ""}.`, run: null });
        })
        .catch((cause) => setHeard({ text, line: (cause as Error).message, run: null }));
      return;
    }
    const action = parseAction(text, "shoot");
    if (action) return runAction(action, text);
    const command = parseCommand(text);
    // Just a button's full name ("Photos and notes", "Edit the caption"): press it,
    // unless it was a plain yes or no ("looks good"), which keeps its moment to undo.
    const plainAnswer = !!command && !command.reason && !!(command.all || command.writing || command.photos || command.show || command.rewrite);
    if (!plainAnswer) {
      const pressed = pressButton(text, document, "whole");
      if (pressed.ok) return setHeard({ text, line: `Pressed ${pressed.label}.`, run: null });
    }
    if (!command) {
      // Not a shoot command: the app-wide ones (go to a page, scroll, buttons) get a try.
      return false;
    }
    const target =
      command.target ?? tab ?? defaultTab(project);
    if (target !== "narrative") setTab(target);
    const hasPhotos = verdicts(project, target).photos !== null;
    const line = describeCommand(command, target, hasPhotos);
    if (command.show) return setHeard({ text, line, run: null });
    if (!project[target]) {
      return setHeard({ text, line: target === "narrative" ? "Write the story first." : "That draft isn't written yet.", run: null });
    }
    if (command.all === "no" && hasPhotos) {
      return setHeard({ text, line: "What isn't right: the writing or the photos? Say “no to the writing” or “no to the photos”.", run: null });
    }
    if (!command.rewrite && hasPhotos === false && command.photos && !command.writing && !command.all) {
      return setHeard({ text, line, run: null });
    }
    const decision: Decision =
      command.all === "yes"
        ? { writing: "yes", photos: "yes" }
        : command.all === "no"
          ? { writing: "no", reason: command.reason }
          : { writing: command.writing, photos: command.photos, reason: command.reason };
    const run = command.rewrite
      ? async () => {
          await generate(target);
        }
      : async () => {
          await decide(project, actions, target, decision);
        };
    setHeard({ text, line, run });
    heardTimer.current = setTimeout(() => {
      heardTimer.current = null;
      setHeard(null);
      void run();
    }, UNDO_MS);
  };

  /** The rest of the app by voice: write, check details, edit words, post, copy, undo, feedback. */
  function runAction(action: Action, text: string) {
    if (!project) return;
    const say = (line: string) => setHeard({ text, line, run: null });
    const kind: DraftKind = tab ?? defaultTab(project);
    const draft = project[kind];
    switch (action.type) {
      case "new":
      case "open":
        return say("Go back to your shoots to start or open another one.");
      case "write-one": {
        const target = action.kind as DraftKind;
        if (project[target]) return say(`Already written. Say “write it again”.`);
        if (target !== "narrative") setTab(target);
        say("Writing…");
        const noun = { carousel: "social post", blog: "blog post", reel: "reel script", narrative: "story" }[target];
        return void generate(target).then((ok) => {
          if (ok) say(`Your ${noun} is ready.`);
        });
      }
      case "add-photos": {
        // Browsers open the file picker only just after a tap or click, so a
        // command said soon after tapping the mic works; otherwise one click is needed.
        const pressed = pressButton("Add photos");
        if (!pressed.ok) {
          setSheet(true);
          return say("Opening Photos and notes…");
        }
        return say("Choose your photos…");
      }
      case "scroll":
        scrollPage(action.to);
        return say("Scrolled.");
      case "close":
        closeTop();
        return say("Closed.");
      case "back":
        say("Going back to your shoots…");
        return router.push("/", { transitionTypes: BACK });
      case "type":
        return say(typeInto(action.text) ? "Typed." : "Click a box first, then say “type …”.");
      case "note": {
        const notes = [...project.notes.filter((n) => n.text.trim()), { id: crypto.randomUUID(), text: action.text, source: "manual" as const }];
        edit({ notes: notes.map(({ id: n, text: t }) => ({ id: n, text: t })) }, (p) => {
          p.notes = notes;
        });
        return say("Note added.");
      }
      case "press": {
        const pressed = pressButton(action.label);
        if (pressed.ok) return say(`Pressed ${pressed.label}.`);
        return say(pressed.reason === "danger" ? "Delete and remove need a tap." : `No “${action.label}” button here.`);
      }
      case "write":
        if (project.carousel || project.blog) return say("Already written. Say “write it again”.");
        say("Writing your posts…");
        return void writePosts().then(() => {
          if (latest.current?.carousel || latest.current?.blog) say("Your posts are ready.");
        });
      case "confirm":
      case "dismiss": {
        const flags = findUnconfirmedInProject(project, checkTextOf(project, kind));
        const wanted = action.phrase?.toLowerCase() ?? null;
        const hits = flags.filter(
          (f) => wanted === null || f.phrase.toLowerCase().includes(wanted) || wanted.includes(f.phrase.toLowerCase()),
        );
        if (hits.length === 0) return say(flags.length ? `I couldn't find “${action.phrase}” to check.` : "There's nothing to check here.");
        if (action.type === "confirm") {
          const details = [
            ...project.details,
            ...hits.map((f) => ({ id: crypto.randomUUID(), label: "Confirmed in review", value: f.phrase, source: "manual" as const })),
          ];
          edit({ details: details.map(({ id: d, label, value }) => ({ id: d, label, value })) }, (p) => {
            p.details = details;
          });
          return say(`Confirmed: ${hits.map((f) => f.phrase).join(", ")}.`);
        }
        const ignoredFlags = [...(project.ignoredFlags ?? []), ...hits.map((f) => f.phrase)];
        edit({ ignoredFlags }, (p) => {
          p.ignoredFlags = ignoredFlags;
        });
        return say(`Got it, not a fact: ${hits.map((f) => f.phrase).join(", ")}.`);
      }
      case "add-suggestions": {
        const list = project.suggestedDetails ?? [];
        if (list.length === 0) return say("There are no details from your notes waiting.");
        const details = [...project.details, ...list.map((d) => ({ id: crypto.randomUUID(), label: d.label, value: d.value, source: "conversation" as const }))];
        edit({ details: details.map(({ id: d, label, value }) => ({ id: d, label, value })), suggestedDetails: [] }, (p) => {
          p.details = details;
          p.suggestedDetails = [];
        });
        return say(`Added: ${list.map((d) => `${d.label} ${d.value}`).join(", ")}.`);
      }
      case "replace": {
        if (!draft) return say("That draft isn't written yet.");
        const changed = replaceInDraft(project, kind, action.from, action.to);
        if (!changed) return say(`I couldn't find “${action.from}” in the ${kind === "carousel" ? "post" : kind}.`);
        edit(changed.patch, changed.apply);
        bornSoon(draftSpot(kind));
        return say(`Changed “${action.from}” to “${action.to}”.`);
      }
      case "qr":
        if (!project.carousel?.approved && !project.reel?.approved) return say("Approve the post first: say “looks good”.");
        // All done shows the code for the phone; until everything is approved, it's under the post.
        if (allApproved(project)) {
          setFinished({ id: project.id, tookMs: null });
          return say("Here's the code. Point your phone's camera at it.");
        }
        setTab(project.carousel?.approved ? "carousel" : "reel");
        return say("Tap Post under the post, and I'll show the code for your phone.");
      case "copy": {
        if (!draft) return say("That draft isn't written yet.");
        const words = kind === "carousel" ? carouselToText(project) : kind === "blog" ? blogToMarkdown(project) : reelToText(project);
        return void navigator.clipboard
          .writeText(words)
          .then(() => say("Copied."))
          .catch(() => say("I couldn't copy without a tap here. Tap Copy instead."));
      }
      case "undo":
        if (draft?.approved) {
          say("Approval undone.");
          return void setApproved(kind, false);
        }
        return say("There's nothing to undo.");
      case "feedback":
        say("Sending your feedback…");
        return void api("/api/feedback", jsonRequest("POST", { message: action.text, page: window.location.pathname }))
          .then(() => say("Sent. Thank you."))
          .catch((cause) => say((cause as Error).message));
    }
  }

  /** Runs once the photographer confirms in the dialog. An error stays in the dialog. */
  async function deleteShoot() {
    if (!project) return;
    await api(`/api/projects/${project.id}`, { method: "DELETE" });
    window.dispatchEvent(new Event(SHOOTS_CHANGED));
    router.push("/", { transitionTypes: BACK });
  }

  // Step 1 is open until the posts are written, then folded to one line, unless they open or close it.
  const hasPosts = !!(project.carousel || project.blog || project.reel);
  const sheetOpen = sheet ?? !hasPosts;

  return (
    <div ref={root} className="cc-loaded grid gap-4">
      {showDone ? (
        <AllDone project={project} tookMs={finished.tookMs} onSeePosts={() => setFinished(null)} week={planningOn} />
      ) : (
        <>
        {/* The name, with the ··· menu beside it; the drafts' tabs go under it, the full width on a phone. */}
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            {/* The name below is a text box you can edit, so the page's heading is kept for screen readers. */}
            <h1 className="sr-only">{project.name}</h1>
            <label className="block">
              <span className="sr-only">Shoot name</span>
              <ShootNameField
                fieldRef={nameInput}
                className="cc-h !mb-1 w-full rounded-[10px] border border-transparent bg-transparent hover:border-stone-200 focus:border-stone-900 focus:outline-none"
                value={project.name}
                onChange={(name) => {
                  if (name.trim()) {
                    edit({ name }, (draft) => {
                      draft.name = name;
                    });
                  } else {
                    setProject({ ...project, name });
                  }
                }}
              />
            </label>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-[7px]">
                <SourceBadge source={sourceOf(project)} />
                <span className="cc-mono">
                  {sourceOf(project) === "upload" ? "Uploaded" : "Exported"} {agoLabel(project.sessions?.at(-1)?.updatedAt ?? project.createdAt)} ·{" "}
                  {project.photos.length} {project.photos.length === 1 ? "photo" : "photos"}
                </span>
              </span>
              {suggestionCount > 0 && (
                <button type="button" className="cc-mono !text-violet-700 underline underline-offset-2" onClick={() => setLogOpen(true)}>
                  Suggestions ({suggestionCount})
                </button>
              )}
              <span
                key={saveState}
                aria-live="polite"
                className={`cc-appear-now ${saveState === "failed" ? "text-sm font-medium text-red-700" : "cc-mono"}`}
              >
                {saveState === "saving" && "Saving…"}
                {saveState === "failed" && "Not saved"}
              </span>
              {creator && (creator.fictional || creator.id !== "studio") && (
                <span className="cc-rise text-xs text-stone-500">
                  {creator.name}
                  {creator.fictional ? " (fictional)" : ""}
                </span>
              )}
            </div>
          </div>
          {/* Delete is rare and can't be undone: it waits in this menu instead of sitting under the name. */}
          {/* Computers: Photos and notes beside the name. Phones: it's in the ··· menu, with the story and Delete. */}
          {hasPosts && (
            <Button className="shrink-0 self-start max-[760px]:!hidden" aria-expanded={sheetOpen} onClick={() => setSheet(!sheetOpen)}>
              Photos and notes
            </Button>
          )}
          <span data-guide="delete-shoot" className="shrink-0 self-start">
            <Menu
              label={`More for ${project.name}`}
              items={[
                ...(hasPosts
                  ? [
                      { label: "Photos and notes", icon: <PhotoStackIcon />, onSelect: () => setSheet(true) },
                      ...(project.narrative ? [{ label: "The story behind these posts", icon: <StoryIcon />, onSelect: () => dispatchEvent(new Event(OPEN_STORY_EVENT)) }] : []),
                    ]
                  : []),
                { label: "Delete shoot", icon: <DeleteIcon />, danger: true, separated: hasPosts, onSelect: () => setConfirmDelete(true) },
              ]}
            />
          </span>
        </header>
        {(project.carousel || project.blog || project.reel) && (
          <DraftProgress project={project} active={tab ?? defaultTab(project)} onChoose={setTab} />
        )}
        {provider === "mock" && (
          <p className="cc-rise cc-hint m-0">
            <strong>Demo mode.</strong> No AI key is configured, so drafts come from a built-in placeholder writer that
            only rearranges what you typed. Add <code>ANTHROPIC_API_KEY</code> to <code>.env.local</code> and restart for
            real drafts.
          </p>
        )}

        {errorBox.mounted && shownError && (
          <div
            role="alert"
            className={`${errorBox.leaving ? "cc-sink" : "cc-rise"} flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900`}
          >
            <span>{shownError}</span>
            <button type="button" className="shrink-0 font-medium underline" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        )}

        <LightroomBanner project={project} />

        <ShootMaterial
          quiet={hasPosts}
          open={sheetOpen}
          onOpenChange={(open) => setSheetState(open)}
          onTypingChange={setTypingNotes}
          focusKey={materialFocus}
          project={project}
          actions={actions}
          onError={setError}
        />
        <SuggestedDetails project={project} actions={actions} />
        {hasPosts ? (
          <TipMarksContext value={tipMarks}>
            <CompanionTipCard source={warnTipSource(project.id)} />
            <CompanionTipCard source={draftTipSource(project.id)} />
            <CompanionTipCard source={toneTipSource(project.id)} />
            <SuggestionsLog open={logOpen} onClose={() => setLogOpen(false)} project={project} edit={edit} latest={latest} onShow={setTab} busy={busy !== null} />
            <DraftTabs project={project} actions={actions} chosen={tab} onChoose={setTab} onDone={() => router.push("/#waiting", { transitionTypes: BACK })}
              after={<MoreForShoot project={project} actions={actions} week={mayPost(project) && planningOn} />}
            />
            <StoryCard project={project} actions={actions} />
          </TipMarksContext>
        ) : (
          <StartCard project={project} actions={actions} onOpenSheet={() => setSheet(true)} />
        )}
        <ExportBar project={project} actions={actions} />
        </>
      )}

      <PhotoDrop project={project} actions={actions} onError={setError} />
      <VoiceCommands
        projectId={project.id}
        provider={transcription}
        placeholder="Say or type: looks good, or any button's name"
        disabled={busy !== null}
        onCommand={(text) => handleCommand(text) !== false}
        signal={
          heard
            ? {
                key: heard.key,
                tone: heard.run ? "pending" : toneOf(heard.line),
                label: heard.line,
                pendingMs: UNDO_MS,
                onUndo: heard.run ? clearHeard : undefined,
                onDismiss: clearHeard,
              }
            : null
        }
      />

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete “${project.name || "this shoot"}”?`}
        confirmLabel="Delete shoot"
        busyLabel="Deleting…"
        cancelLabel="Keep it"
        onConfirm={deleteShoot}
        onClose={() => setConfirmDelete(false)}
      >
        <p className="m-0">
          Its photos, posts and notes go away for good, along with anything I learned from this shoot. Any client review link for it stops
          working. You can&apos;t undo this.
        </p>
      </ConfirmDialog>
    </div>
  );
}

/**
 * Whether Lightroom (or a Resolve timeline) is connected to this shoot, in one
 * line. No counts: the photographer only needs to know it is connected, and
 * what to do if it isn't. A session that was stopped shows nothing.
 */
function LightroomBanner({ project }: { project: Project }) {
  const session = activeSession(project) ?? project.sessions?.at(-1) ?? null;
  const state = sessionState(project);
  if (!session || !state) return null;
  const resolve = session.source === "resolve";
  if (state === "ended" && !resolve) return null;
  const connected = state === "following";
  const title = resolve ? "Added from DaVinci Resolve" : connected ? "Connected to Lightroom" : "Lightroom isn't connected right now";
  const detail = resolve
    ? session.timeline
      ? `From your timeline “${session.timeline}”.`
      : null
    : connected
      ? "Photos you pick in Lightroom (press P) appear here."
      : "In Lightroom, choose File > Plug-in Extras > Creative Companion > Start session to reconnect.";
  return (
    <section
      className="cc-panel flex items-center gap-3 rounded-[18px] p-3 sm:p-4"
      aria-label={resolve ? "DaVinci Resolve" : "Lightroom"}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${
          connected ? "bg-violet-50 text-violet-700" : "bg-stone-100 text-stone-600"
        }`}
      >
        {resolve ? (
          <TimelineIcon className="h-[18px] w-[18px]" />
        ) : (
          <FollowIcon className={`h-[18px] w-[18px] ${connected ? "cc-drift" : ""}`} />
        )}
      </span>
      <div className="min-w-0 text-sm" role="status">
        <p className="truncate font-medium text-stone-900">{title}</p>
        {detail && <p className="text-stone-600">{detail}</p>}
      </div>
    </section>
  );
}

/** Where the shoot came from: the editing app of its latest session, or uploaded in the browser. */
function sourceOf(project: Project): "lightroom" | "resolve" | "upload" {
  const last = project.sessions?.at(-1);
  return last ? (last.source ?? "lightroom") : "upload";
}

/** "just now", "12 min ago", "3 hours ago", "on Dec 2". */
function agoLabel(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} ${Math.round(minutes / 60) === 1 ? "hour" : "hours"} ago`;
  return `on ${new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

/**
 * After the post itself, the shoot's two extras as one short list, each
 * opening in place: Plan a week of posts (WeekPlanner, once planning works
 * end to end and the shoot may be posted) and Send to your client
 * (ReviewLinkPanel, once review links are ready). Folded, so the post and
 * its Approve stay the first thing on the page.
 */
function MoreForShoot({ project, actions, week }: { project: Project; actions: WorkspaceActions; week: boolean }) {
  const reviewReady = useFeature("reviewLinks");
  const [open, setOpen] = useState<"week" | "client" | null>(null);
  // "Plan my week" on All done: open the planner and bring it into view.
  useEffect(() => {
    if (!week) return;
    const onOpen = () => {
      setOpen("week");
      window.setTimeout(() => document.getElementById("more-for-shoot")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" }), 50);
    };
    window.addEventListener(OPEN_WEEK_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_WEEK_EVENT, onOpen);
  }, [week]);
  if (!week && !reviewReady) return null;
  const row = (id: "week" | "client", icon: ReactNode, title: string, hint: string) => (
    <button type="button" className="cc-you-row" aria-expanded={open === id} aria-controls={`more-${id}`} onClick={() => setOpen(open === id ? null : id)}>
      <span className="cc-you-ico" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block">{title}</span>
        <span className="block fs-13 font-normal text-[var(--ink-muted)] min-[900px]:hidden">{hint}</span>
      </span>
      <ChevronRightIcon className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${open === id ? "rotate-90" : ""}`} />
    </button>
  );
  return (
    <section aria-labelledby="more-for-shoot" className="mt-2 grid gap-2.5">
      <h2 id="more-for-shoot" className="cc-q-title !text-lg">
        Once it&apos;s approved
      </h2>
      <ul className="cc-panel cc-you-list">
        {week && (
          <li>
            {row("week", <CalendarIcon />, "Plan a week of posts", "A different photo each day, at good times")}
            <Collapsible open={open === "week"}>
              <div id="more-week" className="px-3 pb-3">
                <WeekPlanner project={project} actions={actions} />
              </div>
            </Collapsible>
          </li>
        )}
        {reviewReady && (
          <li>
            {row("client", <SendIcon />, "Send to your client", "They approve or ask for changes, no account needed")}
            <Collapsible open={open === "client"}>
              <div id="more-client" className="px-3 pb-3">
                <ReviewLinkPanel project={project} actions={actions} />
              </div>
            </Collapsible>
          </li>
        )}
      </ul>
    </section>
  );
}
