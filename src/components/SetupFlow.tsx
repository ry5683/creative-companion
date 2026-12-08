"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { saveAccess } from "@/lib/access";
import { useAccess } from "@/lib/useAccess";
import { avatarFrom } from "@/lib/avatar";
import { companionReact, companionSay, readMode, readProfile, saveProfile, setCompanionMode, useCompanionMode, type CompanionMode, type Profile } from "@/lib/companion/store";
import { FS_EVENT, readFreeSpirit, setFreeSpirit, type FreeSpirit } from "@/lib/companion/mood";
import { PRESET_MIXES } from "@/lib/companion/themes";
import { HANDS_FREE_ENABLED, setHandsFree, useHandsFree } from "@/lib/handsFree";
import { readLook, saveLook, useLook, type Look, type Personality } from "@/lib/look";
import { markSetupDone } from "@/lib/setup";
import { setTalkBack, useTalkBack } from "@/lib/talkBack";
import { readThemeChoice, saveThemeChoice, type ThemeChoice } from "@/lib/theme";
import { ConnectEditingApp } from "./ConnectEditingApp";
import { TextSize } from "./TextSize";
import { CompanionVoicePicker } from "./CompanionVoicePicker";
import { TalkToMe } from "./TalkToMe";
import { Button, Seg } from "./ui";
import { seen as tourSeen, WALKTHROUGH_EVENT } from "./Walkthrough";

/**
 * The setup (/setup): the first thing someone new sees, before the tour.
 * One choice at a time, six short steps: you, him, colors, how the app
 * looks, what makes it easy on you, and how you talk (TalkToMe). Every choice shows at
 * once and is kept as it's made (the same settings as Settings, where they
 * can all be changed later). Skip setup leaves the defaults. Finishing, or
 * skipping, goes Home and starts the tour the first time.
 */

const STEPS = ["you", "him", "colors", "look", "easy", "voice"] as const;
type Step = (typeof STEPS)[number];

const TITLES: Record<Step, { title: string; sub: string }> = {
  you: { title: "Hi! Let's set things up", sub: "A few quick choices so the app feels like yours. You can change any of them later in Settings." },
  him: { title: "Now me", sub: "Give me a name and pick how I move around. I help just as much either way." },
  colors: { title: "Our colors", sub: "Your square and mine. The app's buttons and highlights follow them." },
  look: { title: "How the app looks", sub: "Light, dark, or the look of the editor you work in." },
  easy: { title: "Make it easy on you", sub: "Bigger words, reading aloud, less motion, more time to read." },
  voice: { title: "Last one: how you talk", sub: "Answer a few questions out loud, about your work and about anything else. I'll learn how you naturally talk and write your posts that way. Typing works too." },
};

const MODE_HINT: Record<CompanionMode, string> = {
  lively: "I fly around the app with you and come to whatever I want to point out.",
  calm: "I stay down in the bar, watch, and react.",
  quiet: "Just a small icon with my eyes closed. Tips show as cards on the page.",
};
const PERSONALITY_HINT: Record<Personality, string> = {
  curious: "I watch what you're doing and point things out early.",
  easy: "I rest more and move slowly.",
  playful: "I circle your square and do more loops.",
};
const FREE_HINT: Record<FreeSpirit, string> = {
  off: "You choose the colors for both squares.",
  him: "I pick my own colors and try on a new one every few minutes. You choose yours.",
  both: "I pick new colors for both of us every few minutes, so there's nothing to choose.",
};

const hint = "mt-1.5 fs-13.5 leading-snug text-stone-600";
const field =
  "w-full max-w-[320px] rounded-[11px] border-[1.5px] border-[var(--field-edge)] bg-[var(--ground)] px-3 py-[9px] text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--ink)] focus:outline-none";
const smallBtn = "inline-flex min-h-10 items-center rounded-[10px] border border-stone-200 px-3 text-sm font-medium text-stone-800 hover:bg-stone-100 sm:min-h-8";
const well =
  "relative inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--ground)] py-1.5 pl-1.5 pr-3 text-sm font-medium text-[var(--ink)] hover:border-[var(--ink-muted)] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--peri)]";

/** One question: its label above, the control, then a line about it. */
function Field({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="grid gap-2 border-t border-[var(--line)] py-4 first:border-t-0 first:pt-1">
      <span className="fs-15 font-semibold text-[var(--ink)]">{label}</span>
      <div className="min-w-0">{children}</div>
      {note && <p className={`${hint} !mt-0`}>{note}</p>}
    </div>
  );
}

const subscribeNothing = () => () => {};

/** Settings live in this browser, so the setup starts once the page is running. */
export function SetupFlow() {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  if (!mounted) return <p className="text-stone-600">Loading…</p>;
  return <Setup />;
}

function useFreeSpirit(): FreeSpirit {
  const [fs, setFs] = useState<FreeSpirit>(readFreeSpirit);
  useEffect(() => {
    const update = (e: Event) => setFs(e instanceof CustomEvent && e.detail ? (e.detail as FreeSpirit) : readFreeSpirit());
    window.addEventListener(FS_EVENT, update);
    return () => window.removeEventListener(FS_EVENT, update);
  }, []);
  return fs;
}

function Setup() {
  const router = useRouter();
  const [at, setAt] = useState(0);
  const step = STEPS[at];
  const heading = useRef<HTMLHeadingElement>(null);
  const [profile, setProfileState] = useState<Profile>(readProfile);
  const [photoError, setPhotoError] = useState("");
  const [theme, setThemeState] = useState<ThemeChoice>(readThemeChoice);
  const look = useLook();
  const mode = useCompanionMode();
  const fs = useFreeSpirit();
  const access = useAccess();
  const talkBack = useTalkBack();
  const handsFree = useHandsFree();
  const his = look.name ? `${look.name}’s` : "His";

  // Each new step: the heading takes focus, so a screen reader starts at the top and the page starts there too.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [at]);

  const setLook = (patch: Partial<Look>) => saveLook({ ...readLook(), ...patch });
  const setProfile = (p: Profile) => {
    if (saveProfile(p)) setProfileState(p);
    else setPhotoError("This browser couldn't keep that photo. Try a smaller one.");
  };

  /** Done (or skipped): Home, and the tour the first time. */
  const leave = (how: "done" | "skipped") => {
    markSetupDone(how);
    const tour = !tourSeen();
    router.push("/");
    if (tour) setTimeout(() => window.dispatchEvent(new Event(WALKTHROUGH_EVENT)), 900);
    else companionSay(how === "done" ? "All set. Settings has all of this any time." : "No problem. Settings has all of this any time.", 2600);
  };

  const next = () => {
    if (at < STEPS.length - 1) {
      setAt(at + 1);
      companionReact("nod");
    } else {
      companionReact("joy");
      leave("done");
    }
  };

  return (
    <div className="mx-auto max-w-[680px]">
      <header>
        <p className="cc-mono" aria-live="polite">
          Step {at + 1} of {STEPS.length}
        </p>
        <h1 ref={heading} tabIndex={-1} className="cc-h focus:outline-none">
          {TITLES[step].title}
        </h1>
        <p className="cc-sub">{TITLES[step].sub}</p>
        <ol aria-hidden className="mt-4 flex gap-1.5">
          {STEPS.map((s, i) => (
            <li key={s} className={`h-1.5 flex-1 rounded-full ${i <= at ? "bg-[var(--comp-strong)]" : "bg-[var(--line)]"}`} />
          ))}
        </ol>
      </header>

      <section data-guide="setup-step" aria-label={TITLES[step].title} className="glass mt-5 rounded-[20px] px-[18px] py-3">
        {step === "you" && (
          <>
            <Field label="What should I call you?">
              <input
                className={field}
                value={profile.name}
                maxLength={24}
                placeholder="Your first name"
                aria-label="Your name"
                autoComplete="given-name"
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              />
            </Field>
            <Field label="Your photo" note={photoError || "Optional. Shown on your post previews and in the top bar."}>
              <div className="flex flex-wrap items-center gap-2.5">
                {profile.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a small data URL made here
                  <img src={profile.photo} alt="" className="h-12 w-12 rounded-[12px] object-cover" />
                ) : (
                  <span className="grid h-12 w-12 place-items-center rounded-[12px] bg-[var(--you)] font-display text-lg font-bold text-[var(--on-you)]">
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
                        setPhotoError("");
                        setProfile({ ...readProfile(), photo: await avatarFrom(file) });
                        companionReact("joy");
                      } catch (err) {
                        setPhotoError(err instanceof Error ? err.message : "That photo couldn't be read.");
                      }
                    }}
                  />
                </label>
                {profile.photo && (
                  <button type="button" className={smallBtn} onClick={() => setProfile({ ...profile, photo: "" })}>
                    Remove
                  </button>
                )}
              </div>
            </Field>
          </>
        )}

        {step === "him" && (
          <>
            <Field label="My name">
              <input className={field} value={look.name} maxLength={16} placeholder="Give me a name" aria-label="Companion name" onChange={(e) => setLook({ name: e.target.value })} />
            </Field>
            <Field label="How I move around" note={access.motion === "less" && mode === "lively" ? `${MODE_HINT.lively} With Less motion on, I stay in the bar.` : MODE_HINT[mode]}>
              <Seg label="Mode" value={mode} onChange={(m) => setCompanionMode(m)} options={[["lively", "Lively"], ["calm", "Calm"], ["quiet", "Quiet"]]} />
            </Field>
            <Field label="My personality" note={`${PERSONALITY_HINT[look.personality]} Only how I move changes.`}>
              <Seg label="Personality" value={look.personality} onChange={(personality) => setLook({ personality })} options={[["curious", "Curious"], ["easy", "Easygoing"], ["playful", "Playful"]]} />
            </Field>
          </>
        )}

        {step === "colors" && (
          <>
            <Field label="Free spirit" note={FREE_HINT[fs]}>
              <Seg label="Free spirit" value={fs} onChange={(v) => setFreeSpirit(v)} options={[["off", "Off"], ["him", "Just him"], ["both", "Both of you"]]} />
            </Field>
            {fs === "off" && (
              <Field label="Pick a mix">
                <ul aria-label="Color mixes" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2 p-0">
                  {PRESET_MIXES.map((t) => {
                    const on = t.you === look.you.toLowerCase() && t.comp === look.comp.toLowerCase();
                    return (
                      <li key={t.id}>
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            setLook({ you: t.you, comp: t.comp, from: "pick" });
                            companionReact("joy");
                          }}
                          className={`flex w-full items-center gap-2 rounded-[12px] border px-2.5 py-2 text-left transition-colors ${
                            on ? "border-[var(--ink)] bg-[var(--ground)] shadow-[inset_0_0_0_1px_var(--ink)]" : "border-[var(--line)] hover:border-[var(--ink-muted)]"
                          }`}
                        >
                          <span aria-hidden className="relative block h-7 w-9 shrink-0">
                            <i className="absolute bottom-0 left-0 h-5 w-5 rounded-[6px] ring-1 ring-black/10" style={{ background: t.you }} />
                            <i className="absolute right-0 top-0 h-5 w-5 rounded-[6px] ring-1 ring-black/10" style={{ background: t.comp }} />
                          </span>
                          <b className="min-w-0 fs-13.5 font-semibold leading-tight text-[var(--ink)]">{t.name}</b>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Field>
            )}
            {fs !== "both" && (
              <Field label={fs === "him" ? "Your color" : "Or choose your own"} note="Buttons use a deeper shade if a color is too light to read on.">
                <div className="flex flex-wrap gap-2.5">
                  {(fs === "him" ? (["you"] as const) : (["you", "comp"] as const)).map((k) => (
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
              </Field>
            )}
          </>
        )}

        {step === "look" && (
          <>
            <Field
              label="Appearance"
              note={theme === "tool" ? "The app takes the look of the editor each shoot came from." : theme === "auto" ? "Follows your computer or phone." : `Always ${theme}.`}
            >
              <Seg
                label="Appearance"
                value={theme}
                onChange={(t) => {
                  if (saveThemeChoice(t)) setThemeState(t);
                  saveLook(readLook());
                }}
                options={[["auto", "Match device"], ["light", "Light"], ["dark", "Dark"], ["tool", "Match my editing app"]]}
              />
            </Field>
            <Field label="Lightroom or Resolve" note="Optional. Send finished shoots straight here from your editor. A browser upload always works too.">
              <ConnectEditingApp />
            </Field>
          </>
        )}

        {step === "easy" && (
          <>
            <Field label="Text size">
              <TextSize id="setup-text-size" />
            </Field>
            <Field label="Font" note={access.font === "easy" ? "A font made so letters that look alike are easy to tell apart. Helps with low vision and dyslexia." : "Try “Easier to read” for a font made for low vision and dyslexia."}>
              <Seg label="Font" value={access.font} onChange={(font) => saveAccess({ font })} options={[["usual", "Usual"], ["easy", "Easier to read"]]} />
            </Field>
            <Field label="Contrast" note={access.contrast === "more" ? "Gray words and edges turn darker, and nothing is see-through." : "Turns to more contrast by itself when your device asks for it."}>
              <Seg label="Contrast" value={access.contrast} onChange={(contrast) => saveAccess({ contrast })} options={[["auto", "Match device"], ["more", "More contrast"]]} />
            </Field>
            <Field label="Buttons" note="Bigger makes every button, box and icon larger and easier to hit.">
              <Seg label="Button size" value={access.targets} onChange={(targets) => saveAccess({ targets })} options={[["usual", "Usual"], ["big", "Bigger"]]} />
            </Field>
            <Field label="Read aloud" note="I say everything I tell you out loud: my bubbles, my tips, and the tour.">
              <Seg label="Read aloud" value={access.readAloud ? "on" : "off"} onChange={(v) => saveAccess({ readAloud: v === "on" })} options={[["off", "Off"], ["on", "On"]]} />
            </Field>
            <Field label="Answer out loud" note="I say my replies when you talk to me.">
              <Seg label="Answer out loud" value={talkBack ? "on" : "off"} onChange={(v) => setTalkBack(v === "on")} options={[["off", "Off"], ["on", "On"]]} />
            </Field>
            <Field label="My voice" note="How I sound when I talk to you. Pick one to hear it.">
              <CompanionVoicePicker />
            </Field>
            {/* Hidden for now, with Always on (lib/handsFree.ts). */}
            {HANDS_FREE_ENABLED && (
              <Field label="Hands-free" note="After you tap your square once, the mic opens again after each thing you say, so you can use the whole app by voice.">
                <Seg label="Hands-free" value={handsFree ? "on" : "off"} onChange={(v) => setHandsFree(v === "on")} options={[["off", "Off"], ["on", "On"]]} />
              </Field>
            )}
            <Field label="Motion" note={access.motion === "less" ? "Pages change without sliding, nothing loops or bounces, and I stay in the bar." : "Follows your computer or phone."}>
              <Seg
                label="Motion"
                value={access.motion}
                onChange={(motion) => {
                  saveAccess({ motion });
                  setCompanionMode(readMode());
                }}
                options={[["auto", "Match device"], ["less", "Less motion"]]}
              />
            </Field>
            <Field label="Time to read my bubbles" note={access.bubbles === "normal" ? "My tips stay up for 10 seconds." : access.bubbles === "longer" ? "My tips stay up for 20 seconds." : "My tips stay up for 30 seconds."}>
              <Seg label="How long my bubbles stay" value={access.bubbles} onChange={(bubbles) => saveAccess({ bubbles })} options={[["normal", "Usual"], ["longer", "Longer"], ["longest", "Longest"]]} />
            </Field>
            <p className="m-0 pt-3 fs-13.5 leading-snug text-[var(--ink-muted)]">More choices, like color-blind safe colors, roomier text and a bold keyboard ring, are in “Settings”, under “Accessibility”.</p>
          </>
        )}

        {step === "voice" && (
          <div className="py-2">
            <TalkToMe where="setup" />
            <p className="m-0 mt-5 border-t border-[var(--line)] pt-4 fs-13.5 leading-snug text-[var(--ink-muted)]">
              Rather show me things you&apos;ve written?{" "}
              <button
                type="button"
                className="font-medium text-[var(--ink)] underline underline-offset-2"
                onClick={() => {
                  markSetupDone("done");
                  router.push("/start");
                }}
              >
                Paste a few captions instead
              </button>
            </p>
          </div>
        )}
      </section>

      <div className="cc-actions mt-5">
        <button type="button" className="mr-auto text-sm font-medium text-[var(--ink-muted)] underline underline-offset-2 hover:text-[var(--ink)]" onClick={() => leave("skipped")}>
          Skip setup
        </button>
        {at > 0 && <Button onClick={() => setAt(at - 1)}>Back</Button>}
        <Button variant="primary" onClick={next}>
          {at === STEPS.length - 1 ? "Finish" : "Next"}
        </Button>
      </div>
    </div>
  );
}
