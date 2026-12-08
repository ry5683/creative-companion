import { AppError, badRequest } from "./errors";
import { getProvider, type AIProvider } from "./ai/provider";
import { activeProfile, buildVoiceSection } from "./brandVoice";
import { buildExamplesSection, examplesFor } from "./examples";
import { activeMarks, listComponents, splitParagraphs, splitSections, type DraftComponent } from "./components";
import { whoseAccountSection } from "./clientVoices";
import { creatorOf } from "./creators";
import { applicablePreferences, buildLearningSection, buildSaidSection, getLearning, localInstructions, logEvent } from "./learning";
import { SYSTEM_PROMPT, buildContext, buildLabels } from "./prompts";
import { reelContent } from "./drafts";
import { loadImages, parseJson, readCover, readPhotoLabels, readShots, writingRulesFor } from "./service";
import { getProject, updateProject } from "./store";
import type { CarouselSlide, DraftKind, Project } from "./types";
import { recordAppEvent } from "./analytics";

/**
 * Revises only the parts of a draft the creator rejected. Approved parts
 * are never sent back for rewriting and are copied into the new version by
 * this code, not by the model, so they survive word for word.
 */

export interface RevisionPlan {
  targets: DraftComponent[];
  kept: DraftComponent[];
  notes: Map<string, string>;
  /**
   * Only the words change (a tone): photos, their order and beat timing stay
   * exactly as they are, and slides and beats are rewritten in place.
   */
  wordsOnly?: boolean;
}

export function planRevision(project: Project, kind: DraftKind, wordsOnly = false): RevisionPlan {
  const parts = listComponents(project, kind);
  const marks = activeMarks(project, kind);
  // Words only (a tone): the blog's photos are never a target, so a "no" to them alone doesn't stop the rewrite.
  const rejected = parts.filter((p) => marks[p.id]?.verdict === "rejected" && !(wordsOnly && p.id === "photos"));
  const { draft: draftInstructions } = localInstructions(project, kind);
  // With instructions but nothing rejected, revise every part not approved.
  const targets = (
    rejected.length > 0 ? rejected : draftInstructions.length > 0 ? parts.filter((p) => marks[p.id]?.verdict !== "approved") : []
  ).filter((p) => !wordsOnly || p.id !== "photos");
  const ids = new Set(targets.map((t) => t.id));
  return {
    targets,
    kept: parts.filter((p) => !ids.has(p.id)),
    notes: new Map(rejected.map((p) => [p.id, marks[p.id].note])),
    ...(wordsOnly ? { wordsOnly: true } : {}),
  };
}

export function buildRevisionPrompt(project: Project, kind: DraftKind, plan: RevisionPlan, style: string): string {
  const marks = activeMarks(project, kind);
  const targetIds = new Set(plan.targets.map((t) => t.id));
  const parts = listComponents(project, kind).map((part) => {
    let tag: string;
    if (targetIds.has(part.id)) {
      const note = plan.notes.get(part.id);
      tag = `REVISE. ${note ? `The creator said: "${note}"` : "The creator said no without giving a reason."}`;
    } else {
      tag = marks[part.id]?.verdict === "approved" ? "KEEP (approved by the creator)" : "KEEP";
    }
    return `[${part.id}] ${part.label}: ${tag}\n${part.text}`;
  });
  const narrative =
    kind === "narrative" ? "" : `APPROVED NARRATIVE (approved by the photographer)\n${project.narrative?.text ?? ""}\n\n`;
  const slideCount = project.carousel?.slides.length ?? 0;
  const shotCount = project.reel?.shots.length ?? 0;
  const slideFormat = (plan.wordsOnly ? [
    targetIds.has("slides")
      ? `"slides" is a list of exactly ${slideCount} entries, one per current slide in the same order: {"caption":"at most 20 words"}. Keep every photo where it is; rewrite only the captions.`
      : "",
    targetIds.has("shots")
      ? `"shots" is a list of exactly ${shotCount} entries, one per current beat in the same order: {"text":"on-screen text or empty","voiceover":"or empty","sound":"a short sound cue or empty"}. Keep every photo, beat length, role and camera move as they are; rewrite only the words.`
      : "",
  ] : [
    targetIds.has("slides")
      ? `"slides" is a list of {"photo":"P1","caption":"at most 20 words"} using between ${Math.min(5, project.photos.length)} and ${Math.min(8, project.photos.length)} of the photos. Choose photos again from the attached images: a different set or order, not the same one.`
      : "",
    targetIds.has("shots")
      ? `"shots" is a list of {"photo":"P1","seconds":2.5,"role":"hook|setup|story|build|twist|payoff|cta|loop","text":"on-screen text or empty","voiceover":"or empty","camera":"punch|push|pull|panRight|panLeft|drift","sound":"a short sound cue or empty"} with 4 to 10 beats (a photo may be used for more than one beat), 12 to 30 seconds in all. Choose photos again from the attached images: a different set or order, not the same one.`
      : "",
    targetIds.has("cover")
      ? `"cover" is {"photo":"P1","text":"the words on the cover, at most 8 words, or empty"}: the photo people see on the profile grid, and the words on it. Choose from the attached images.`
      : "",
    targetIds.has("photos")
      ? `"photos" is a list of ${Math.min(3, project.photos.length)} to ${Math.min(6, project.photos.length)} photo labels to show with the post, in order. Choose again from the attached images: a different set or order, not the same one.`
      : "",
  ])
    .filter(Boolean)
    .join("\n");
  const example = plan.targets
    .map((t) =>
      plan.wordsOnly && t.id === "slides"
        ? `"slides":[{"caption":"..."}]`
        : plan.wordsOnly && t.id === "shots"
          ? `"shots":[{"text":"","voiceover":"","sound":""}]`
          : t.id === "slides"
        ? `"slides":[{"photo":"P1","caption":"..."}]`
        : t.id === "shots"
          ? `"shots":[{"photo":"P1","seconds":2.5,"role":"hook","text":"","voiceover":"","camera":"punch","sound":""}]`
          : t.id === "photos"
            ? `"photos":["P1"]`
            : t.id === "cover"
              ? `"cover":{"photo":"P1","text":"..."}`
              : `"${t.id}":"..."`,
    )
    .join(",");
  return `${buildContext(project)}

${narrative}CURRENT DRAFT (version ${project[kind]?.version ?? 1}, in parts)
${parts.join("\n\n")}

TASK
Rewrite only the parts marked REVISE: ${plan.targets.map((t) => t.id).join(", ")}.
- Each revised part replaces that part alone, so it must read naturally between the parts around it.
- Do not change, repeat or summarise KEEP parts.
- Where the creator gave a reason, act on it. Where they gave none, write a genuinely different version that still follows every rule; do not guess at a reason.
- A blog section keeps its "## " heading line unless that heading is what needs to change.
${slideFormat}

${style ? `${style}\n\n` : ""}FORMAT
{"revisions":{${example}}}`;
}

function readSlides(project: Project, value: unknown): CarouselSlide[] | null {
  if (!Array.isArray(value)) return null;
  const labels = buildLabels(project);
  const slides = value
    .map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      const label = typeof entry.photo === "string" ? entry.photo : "";
      const caption = typeof entry.caption === "string" ? entry.caption.trim().slice(0, 600) : "";
      return { photoId: labels.photos.get(label) ?? null, caption };
    })
    .filter((s) => s.caption)
    .slice(0, 12);
  return slides.length ? slides : null;
}

/** New captions on the same slides, by position; a missing one keeps its old caption. */
function captionsInPlace(slides: CarouselSlide[], value: unknown): CarouselSlide[] | null {
  if (!Array.isArray(value)) return null;
  let fresh = 0;
  const next = slides.map((slide, i) => {
    const entry = (value[i] ?? {}) as Record<string, unknown>;
    const caption = typeof entry.caption === "string" ? entry.caption.trim().slice(0, 600) : "";
    if (caption && caption !== slide.caption) fresh++;
    return { ...slide, caption: caption || slide.caption };
  });
  // Nothing usable came back: not a revision.
  return fresh ? next : null;
}

/** Builds the next version: revised parts from the model, everything else unchanged. */
export function applyRevisions(project: Project, kind: DraftKind, plan: RevisionPlan, raw: string): Project {
  const parsed = parseJson(raw);
  const revisions = (parsed.revisions ?? {}) as Record<string, unknown>;
  const next = structuredClone(project);
  const targetIds = new Set(plan.targets.map((t) => t.id));
  const revised = (id: string, old: string): string => {
    const value = revisions[id];
    return targetIds.has(id) && typeof value === "string" && value.trim() ? value.trim() : old;
  };
  let changed = 0;
  const count = (a: string, b: string) => {
    if (a !== b) changed += 1;
  };

  if (kind === "narrative" && next.narrative) {
    const old = splitParagraphs(next.narrative.text);
    const basis = new Map(next.narrative.generated.paragraphs.map((p) => [p.text, p.basis]));
    const paragraphs = old.map((text, i) => {
      const value = revised(`p${i + 1}`, text);
      count(text, value);
      return { text: value, basis: value === text ? (basis.get(text) ?? []) : [] };
    });
    const joined = paragraphs.map((p) => p.text).join("\n\n");
    next.narrative.text = joined;
    next.narrative.generated = { text: joined, paragraphs };
  } else if (kind === "blog" && next.blog) {
    const title = revised("title", next.blog.title);
    count(next.blog.title, title);
    const body = splitSections(next.blog.body)
      .map((section, i) => {
        const value = revised(`s${i + 1}`, section);
        count(section, value);
        return value;
      })
      .join("\n\n");
    next.blog.title = title;
    next.blog.body = body;
    if (targetIds.has("photos")) {
      const photoIds = readPhotoLabels(project, revisions.photos, 6);
      if (photoIds.length) {
        next.blog.photoIds = photoIds;
        changed += 1;
      }
    }
    next.blog.generated = { title, body, ...(next.blog.photoIds ? { photoIds: [...next.blog.photoIds] } : {}) };
  } else if (kind === "reel" && next.reel) {
    const r = next.reel;
    for (const field of ["hook", "caption", "music"] as const) {
      const value = revised(field, r[field]);
      count(r[field], value);
      r[field] = value;
    }
    if (targetIds.has("shots") && plan.wordsOnly) {
      if (Array.isArray(revisions.shots)) {
        const words = revisions.shots as Record<string, unknown>[];
        const text = (v: unknown, old: string) => (typeof v === "string" ? v.trim().slice(0, 300) : old);
        const shots = r.shots.map((shot, i) => {
          const w = words[i] ?? {};
          return { ...shot, text: text(w.text, shot.text), voiceover: text(w.voiceover, shot.voiceover ?? ""), sound: text(w.sound, shot.sound ?? "") };
        });
        // Counts only if some beat's words actually changed.
        if (shots.some((s, i) => s.text !== r.shots[i].text || s.voiceover !== r.shots[i].voiceover || (s.sound ?? "") !== (r.shots[i].sound ?? ""))) {
          r.shots = shots;
          changed += 1;
        }
      }
    } else if (targetIds.has("shots")) {
      const shots = readShots(project, revisions.shots);
      if (shots.length) {
        r.shots = shots;
        changed += 1;
      }
    }
    if (targetIds.has("cover")) {
      const value = revisions.cover;
      const entry = (typeof value === "object" && value !== null ? value : { text: value }) as Record<string, unknown>;
      const next = readCover(project, entry.photo, entry.text);
      if (next.cover !== undefined || next.coverPhotoId !== undefined) {
        const before = JSON.stringify([r.cover, r.coverPhotoId]);
        if (next.coverPhotoId) r.coverPhotoId = next.coverPhotoId;
        if (typeof entry.text === "string") {
          if (next.cover) r.cover = next.cover;
          else delete r.cover;
        }
        if (before !== JSON.stringify([r.cover, r.coverPhotoId])) changed += 1;
      }
    }
    r.generated = reelContent(r);
  } else if (kind === "carousel" && next.carousel) {
    const c = next.carousel;
    const concept = revised("concept", c.concept);
    const postCaption = revised("postCaption", c.postCaption);
    count(c.concept, concept);
    count(c.postCaption, postCaption);
    const slides = !targetIds.has("slides")
      ? null
      : plan.wordsOnly
        ? captionsInPlace(c.slides, revisions.slides)
        : readSlides(project, revisions.slides);
    if (slides) changed += 1;
    c.concept = concept;
    c.postCaption = postCaption;
    if (slides) c.slides = slides;
    c.generated = { concept: c.concept, slides: structuredClone(c.slides), postCaption: c.postCaption };
  }
  if (changed === 0) {
    throw new AppError(502, "AI_UNREADABLE", "The AI did not return any revised parts. Try again.");
  }
  return next;
}

export async function reviseDraft(
  projectId: string,
  kind: DraftKind,
  options: { provider?: AIProvider; wordsOnly?: boolean } = {},
): Promise<Project> {
  const project = await getProject(projectId);
  const draft = project[kind];
  if (!draft) throw badRequest("Generate this draft first.");
  const plan = planRevision(project, kind, options.wordsOnly);
  if (plan.targets.length === 0) {
    throw badRequest("Mark the parts that should change, or say what should change, first.", "NOTHING_TO_REVISE");
  }
  const creatorId = creatorOf(project);
  const voice = await activeProfile(creatorId);
  const learning = await getLearning(creatorId);
  const preferences = applicablePreferences(learning, project, kind);
  const examples = buildExamplesSection(await examplesFor(project, kind));
  const style = [await whoseAccountSection(creatorId), voice ? buildVoiceSection(voice, kind) : "", examples, buildSaidSection(learning), buildLearningSection(preferences, localInstructions(project, kind)), await writingRulesFor(project, kind)]
    .filter(Boolean)
    .join("\n\n");
  const provider = options.provider ?? (await getProvider());
  const raw = await provider.complete({
    kind,
    system: SYSTEM_PROMPT,
    user: buildRevisionPrompt(project, kind, plan, style),
    // The blog's writing is revised from the story alone; its photos need the images.
    images: kind === "blog" && !plan.targets.some((t) => t.id === "photos") ? [] : await loadImages(project),
    project,
    narrative: project.narrative?.text,
    revise: plan.targets.map((t) => t.id),
  });
  const next = applyRevisions(project, kind, plan, raw);

  const saved = await updateProject(projectId, (current) => {
    const target = current[kind];
    if (!target || (target.version ?? 1) !== (draft.version ?? 1)) {
      throw new AppError(409, "DRAFT_CHANGED", "This draft changed while it was being revised. Try again.");
    }
    const keep = activeMarks(current, kind);
    const updated = next[kind]!;
    Object.assign(target, updated, {
      approved: false,
      generatedAt: new Date().toISOString(),
      provider: provider.name,
      version: (draft.version ?? 1) + 1,
      usedPreferences: preferences.map((p) => p.id),
      marks: Object.fromEntries(Object.entries(keep).filter(([, mark]) => mark.verdict === "approved")),
    });
    const now = new Date().toISOString();
    for (const instruction of current.instructions ?? []) {
      if (instruction.scope === "draft" && instruction.kind === kind && !instruction.usedAt) instruction.usedAt = now;
    }
  });
  await logEvent(saved, kind, "revise", {
    version: saved[kind]?.version ?? 1,
    snapshot: plan.targets.map((t) => t.id).join(","),
  });
  await recordAppEvent("revise");
  return saved;
}
