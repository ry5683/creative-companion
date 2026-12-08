"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { announceNow } from "@/lib/companion/announce";
import { bornSoon } from "@/lib/companion/born";
import { checkParts, familyOf, fixEverything, PART_JOIN, type Check, type PartOptions } from "@/lib/companion/checks";
import { readContext, shootWords, useReadContext } from "@/lib/companion/readContext";
import { addMyWord } from "@/lib/companion/words";
import { isMuted, logSuggestion, useMuteVersion } from "@/lib/companion/suggestions";
import { companionReact, companionSay } from "@/lib/companion/store";
import { closeTips, forgetSource, isQuieted, setTips, type Tip, type TipAction } from "@/lib/companion/tips";
import type { Project } from "@/lib/types";
import type { OutputKind } from "../sections";
import type { WorkspaceActions } from "../Workspace";
import { tipMarkSelector, type TipMark } from "./TipMarks";

/**
 * Turns the companion's checks (lib/companion/checks.ts) on the draft on
 * screen into tips with one-tap fixes, and holds an approval once while a
 * typo is still in the draft.
 */

type DraftText = { text: string; options: PartOptions; save: (text: string, edit: WorkspaceActions["edit"]) => void };

/** Several fields read as one text; a fix is saved back to each field. */
function parts(fields: string[], save: (next: string[], edit: WorkspaceActions["edit"]) => void, options: PartOptions = {}): DraftText {
  return {
    text: fields.join(PART_JOIN),
    options,
    save: (joined, edit) => {
      const next = joined.split(PART_JOIN);
      if (next.length === fields.length) save(next, edit);
    },
  };
}

/**
 * Everything he reads in each draft, and how a fix is saved: the post's
 * caption and slide captions, the blog's body and title, and the reel's
 * caption, hook and every shot's on-screen text and voiceover.
 */
export function draftText(project: Project, kind: OutputKind): DraftText | null {
  if (kind === "carousel" && project.carousel) {
    const c = project.carousel;
    return parts(
      [c.postCaption, ...c.slides.map((s) => s.caption)],
      ([postCaption, ...captions], edit) => {
        const slides = c.slides.map((s, i) => ({ ...s, caption: captions[i] }));
        edit({ carousel: { postCaption, slides } }, (next) => {
          if (next.carousel) {
            next.carousel.postCaption = postCaption;
            next.carousel.slides = slides;
            next.carousel.approved = false;
          }
        });
      },
      // The post's caption goes out to your platforms, so it has to fit them and follow your writing rules.
      [{ post: true, rules: true }],
    );
  }
  if (kind === "blog" && project.blog) {
    return parts([project.blog.body, project.blog.title], ([body, title], edit) =>
      edit({ blog: { body, title } }, (next) => {
        if (next.blog) {
          next.blog.body = body;
          next.blog.title = title;
          next.blog.approved = false;
        }
      }),
    );
  }
  if (kind === "reel" && project.reel) {
    const r = project.reel;
    const n = r.shots.length;
    return parts([r.caption, r.hook, ...r.shots.map((s) => s.text), ...r.shots.map((s) => s.voiceover)], ([caption, hook, ...rest], edit) => {
      const shots = r.shots.map((s, i) => ({ ...s, text: rest[i], voiceover: rest[n + i] }));
      edit({ reel: { caption, hook, shots } }, (next) => {
        if (next.reel) {
          next.reel.caption = caption;
          next.reel.hook = hook;
          next.reel.shots = shots;
          next.reel.approved = false;
        }
      });
    },
    // The caption reads as sentences and follows your writing rules; the hook and script lines may start lowercase.
    [{ rules: true }, ...Array.from({ length: 1 + 2 * n }, () => ({ script: true }))]);
  }
  return null;
}

/** Where a draft's text sits on the page: the squares meet there when he changes it. */
export function draftSpot(kind: OutputKind): string {
  return `[data-tip-spot="${kind}"]`;
}

/** Where a shoot's draft findings live in the tips store. */
export function draftTipSource(projectId: string | undefined): string {
  return `draft:${projectId ?? ""}`;
}

/** Typing in a field: he waits until you click out before saying anything. */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (el: EventTarget | null) => el instanceof HTMLElement && el.matches("main textarea, main input[type=text], main input:not([type])");
    const onIn = (e: FocusEvent) => setTyping(isField(e.target));
    const onOut = () => setTyping(false);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return typing;
}

/**
 * What he notices in the draft on screen: typos, the same word twice, stray
 * spaces, salesy bits, too many hashtags. Each one comes with its fix. New
 * findings open his bubble (Lively) or the card (Calm, Quiet) once you're
 * not typing and nothing is being written. Returns the flagged words, for
 * the underline.
 */
export function useDraftTips(project: Project | null, kind: OutputKind, edit: WorkspaceActions["edit"], busy: boolean, latest: { current: Project | null }): TipMark[] {
  const typing = useTyping();
  // Per shoot, so Shoo or Not now on one shoot doesn't quiet another.
  const source = draftTipSource(project?.id);
  const draft = project ? draftText(project, kind) : null;
  const text = draft?.text ?? "";
  // A key, so a new options array on each render doesn't check again.
  const optionsKey = JSON.stringify(draft?.options ?? {});
  // "Stop suggesting this" in the log turns a whole family off.
  const muteVersion = useMuteVersion();
  // The dictionary arriving, a word you added, or a change to where you post.
  const contextVersion = useReadContext();
  // This shoot's names (people, client, places) are never typos.
  const namesKey = project ? shootWords(project).join(" ") : "";
  // Read once you stop typing for a moment, so a long draft never slows the keys down.
  const settled = useDeferredValue(text);
  const checks = useMemo(
    () => checkParts(settled, JSON.parse(optionsKey) as PartOptions, readContext(latest.current)).filter((c) => !isMuted(familyOf(c.id))),
    // Changes only when a family is turned off or on, so writing the log can't re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settled, optionsKey, muteVersion, contextVersion, namesKey],
  );
  const projectId = project?.id ?? "";
  // Whether the reel could use burned-in captions (re-checked when that changes).
  const captionsOffer = kind === "reel" && !!project?.reel && !project.reel.captions && project.reel.shots.some((shot) => shot.voiceover.trim());
  const marks = useMemo(() => checks.filter((c) => c.mark).map((c) => ({ id: `${kind}:${c.id}`, text: c.mark! })), [checks, kind]);

  useEffect(() => {
    if (!draft) {
      setTips(source, []);
      return;
    }
    const tips: Tip[] = checks.map((check) => {
      const id = `${kind}:${check.id}`;
      return {
        id,
        title: check.say,
        text: check.text,
        // Trimming to fit cuts your words: only when you ask for it, never in Fix all.
        notFix: !inFixAll(check),
        // Right on the words when they're on screen, else the whole draft.
        at: (check.mark ? `${tipMarkSelector(id)} || ` : "") + `[data-tip-spot="${kind}"]`,
        actions: [
          {
            label: check.button,
            primary: true,
            run: () => {
              const now = latest.current ? draftText(latest.current, kind) : null;
              if (!now) return;
              const after = check.fix(now.text);
              now.save(after, edit);
              logSuggestion(projectId, kind, check, "applied", { before: now.text, after });
              bornSoon(draftSpot(kind));
            },
          },
          ...learnAction(projectId, kind, check),
        ],
        onQuiet: (how) => logSuggestion(projectId, kind, check, how),
      };
    });
    // A reel with a voiceover and no captions: most people watch with the sound off.
    const reel = kind === "reel" ? latest.current?.reel : null;
    if (reel && !reel.captions && reel.shots.some((shot) => shot.voiceover.trim()) && !isMuted("captions")) {
      const offer = { id: "captions", say: "Most people watch with the sound off.", text: "Burn your voiceover in as captions so they still get it." };
      tips.push({
        id: `${kind}:captions`,
        notFix: true,
        title: offer.say,
        text: offer.text,
        at: `[data-tip-spot="${kind}"]`,
        actions: [
          {
            label: "Add captions",
            primary: true,
            run: () => {
              edit({ reel: { captions: true } }, (p) => {
                if (p.reel) {
                  p.reel.captions = true;
                  p.reel.approved = false;
                }
              });
              logSuggestion(projectId, kind, offer, "applied");
              bornSoon(draftSpot(kind));
            },
          },
        ],
        onQuiet: (how) => logSuggestion(projectId, kind, offer, how),
      });
    }
    // Fix all: every finding still showing (not the ones you said Not now to), checked again after each fix.
    const fixable = checks.filter((c) => inFixAll(c) && !isQuieted(source, `${kind}:${c.id}`));
    const fixAll = {
      count: fixable.length,
      run: () => {
        const now = latest.current ? draftText(latest.current, kind) : null;
        if (!now) return;
        const result = fixEverything(
          now.text,
          (c) => inFixAll(c) && !isQuieted(source, `${kind}:${c.id}`) && !isMuted(familyOf(c.id)),
          now.options,
          readContext(latest.current),
        );
        if (!result.fixed.length) return;
        now.save(result.text, edit);
        for (const step of result.steps) logSuggestion(projectId, kind, step.check, "applied", { before: step.before, after: step.after });
        closeTips();
        companionReact("joy");
        companionSay(result.fixed.length > 1 ? `All fixed. That was ${result.fixed.length} things.` : "Fixed.", 2000);
        bornSoon(draftSpot(kind));
      },
    };
    // While a draft is being rewritten its fixes would edit the old text: they wait.
    setTips(source, busy ? [] : tips, { announce: !typing && !busy, fixAll });
    // In the log as waiting, once he has actually brought them up.
    if (!typing && !busy) {
      for (const check of checks) if (!isQuieted(source, `${kind}:${check.id}`)) logSuggestion(projectId, kind, check, "shown");
      const captions = tips.find((tip) => tip.id === `${kind}:captions`);
      if (captions && !isQuieted(source, captions.id)) logSuggestion(projectId, kind, { id: "captions", say: captions.title, text: captions.text ?? "" }, "shown");
    }
    // `draft` changes identity every render; the text and kind are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checks, kind, typing, busy, edit, latest, source, projectId, captionsOffer]);

  // Another draft, a change to this one, or a rewrite: a warning still up is
  // about text that's gone, so it goes too (he still won't warn twice).
  const warnSource = warnTipSource(project?.id);
  // Turning a family off in the log takes its warning down too.
  useEffect(() => {
    setTips(warnSource, []);
  }, [warnSource, kind, text, busy, muteVersion]);

  // Leaving the shoot: nothing left to say about it.
  useEffect(
    () => () => {
      setTips(source, []);
      setTips(warnTipSource(project?.id), []);
      forgetWarnings(project?.id ?? "");
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source],
  );
  return marks;
}

/** Drafts he has already warned about (once each, per visit to the shoot). */
const warned = new Set<string>();

/** A new visit to a shoot: he may warn about its drafts again. */
export function forgetWarnings(projectId: string): void {
  for (const key of [...warned]) if (key.startsWith(`${projectId}:`)) warned.delete(key);
}

/** Where the "still a typo" warning lives in the tips store. */
export function warnTipSource(projectId: string | undefined): string {
  return `warn:${projectId ?? ""}`;
}

/**
 * Approving with a typo still in the draft: he stops you once ("Wait,
 * there's still a typo") with the fix and Approve anyway. True when he
 * did, so the approval waits. The second time, it goes through.
 */
export function holdApproval(given: Project, kind: OutputKind, edit: WorkspaceActions["edit"], approve: () => void, latest: { current: Project | null }): boolean {
  // A spoken approval waits a moment before it lands: check the text as it is now.
  const project = latest.current?.id === given.id ? latest.current : given;
  const draft = draftText(project, kind);
  if (!draft) return false;
  const key = `${project.id}:${kind}`;
  const source = warnTipSource(project.id);
  const typo = checkParts(draft.text, draft.options, readContext(project)).find((c) => c.kind === "typo" && !isMuted(familyOf(c.id)));
  if (!typo || warned.has(key)) {
    // Going ahead: the warning, if it's still up, has done its job.
    setTips(source, []);
    return false;
  }
  warned.add(key);
  const id = `${kind}:${typo.id}`;
  // Whatever he was saying gives way, so the warning is what shows.
  closeTips();
  forgetSource(source);
  setTips(
    source,
    [
      {
        id,
        title: "Wait, there's still a typo.",
        only: true,
        text: `${typo.say} ${typo.text}`,
        // Same id as the draft's own mark, so the spotlight sits on the word.
        at: (typo.mark ? `${tipMarkSelector(id)} || ` : "") + draftSpot(kind),
        actions: [
          {
            label: typo.button,
            primary: true,
            run: () => {
              const now = latest.current ? draftText(latest.current, kind) : null;
              setTips(source, []);
              if (!now) return;
              const after = typo.fix(now.text);
              now.save(after, edit);
              logSuggestion(project.id, kind, typo, "applied", { before: now.text, after });
              bornSoon(draftSpot(kind));
            },
          },
          // "Priya's Lechón": a word of yours, so it's fine to go.
          ...learnAction(project.id, kind, typo, () => {
            setTips(source, []);
            approve();
          }),
          {
            label: "Approve anyway",
            notFix: true,
            run: () => {
              setTips(source, []);
              approve();
            },
          },
        ],
      },
    ],
    { announce: true },
  );
  companionReact("flag");
  announceNow(`Not approved yet. There's still a typo. ${typo.say} ${typo.text} Your companion's note has ${typo.button} and Approve anyway.`);
  return true;
}

/** Fix all fixes what's plainly wrong; trimming a post to fit a platform cuts your words, so it waits to be asked. */
function inFixAll(check: Check): boolean {
  return familyOf(check.id) !== "too-long";
}

/**
 * "Add to my words" on a word the dictionary doesn't know: he remembers it
 * for every draft from now on, and the note goes. `then` runs after (the
 * approval it was holding up).
 */
function learnAction(projectId: string, kind: OutputKind, check: Check, then?: () => void): TipAction[] {
  const word = check.word;
  if (!word) return [];
  return [
    {
      label: "Add to my words",
      notFix: true,
      run: () => {
        addMyWord(word);
        logSuggestion(projectId, kind, check, "learned");
        companionReact("nod");
        companionSay(`Got it. “${word}” is one of your words now.`, 2000);
        then?.();
      },
    },
  ];
}

/** For tests: forget who was warned. */
export function resetWarnings(): void {
  warned.clear();
}

