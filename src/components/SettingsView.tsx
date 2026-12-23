"use client";

/*
 * The Settings page: your look, Companion, connected accounts, your plan and
 * your data. Most rows are their own component (see the imports below), so this
 * file is mainly the order they come in and which ones show.
 *
 * A row that is missing is often hidden on purpose until a setup step is done:
 * see docs/feature-readiness.md.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/client";
import { avatarFrom } from "@/lib/avatar";
import { companionReact, companionSay, readMode, readProfile, saveProfile, setCompanionMode, type CompanionMode, type Profile } from "@/lib/companion/store";
import { readFreeSpirit, setFreeSpirit, type FreeSpirit } from "@/lib/companion/mood";
import {
  EDITOR_KEYS,
  EDITORS,
  editorNow,
  forThem,
  hasLashes,
  onColor,
  photoSwatches,
  readLook,
  saveLook,
  type ColorFrom,
  type EditorMode,
  type Look,
  type Personality,
  type Pronoun,
} from "@/lib/look";
import { readAccess, saveAccess } from "@/lib/access";
import { useAccess } from "@/lib/useAccess";
import { voiceForPronoun } from "@/lib/voices";
import { readThemeChoice, saveThemeChoice, type ThemeChoice } from "@/lib/theme";
import { deleteTheme, MAX_THEME_NAME, MAX_THEMES, PRESET_MIXES, saveTheme, useMyThemes, type ColorMix, type CompanionTheme } from "@/lib/companion/themes";
import { SETUP_PATH } from "@/lib/setup";
import type { ProjectSummary } from "@/lib/types";
import { useHosted } from "@/lib/useHosted";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { MyWords } from "./companion/MyWords";
import { ConnectEditingApp } from "./ConnectEditingApp";
import { ExportDraftsChoice } from "./ExportDraftsChoice";
import { ConnectedAccounts } from "./ConnectedAccounts";
import { DeleteAccount } from "./DeleteAccount";
import { PasskeySettings } from "./PasskeySettings";
import { PlanSummary } from "./PlanSection";
import { WebsiteRow } from "./site/WebsiteRow";
import { CompanionVoicePicker } from "./CompanionVoicePicker";
import { AccessibilitySection } from "./AccessibilitySettings";
import { WritingRulesSection } from "./WritingRulesSettings";
import { field, Group, hint, Row, smallBtn, well } from "./SettingsParts";
import { Named } from "./Named";
import { SideSections } from "./SideSections";
import { TranscriptionSetting } from "./TranscriptionSetting";
import { useFeature } from "@/lib/useFeatures";
import { GoogleReviewLink } from "./ReviewLinkPanel";
import { Seg } from "./ui";
import { EditIcon } from "./icons";
import { squareSaved } from "@/lib/yourSquare";

/** Everything Settings changes: shown straight away, kept only on Save. */
interface Snap {
  mode: CompanionMode;
  fs: FreeSpirit;
  theme: ThemeChoice;
  look: Look;
  profile: Profile;
}

function readSnap(): Snap {
  return { mode: readMode(), fs: readFreeSpirit(), theme: readThemeChoice(), look: readLook(), profile: readProfile() };
}

/**
 * Puts a snapshot on the page (and in this browser), so every change
 * previews for real. False when this browser couldn't keep all of it.
 */
function apply(snap: Snap, was?: Snap): boolean {
  if (!was || was.mode !== snap.mode) setCompanionMode(snap.mode);
  if (!was || was.fs !== snap.fs) setFreeSpirit(snap.fs);
  let kept = true;
  if (!was || was.profile.name !== snap.profile.name || was.profile.photo !== snap.profile.photo) kept = saveProfile(snap.profile);
  // The theme first: the look's paint() reads it.
  kept = saveThemeChoice(snap.theme) && kept;
  kept = saveLook(snap.look) && kept;
  return kept;
}

const same = (a: Snap, b: Snap) => JSON.stringify(a) === JSON.stringify(b);

const MODE_HINT: Record<CompanionMode, string> = {
  lively: "Flies around with you and joins your tab when you act. Tap him any time for his suggestions, or drag him anywhere.",
  calm: "Stays in the bar. Watches and reacts.",
  quiet: "Just the icon, eyes closed.",
};
const WHERE: Record<CompanionMode, string> = {
  lively: "he flies over to tell you himself, in a bubble that stays up for 10 seconds.",
  calm: "a card appears under your draft, and he points it out from the bar.",
  quiet: "a card appears under your draft, and a small dot shows on his icon.",
};
const PRONOUN_HINT: Record<Pronoun, string> = {
  he: "Round, simple eyes, and the app calls him “he”. His voice switches to a male one; you can pick any voice below.",
  she: "Lashes and sparkly eyes, and the app calls her “she”. Her voice switches to a female one; you can pick any voice below.",
  they: "The app calls them “they”: whatever you'd like them to be. Pick either eyes, and any voice below.",
};
const PERSONALITY_HINT: Record<Personality, string> = {
  curious: "Watches what you're doing and points things out early.",
  easy: "Rests in the box more and moves slowly.",
  playful: "Circles your tab more and does more loops.",
};
const FREE_HINT: Record<FreeSpirit, string> = {
  off: "He turns into the things he loves when there's room, and into anything you ask for. Your colors stay put.",
  him: "He's his own little self. He turns into whatever catches his eye, and every few minutes he tries on a new color. The app's buttons and highlights follow his color while he wears it, then he comes back to yours. His mood tints it too: warm when he's happy, gray when he's sad.",
  both: "Your tab joins in too: he picks a new color for each of you, and the app's buttons and highlights follow. Text and backgrounds never change, and he always comes back to your colors.",
};
const COLOR_HINT: Record<ColorFrom, string> = {
  work: "Colors pulled from your shoots. Pick your tab or him, then a color.",
  shoot: "Your tab stays yours. He takes on the color of the shoot you're reviewing.",
  pick: "Choose any two colors. Buttons use a deeper shade if one is too light.",
};
const MODE_NAME: Record<CompanionMode, string> = { lively: "Lively", calm: "Calm", quiet: "Quiet" };
const PERSONALITY_NAME: Record<Personality, string> = { curious: "Curious", easy: "Easygoing", playful: "Playful" };

/** True when the draft already wears this preset's two colors. */
function wearingColors(t: ColorMix, s: Snap): boolean {
  return t.you === s.look.you.toLowerCase() && t.comp === s.look.comp.toLowerCase();
}

/** True when the draft already looks and acts like this mix of yours. */
function wearing(t: CompanionTheme, s: Snap): boolean {
  return t.mode === s.mode && t.personality === s.look.personality && t.fs === s.fs && wearingColors(t, s);
}

const FREE_NAME: Record<FreeSpirit, string> = { off: "", him: "Free spirit", both: "Free spirit, both" };

/** How much he and your tab stretch into the app's parts (Settings > Companion). */
const STRETCH_HINT: Record<"full" | "lighter" | "still", string> = {
  full: "He stretches into his tips, his work bar and toasts, and your tab stretches into the text box and the listening bar.",
  lighter: "Only his tips and your tab's text box stretch. Everything else fades in.",
  still: "Nothing stretches. Every box fades in where it goes.",
};

/** The two squares of a theme, overlapping like the mark. */
function ThemeSwatch({ you, comp }: { you: string; comp: string }) {
  return (
    <span aria-hidden className="relative block h-7 w-9 shrink-0">
      <i className="absolute bottom-0 left-0 h-5 w-5 rounded-[6px] ring-1 ring-black/10" style={{ background: you }} />
      <i className="absolute right-0 top-0 h-5 w-5 rounded-[6px] ring-1 ring-black/10" style={{ background: comp }} />
    </span>
  );
}

/** A check mark on a chosen color, in black or white, whichever reads on it. */
function Check({ on }: { on: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke={onColor(on)} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="cc-icon h-4 w-4">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}


interface ShootPalette {
  id: string;
  name: string;
  thumb: string;
  colors: string[];
}

/** Colors from your five latest shoots with a photo. */
function useShootPalettes(): ShootPalette[] | null {
  const [list, setList] = useState<ShootPalette[] | null>(null);
  useEffect(() => {
    let off = false;
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then(async ({ projects }) => {
        const shoots = projects.filter((p) => p.coverPhotoId).slice(0, 5);
        const out = await Promise.all(
          shoots.map(async (p) => {
            const thumb = `/api/projects/${p.id}/photos/${p.coverPhotoId}?size=thumb`;
            return { id: p.id, name: p.name || "Untitled shoot", thumb, colors: await photoSwatches(thumb) };
          }),
        );
        if (!off) setList(out.filter((s) => s.colors.length));
      })
      .catch(() => !off && setList([]));
    return () => {
      off = true;
    };
  }, []);
  return list;
}

const subscribeNothing = () => () => {};

/** Settings live in this browser, so the form starts once the page is running. */
export function SettingsView() {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  if (!mounted) return <p className="text-stone-600">Loading…</p>;
  return <SettingsForm initial={readSnap()} />;
}

function SettingsForm({ initial }: { initial: Snap }) {
  const router = useRouter();
  const access = useAccess();
  const hosted = useHosted();
  const kindWords = useFeature("kindWords");
  const [saved, setSavedState] = useState<Snap>(initial);
  const [draft, setDraftState] = useState<Snap>(initial);
  const [slot, setSlot] = useState<"you" | "comp">("comp");
  const [justSaved, setJustSaved] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [shapes, setShapes] = useState<number | null>(null);
  const palettes = useShootPalettes();
  const myThemes = useMyThemes();
  /** Making a mix of your own (id set: changing one you made). */
  const [making, setMaking] = useState<{ id?: string; name: string } | null>(null);
  const [themeNote, setThemeNote] = useState<{ text: string; undo?: CompanionTheme } | null>(null);
  // The latest of each, for handlers that run between renders.
  const savedRef = useRef<Snap>(initial);
  const draftRef = useRef<Snap>(initial);
  const setSaved = (s: Snap) => {
    savedRef.current = s;
    setSavedState(s);
  };
  const setDraft = (s: Snap) => {
    draftRef.current = s;
    setDraftState(s);
  };

  useEffect(() => {
    void import("@/lib/companion/shapes").then((m) => setShapes(m.BUILT.length)).catch(() => undefined);
  }, []);

  const dirty = !same(saved, draft);

  const change = (patch: (s: Snap) => Snap): boolean => {
    const was = draftRef.current;
    const next = patch(was);
    if (!apply(next, was)) {
      // This browser couldn't keep it (a photo too big for its storage): put it back as it was.
      apply(was, next);
      return false;
    }
    setDraft(next);
    setJustSaved(false);
    return true;
  };
  // A photo still being read when the page closes is dropped.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const setLook = (p: Partial<Look>) => change((s) => ({ ...s, look: { ...s.look, ...p } }));

  const [saveError, setSaveError] = useState("");
  /** True once the draft is kept. */
  const save = useCallback((): boolean => {
    const d = draftRef.current;
    const changed = !same(savedRef.current, d);
    // What's kept is this form's draft, even if another tab changed things since.
    if (!apply(d)) {
      setSaveError("This browser couldn't keep your settings. Try a smaller photo, or free up some space.");
      return false;
    }
    setSaveError("");
    setSaved(d);
    if (changed) {
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2600);
      squareSaved();
      companionReact("joy");
      companionSay("Saved. I'll remember that.", 2000);
    }
    return true;
  }, []);

  const discard = () => {
    const s = savedRef.current;
    apply(s, draftRef.current);
    setDraft(s);
    companionSay("Back to how it was.", 1600);
  };

  // Cmd/Ctrl+S saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  // Leaving with changes not saved: in the app, ask; closing the tab, the browser asks, and nothing unsaved is kept.
  useEffect(() => {
    if (!dirty) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaving(url.pathname + url.search + url.hash);
    };
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onHide = () => apply(savedRef.current, draftRef.current);
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onHide);
    };
  }, [dirty]);

  // Going elsewhere any other way (the back button, a spoken "go to"): what wasn't saved is put back.
  useEffect(
    () => () => {
      const s = savedRef.current;
      const d = draftRef.current;
      if (!same(s, d)) apply(s, d);
    },
    [],
  );

  const go = (href: string) => {
    setLeaving(null);
    router.push(href);
  };

  const { look, profile } = draft;
  const pickColor = (c: string) => setLook(slotNow === "you" ? { you: c } : { comp: c });
  /** Sentences about the companion follow He or She (Settings > Companion). */
  const say = (text: string) => forThem(text, look.pronoun);
  // The same words, with him and your tab marked up (tiny icon, their color).
  const sayN = (text: string) => <Named text={say(text)} pronoun={look.pronoun} name={look.name} lashes={hasLashes(look)} />;
  const his = look.name ? `${look.name}’s` : say("His");
  // With no shoots yet, "My recent work" has nothing to offer: it's grayed out, and the colors he wears show as your own pick.
  const noWork = palettes !== null && palettes.length === 0;
  // Free spirit "Just him": he picks his own colors, so only your tab's color is yours to choose.
  const onlyYou = draft.fs === "him";
  const squares: ("you" | "comp")[] = onlyYou ? ["you"] : ["you", "comp"];
  const slotNow = onlyYou ? "you" : slot;
  const fromWanted: ColorFrom = onlyYou && look.from === "shoot" ? "pick" : look.from;
  const from: ColorFrom = noWork && fromWanted === "work" ? "pick" : fromWanted;
  /** A preset: only the two colors change. */
  const wearPreset = (t: ColorMix) => {
    setLook({ you: t.you, comp: t.comp, from: "pick" });
    setThemeNote({ text: `Wearing ${t.name}. Save settings to keep it.` });
    companionReact("joy");
  };
  /** One of yours: colors, personality and how he behaves. */
  const wearTheme = (t: CompanionTheme) => {
    change((s) => ({ ...s, mode: t.mode, fs: t.fs, look: { ...s.look, personality: t.personality, from: t.from, you: t.you, comp: t.comp } }));
    setThemeNote({ text: `Wearing ${t.name}. Save settings to keep it.` });
    companionReact("joy");
  };
  const keepTheme = () => {
    if (!making) return;
    const problem = saveTheme({ id: making.id, name: making.name, mode: draft.mode, personality: look.personality, fs: draft.fs, from: "pick", you: look.you, comp: look.comp });
    if (problem) {
      setThemeNote({ text: problem });
      return;
    }
    setLook({ from: "pick" });
    setThemeNote({ text: `${making.id ? "Updated" : "Saved"} “${making.name.trim()}”. Save settings to keep wearing it.` });
    setMaking(null);
    companionSay("I'll remember that mix.", 1800);
  };

  return (
    <div>
      <header>
        <h1 className="cc-h">Settings</h1>
        <p className="cc-sub">{sayN("Changes show straight away on the page and on him. Save to keep them.")}</p>
      </header>


      <div className="mt-3">
        <SideSections
          label="Settings sections"
          sections={[
            {
              id: "you",
              title: "You",
              content: (
                <Group>
                  <Row label="Your name">
                    <input
                      className={field}
                      value={profile.name}
                      maxLength={24}
                      placeholder="What should he call you?"
                      aria-label="Your name"
                      onChange={(e) => change((s) => ({ ...s, profile: { ...s.profile, name: e.target.value } }))}
                    />
                  </Row>
                  <Row label="Photo">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {profile.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a small data URL made here
                        <img src={profile.photo} alt="" className="h-11 w-11 rounded-[12px] object-cover" />
                      ) : (
                        <span className="grid h-11 w-11 place-items-center rounded-[12px] bg-[var(--you)] font-display text-lg font-bold text-[var(--on-you)]">
                          {(profile.name || "Y").slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <label className={`${smallBtn} cursor-pointer focus-within:outline-2`}>
                        {profile.photo ? "Change photo" : "Upload a photo"}
                        <input
                          type="file"
                          accept="image/*,.heic,.heif"
                          className="sr-only"
                          aria-label="Upload a profile photo"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file) return;
                            try {
                              const photo = await avatarFrom(file);
                              if (!alive.current) return;
                              if (!change((s) => ({ ...s, profile: { ...s.profile, photo } }))) {
                                setPhotoError("This browser couldn't keep that photo. Try a smaller one.");
                                return;
                              }
                              setPhotoError("");
                              companionReact("joy");
                              companionSay("Nice photo.", 1500);
                            } catch (err) {
                              if (alive.current) setPhotoError(err instanceof Error ? err.message : "That photo couldn't be read.");
                            }
                          }}
                        />
                      </label>
                      {profile.photo && (
                        <button type="button" className={smallBtn} onClick={() => change((s) => ({ ...s, profile: { ...s.profile, photo: "" } }))}>
                          Remove
                        </button>
                      )}
                    </div>
                    <p className={hint}>{photoError || "Shown on your post previews and in the top bar."}</p>
                  </Row>
                  <PasskeySettings />
                  <DeleteAccount />
                </Group>
              ),
            },
            {
              id: "companion",
              title: "Companion",
              guide: "settings-tab-companion",
              content: (
                <div className="flex flex-col gap-3">
                <Group>
                  <Row label="Name">
                    <input className={field} value={look.name} maxLength={16} placeholder={say("Give him a name")} aria-label="Companion name" onChange={(e) => setLook({ name: e.target.value })} />
                  </Row>
                  <Row label="He, she or they" top>
                    <Seg
                      label="He, she or they"
                      value={look.pronoun}
                      onChange={(pronoun) => {
                        setLook({ pronoun });
                        saveAccess({ voice: voiceForPronoun(readAccess().voice, pronoun) });
                      }}
                      options={[["he", "He"], ["she", "She"], ["they", "They"]]}
                    />
                    <p className={hint}>{PRONOUN_HINT[look.pronoun]}</p>
                  </Row>
                  {look.pronoun === "they" && (
                    <Row label="Eyes" top>
                      <Seg key="eyes" className="cc-appear-now" label="Their eyes" value={look.eyeStyle} onChange={(eyeStyle) => setLook({ eyeStyle })} options={[["simple", "Simple"], ["lashes", "With lashes"]]} />
                      <p className={hint}>Simple round eyes, or lashes and a sparkle.</p>
                    </Row>
                  )}
                  <Row label="Mode" top guide="settings-mode">
                    <Seg label="Mode" value={draft.mode} onChange={(mode) => change((s) => ({ ...s, mode }))} options={[["lively", "Lively"], ["calm", "Calm"], ["quiet", "Quiet"]]} />
                    <p className={hint}>
                      {sayN(`${MODE_HINT[draft.mode]} When he spots something, ${WHERE[draft.mode]} He's just as helpful in every mode.`)}
                    </p>
                  </Row>
                  <Row label="Stretching" top>
                    <Seg label="How much they stretch" value={access.stretch} onChange={(stretch) => saveAccess({ stretch })} options={[["full", "Full"], ["lighter", "Lighter"], ["still", "Still"]]} />
                    <p className={hint}>{sayN(STRETCH_HINT[access.stretch])}</p>
                  </Row>
                  <Row label="Personality" top>
                    <Seg label="Personality" value={look.personality} onChange={(personality) => setLook({ personality })} options={[["curious", "Curious"], ["easy", "Easygoing"], ["playful", "Playful"]]} />
                    <p className={hint}>{sayN(`${PERSONALITY_HINT[look.personality]} Only how he moves changes.`)}</p>
                  </Row>
                  <Row label="Free spirit" top>
                    <Seg label="Free spirit" value={draft.fs} onChange={(fs) => change((s) => ({ ...s, fs }))} options={[["off", "Off"], ["him", say("Just him")], ["both", "Both of you"]]} />
                    <p className={hint}>
                      {sayN(`${FREE_HINT[draft.fs]} His help never changes.${shapes ? ` He knows ${shapes} shapes.` : ""}`)} Type “show me your shapes” to see some.
                    </p>
                  </Row>
                </Group>
                <Group title={say("His voice")}>
                  <Row label="Voice" top>
                    <div id="companion-voice" className="grid w-full gap-1.5">
                      <CompanionVoicePicker />
                      <p className={hint}>{sayN("How he sounds when he reads aloud or answers you. Tap one to hear it. Turn on Read aloud in Accessibility.")}</p>
                    </div>
                  </Row>
                </Group>
                  <Group title={say("His colors and yours")}>
                    {(draft.fs === "off" || making) && (
                    <Row label="Color mix" top guide="settings-themes">
                      {draft.fs === "off" && (
                      <>
                      <p className={`${hint} !mt-0 mb-2.5`}>{sayN("Tap a mix to try its colors on. Your own mixes also keep his personality and how he behaves.")}</p>
                      <ul aria-label="Preset color mixes" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2 p-0">
                        {PRESET_MIXES.map((t) => {
                          const on = !making && wearingColors(t, draft);
                          return (
                            <li key={t.id}>
                              <button
                                type="button"
                                aria-pressed={on}
                                onClick={() => wearPreset(t)}
                                className={`flex w-full items-center gap-2 rounded-[12px] border px-2.5 py-2 text-left transition-colors ${
                                  on ? "border-[var(--ink)] bg-[var(--ground)] shadow-[inset_0_0_0_1px_var(--ink)]" : "border-[var(--line)] hover:border-[var(--ink-muted)]"
                                }`}
                              >
                                <ThemeSwatch you={t.you} comp={t.comp} />
                                <b className="min-w-0 fs-13.5 font-semibold leading-tight text-[var(--ink)]">{t.name}</b>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      </>
                      )}
                      {myThemes.length > 0 && (
                        <>
                          <h3 className="mb-2 mt-3.5 fs-13 font-semibold text-[var(--ink)]">Your mixes</h3>
                          <ul aria-label="Your mixes" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2 p-0">
                            {myThemes.map((t) => {
                              const on = !making && wearing(t, draft);
                              return (
                                <li key={t.id} className="relative">
                                  <button
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => wearTheme(t)}
                                    className={`flex w-full flex-col gap-1.5 rounded-[14px] border p-2.5 pr-[4.5rem] text-left transition-colors ${
                                      on ? "border-[var(--ink)] bg-[var(--ground)] shadow-[inset_0_0_0_1px_var(--ink)]" : "border-[var(--line)] hover:border-[var(--ink-muted)]"
                                    }`}
                                  >
                                    <b className="truncate fs-14 font-semibold text-[var(--ink)]">{t.name}</b>
                                    <span className="flex items-center gap-2">
                                      <ThemeSwatch you={t.you} comp={t.comp} />
                                      <span className="fs-12.5 leading-tight text-[var(--ink-muted)]">
                                        {MODE_NAME[t.mode]}, {PERSONALITY_NAME[t.personality].toLowerCase()}
                                        {FREE_NAME[t.fs] && (
                                          <>
                                            <br />
                                            {FREE_NAME[t.fs]}
                                          </>
                                        )}
                                      </span>
                                    </span>
                                  </button>
                                  <span className="absolute right-1 top-1 flex">
                                    <button
                                      type="button"
                                      aria-label={`Change the ${t.name} mix`}
                                      onClick={() => {
                                        wearTheme(t);
                                        setMaking({ id: t.id, name: t.name });
                                        setThemeNote(null);
                                      }}
                                      className="grid h-8 w-8 place-items-center rounded-[9px] text-[var(--ink-muted)] hover:bg-stone-100 hover:text-[var(--ink)]"
                                    >
                                      <EditIcon className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Delete the ${t.name} mix`}
                                      onClick={() => {
                                        deleteTheme(t.id);
                                        if (making?.id === t.id) setMaking(null);
                                        setThemeNote({ text: `Deleted “${t.name}”.`, undo: t });
                                      }}
                                      className="grid h-8 w-8 place-items-center rounded-[9px] text-lg leading-none text-[var(--ink-muted)] hover:bg-stone-100 hover:text-[var(--ink)]"
                                    >
                                      ×
                                    </button>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </>
                      )}
                      {making ? (
                        <form
                          aria-label={making.id ? "Change your mix" : "Make your own mix"}
                          className="mt-3 grid gap-3 rounded-[16px] border border-[var(--line)] bg-[var(--ground)] p-3"
                          onSubmit={(e) => {
                            e.preventDefault();
                            keepTheme();
                          }}
                        >
                          <b className="fs-14 font-semibold text-[var(--ink)]">{making.id ? "Change your mix" : "Make your own mix"}</b>
                          <input
                            className={field}
                            value={making.name}
                            maxLength={MAX_THEME_NAME}
                            placeholder="Name it, like Client days"
                            aria-label="Mix name"
                            onChange={(e) => setMaking({ ...making, name: e.target.value })}
                          />
                          {draft.fs !== "both" && (
                          <div className="flex flex-wrap gap-2.5">
                            {squares.map((k) => (
                              <label key={k} className={well}>
                                <span aria-hidden className="h-8 w-8 rounded-[8px] ring-1 ring-black/10" style={{ background: look[k] }} />
                                <span className="flex flex-col leading-tight">
                                  {k === "you" ? "Yours" : his}
                                  <span className="font-mono fs-11.5 font-normal uppercase text-[var(--ink-muted)]">{look[k]}</span>
                                </span>
                                <input
                                  type="color"
                                  value={look[k]}
                                  aria-label={k === "you" ? "Your color in this mix" : `${his} color in this mix`}
                                  onChange={(e) => setLook({ [k]: e.target.value, from: "pick" })}
                                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                />
                              </label>
                            ))}
                          </div>
                          )}
                          <div className="grid gap-1.5">
                            <span className="fs-13 font-semibold text-[var(--ink)]">Personality</span>
                            <Seg label="Personality in this mix" value={look.personality} onChange={(personality) => setLook({ personality })} options={[["curious", "Curious"], ["easy", "Easygoing"], ["playful", "Playful"]]} />
                          </div>
                          <div className="grid gap-1.5">
                            <span className="fs-13 font-semibold text-[var(--ink)]">{sayN("How he behaves")}</span>
                            <Seg label="Mode in this mix" value={draft.mode} onChange={(mode) => change((st) => ({ ...st, mode }))} options={[["lively", "Lively"], ["calm", "Calm"], ["quiet", "Quiet"]]} />
                            <p className={`${hint} !mt-0`}>{sayN(MODE_HINT[draft.mode])}</p>
                          </div>
                          <div className="grid gap-1.5">
                            <span className="fs-13 font-semibold text-[var(--ink)]">Free spirit</span>
                            <Seg label="Free spirit in this mix" value={draft.fs} onChange={(fs) => change((st) => ({ ...st, fs }))} options={[["off", "Off"], ["him", say("Just him")], ["both", "Both of you"]]} />
                            <p className={`${hint} !mt-0`}>{FREE_HINT[draft.fs]}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className="text-sm font-medium text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink)]" onClick={() => setMaking(null)}>
                              Cancel
                            </button>
                            <span className="flex-1" />
                            <button type="submit" disabled={!making.name.trim()} className={`${smallBtn} disabled:cursor-not-allowed disabled:opacity-50`}>
                              {making.id ? "Save changes" : "Save mix"}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          className={`${smallBtn} mt-3`}
                          disabled={myThemes.length >= MAX_THEMES}
                          onClick={() => {
                            setMaking({ name: "" });
                            setThemeNote(null);
                          }}
                        >
                          + Make your own mix
                        </button>
                      )}
                      <p role="status" className={hint}>
                        {themeNote ? (
                          <>
                            {themeNote.text}{" "}
                            {themeNote.undo && (
                              <button
                                type="button"
                                className="font-medium text-[var(--ink)] underline underline-offset-2"
                                onClick={() => {
                                  const t = themeNote.undo!;
                                  saveTheme(t);
                                  setThemeNote({ text: `“${t.name}” is back.` });
                                }}
                              >
                                Undo
                              </button>
                            )}
                          </>
                        ) : myThemes.length >= MAX_THEMES && !making ? (
                          `You can keep up to ${MAX_THEMES} mixes. Delete one to make room.`
                        ) : making ? (
                          "Everything you change here shows on the page right away."
                        ) : null}
                      </p>
                    </Row>
                    )}
                    {draft.fs === "both" ? (
                      <Row label="Colors">
                        <p className={`${hint} !mt-0`}>{sayN("While Free spirit is on for both of you, he picks the colors for both of you himself, so there are no colors to choose. Turn Free spirit off, or to Just him, to choose again.")}</p>
                      </Row>
                    ) : (
                      <>
                    <Row label="Colors from" top guide="settings-colors">
                      <Seg
                        label="Colors taken from"
                        value={from}
                        onChange={(next) => setLook({ from: next })}
                        options={onlyYou ? [["work", "My recent work"], ["pick", "I'll pick"]] : [["work", "My recent work"], ["shoot", "Each shoot"], ["pick", "I'll pick"]]}
                        disabled={noWork ? ["work"] : []}
                      />
                      <p className={hint}>
                        {onlyYou
                          ? sayN(`${say("Free spirit is on for him, so he picks his own colors.")} ${noWork && from === "pick" ? "Choose your tab's color. My recent work opens up once a shoot has photos." : from === "work" ? "Pick a color from your shoots for your tab." : "Choose your tab's color."}`)
                          : noWork && from === "pick"
                            ? "My recent work opens up once a shoot has photos. Until then, choose any two colors."
                            : sayN(COLOR_HINT[from])}
                      </p>
                    </Row>
                    {from === "work" && !onlyYou && (
                      <Row label="Color for">
                        <div role="group" aria-label="Who to color" className="cc-seg">
                          {(["you", "comp"] as const).map((k) => (
                            <button key={k} type="button" aria-pressed={slot === k} onClick={() => setSlot(k)} className="inline-flex items-center gap-2">
                              <i aria-hidden className="h-4 w-4 rounded-[5px] ring-1 ring-black/15" style={{ background: k === "you" ? look.you : look.comp }} />
                              {k === "you" ? "Yours" : his}
                            </button>
                          ))}
                        </div>
                      </Row>
                    )}
                    {from === "pick" ? (
                      <Row label={onlyYou ? "Your color" : "Colors"}>
                        <div className="flex flex-wrap gap-2.5">
                          {squares.map((k) => (
                            <label key={k} className={well}>
                              <span aria-hidden className="h-8 w-8 rounded-[8px] ring-1 ring-black/10" style={{ background: look[k] }} />
                              <span className="flex flex-col leading-tight">
                                {k === "you" ? "Yours" : his}
                                <span className="font-mono fs-11.5 font-normal uppercase text-[var(--ink-muted)]">{look[k]}</span>
                              </span>
                              <input
                                type="color"
                                value={look[k]}
                                aria-label={k === "you" ? "Your color" : `${his} color`}
                                onChange={(e) => setLook({ [k]: e.target.value, from: "pick" })}
                                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                              />
                            </label>
                          ))}
                        </div>
                      </Row>
                    ) : (
                      <Row label="Shoots" top>
                        {palettes === null ? (
                          <p className={hint}>Looking at your shoots…</p>
                        ) : (
                          <ul className="flex flex-col gap-2">
                            {palettes.map((p) => (
                              <li key={p.id} className="flex items-center gap-3">
                                {/* eslint-disable-next-line @next/next/no-img-element -- the shoot's own thumbnail */}
                                <img src={p.thumb} alt="" className="h-9 w-9 shrink-0 rounded-[8px] object-cover" />
                                <span className="min-w-0 flex-1 truncate text-sm text-stone-700">{p.name}</span>
                                <span className="flex gap-1.5">
                                  {p.colors.map((c) => {
                                    const on = from === "work" && (slotNow === "you" ? look.you : look.comp) === c;
                                    return (
                                      <button
                                        key={c}
                                        type="button"
                                        disabled={from === "shoot"}
                                        aria-label={`${c} from ${p.name}, for ${slotNow === "you" ? "your tab" : say("him")}`}
                                        aria-pressed={on}
                                        onClick={() => pickColor(c)}
                                        className={`grid h-8 w-8 place-items-center rounded-[9px] ring-1 ring-black/10 transition-transform enabled:hover:scale-110 disabled:cursor-default ${
                                          on ? "outline outline-2 outline-offset-2 outline-[var(--ink)]" : ""
                                        }`}
                                        style={{ background: c }}
                                      >
                                        {on && <Check on={c} />}
                                      </button>
                                    );
                                  })}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </Row>
                    )}
                      </>
                    )}
                  </Group>
                </div>
              ),
            },
            {
              id: "look",
              title: "Look",
              content: (
                <div className="flex flex-col gap-3">
                  <Group title="The app">
                    <Row label="Appearance" top>
                      <Seg
                        label="Appearance"
                        value={draft.theme}
                        onChange={(theme) => change((s) => ({ ...s, theme }))}
                        options={[["auto", "Match device"], ["light", "Light"], ["dark", "Dark"], ["tool", "Match my editing app"]]}
                      />
                      <p className={hint}>
                        {draft.theme === "tool"
                          ? "The app takes the look of the editor each shoot came from. Other pages follow the editor you used last."
                          : draft.theme === "auto"
                            ? "Follows your computer or phone."
                            : `Always ${draft.theme}.`}
                      </p>
                      {draft.theme === "tool" && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <span className="text-sm text-stone-600">
                            Now matching <b className="font-medium text-stone-900">{EDITORS[editorNow(look)].name}</b>.
                          </span>
                          <select
                            aria-label="Editing app"
                            value={look.editor}
                            onChange={(e) => setLook({ editor: e.target.value as Look["editor"] })}
                            className="recessed min-h-10 rounded-md border border-[var(--field-edge)] px-2 text-sm text-stone-900 sm:min-h-8"
                          >
                            <option value="auto">The shoot&apos;s app</option>
                            {EDITOR_KEYS.map((k) => (
                              <option key={k} value={k}>
                                {EDITORS[k].name}
                              </option>
                            ))}
                          </select>
                          <Seg<EditorMode> label="Editor's look" value={look.editorMode} onChange={(editorMode) => setLook({ editorMode })} options={[["dark", "Editor in dark"], ["light", "Editor in light"]]} />
                        </div>
                      )}
                    </Row>
                  </Group>
                </div>
              ),
            },
            {
              id: "writing",
              title: "Writing",
              content: <WritingRulesSection />,
            },
            {
              id: "accessibility",
              title: "Accessibility",
              guide: "settings-tab-access",
              content: <AccessibilitySection />,
            },
            {
              id: "accounts",
              title: "Connections",
              content: (
                <div className="flex flex-col gap-3">
                  <Group>
                    <Row label="Export from" top>
                      <div className="flex flex-wrap gap-1.5">
                        {["Lightroom Classic", "DaVinci Resolve", "Browser upload"].map((t) => (
                          <span key={t} className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 px-2.5 py-1 fs-13 text-stone-700">
                            <i className="h-1.5 w-1.5 rounded-full bg-[var(--signal-ok)]" />
                            {t}
                          </span>
                        ))}
                      </div>
                      <div className="mt-2.5">
                        <ConnectEditingApp />
                      </div>
                      <ExportDraftsChoice />
                    </Row>
                    <Row label="Website" top>
                      <WebsiteRow />
                    </Row>
                    {/* Offered to clients who leave kind words on a review link: the same for every shoot. */}
                    {kindWords && (
                      <Row label="Google reviews" top>
                        <GoogleReviewLink />
                      </Row>
                    )}
                  </Group>
                  {/* Not part of Save: each account connects or disconnects at once. Hidden while direct posting is off. */}
                  {DIRECT_POSTING && <ConnectedAccounts />}
                </div>
              ),
            },
            {
              id: "app",
              title: "App",
              content: (
                <div className="flex flex-col gap-3">
                  <Group>
                    <Row label="Setup" guide="settings-setup">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={SETUP_PATH} className={smallBtn}>
                          Set up again
                        </Link>
                        <span className="fs-13 text-[var(--ink-muted)]">Every choice, one page at a time.</span>
                      </div>
                    </Row>
                    <Row label="Your voice">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href="/learning" className={smallBtn}>
                          Teach me
                        </Link>
                        <span className="fs-13 text-[var(--ink-muted)]">Samples of your work, habits, and how you sound.</span>
                      </div>
                    </Row>
                    <Row label="My words" top>
                      <MyWords field={field} hint={hint} smallBtn={smallBtn} />
                    </Row>
                    {!hosted && (
                      <Row label="Voice notes" top>
                        <TranscriptionSetting field={field} hint={hint} />
                      </Row>
                    )}
                  </Group>
                  {/* Plans exist only online. Not part of Save: the plans and billing are on their own page (/plan). */}
                  {hosted && <PlanSummary />}
                </div>
              ),
            },
          ]}
        />
      </div>


      {/*
        The save bar. With changes waiting it floats as a pill, narrower than the
        cards and the voice bar and centered with clear space around it, so its
        edges never line up with or graze another edge (no tangents). With
        nothing to save it sits still at the end of the page.
      */}
      <div
        role="region"
        aria-label="Save settings"
        data-companion-avoid=""
        className={`cc-float-save z-[3] mx-auto mt-6 flex w-fit max-w-[calc(100%-24px)] flex-wrap items-center justify-end gap-2 rounded-[18px] py-2 pl-4 pr-2 ${
          dirty || leaving
            ? "sticky bottom-[calc(var(--cc-dock-h)+20px)] border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-color)_92%,transparent)] shadow-[var(--shadow-float)] backdrop-blur-md"
            : ""
        }`}
      >
        {saveError && (
          <span role="alert" className="w-full text-sm text-red-700">
            {saveError}
          </span>
        )}
        {leaving && dirty ? (
          <>
            <span className="inline-flex items-center gap-2 text-sm font-medium text-stone-900" role="status">
              <i className="h-2 w-2 rounded-full bg-[var(--signal-miss)]" />
              Save your changes before you go?
            </span>
            <span className="w-2" />
            <button type="button" className={smallBtn} onClick={() => setLeaving(null)}>
              Keep editing
            </button>
            <button
              type="button"
              className={smallBtn}
              onClick={() => {
                discard();
                go(leaving);
              }}
            >
              Discard
            </button>
            <button
              type="button"
              className="accent-gradient inline-flex min-h-10 items-center rounded-[10px] px-3.5 text-sm font-semibold sm:min-h-8"
              onClick={() => {
                if (save()) go(leaving);
              }}
            >
              Save and go
            </button>
          </>
        ) : (
          <>
            <span className={`inline-flex items-center gap-2 text-sm ${dirty ? "font-medium text-stone-900" : justSaved ? "font-medium text-[var(--signal-ok)]" : "text-stone-600"}`} role="status">
              {dirty && <i className="h-2 w-2 rounded-full bg-[var(--signal-miss)]" />}
              {dirty ? (
                <>
                  <span className="hidden sm:inline">You have unsaved changes</span>
                  <span className="sm:hidden">Unsaved</span>
                </>
              ) : justSaved ? (
                "Settings saved"
              ) : (
                "All settings saved"
              )}
            </span>
            <span className="w-2" />
            {dirty && (
              <button type="button" className={smallBtn} onClick={discard}>
                Discard
              </button>
            )}
            <button
              type="button"
              disabled={!dirty}
              onClick={() => save()}
              title="Save settings (Cmd or Ctrl+S)"
              className="accent-gradient inline-flex min-h-10 items-center rounded-[10px] px-3.5 text-sm font-semibold disabled:opacity-45 disabled:saturate-50 sm:min-h-8"
            >
              {justSaved && !dirty ? "Saved" : "Save settings"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
