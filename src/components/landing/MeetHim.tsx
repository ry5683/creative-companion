"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { companionPet, companionReact, companionSay } from "@/lib/companion/store";
import { closeTips } from "@/lib/companion/tips";
import { setCompanionExpression } from "@/lib/companion/mood";
import { onColor, strongOn } from "@/lib/look";
import { PRESET_MIXES, type ColorMix } from "@/lib/companion/themes";

/**
 * "Say hi": a few buttons that make the live companion do what he does in
 * the app, and color mixes to try on. The mixes only last while this page
 * is open: nothing is saved, and leaving puts the colors back.
 */

/** The mixes to try, by their names in Settings (lib/companion/themes.ts). */
const MIXES = ["cinema", "golden-hour", "blue-hour", "polaroid", "matcha", "lilac"];

/** What a mix changes: the two personal colors and what reads on them (as look.ts paints them). */
const PROPS = ["--you", "--on-you", "--comp", "--comp-strong", "--on-peri"];

const subscribeNothing = () => () => {};
let ownAtArrival: boolean | null = null;
/** Whether the page arrived in colors other than Cinema's (read once, before any mix is tried). */
function hasOwnColors(): boolean {
  if (ownAtArrival === null) {
    const comp = getComputedStyle(document.documentElement).getPropertyValue("--comp").trim().toLowerCase();
    const cinema = PRESET_MIXES.find((t) => t.id === "cinema")?.comp;
    ownAtArrival = !!comp && !!cinema && comp !== cinema;
  }
  return ownAtArrival;
}

export function MeetHim() {
  const mixes = MIXES.map((id) => PRESET_MIXES.find((t) => t.id === id)).filter((t): t is ColorMix => !!t);
  /** The mix picked here; null until one is. */
  const [picked, setMix] = useState<string | null>(null);
  // Cinema is everyone's colors to begin with, unless this browser has its own (someone who signed in here): then none is picked yet.
  const ownColors = useSyncExternalStore(subscribeNothing, hasOwnColors, () => false);
  const mix = picked ?? (ownColors ? null : "cinema");
  /** The page's own values before any mix (maybe the visitor's own colors), put back when you leave. */
  const before = useRef<Record<string, string> | null>(null);

  const restore = () => {
    const saved = before.current;
    if (!saved) return;
    const st = document.documentElement.style;
    for (const p of PROPS) {
      if (saved[p]) st.setProperty(p, saved[p]);
      else st.removeProperty(p);
    }
    before.current = null;
  };
  useEffect(() => restore, []);

  const tryMix = (id: string) => {
    const theme = mixes.find((t) => t.id === id);
    if (!theme) return;
    closeTips();
    setMix(id);
    // Every mix, Cinema too, paints its own pair (never the visitor's saved colors). Leaving the page puts those back.
    const st = document.documentElement.style;
    before.current ??= Object.fromEntries(PROPS.map((p) => [p, st.getPropertyValue(p)]));
    const dark = document.documentElement.classList.contains("dark");
    const strong = dark ? strongOn(theme.comp, "#121210", "#ffffff") : strongOn(theme.comp, "#ffffff", "#000000");
    st.setProperty("--you", theme.you);
    st.setProperty("--on-you", onColor(theme.you));
    st.setProperty("--comp", theme.comp);
    st.setProperty("--comp-strong", strong);
    st.setProperty("--on-peri", onColor(strong));
    companionReact("joy");
    companionSay(id === "cinema" ? "Cinema. My usual colors." : `${theme.name}. I like it.`, 2200);
  };

  const plays: { label: string; run: () => void }[] = [
    {
      label: "Say hello",
      run: () => {
        companionReact("joy");
        setCompanionExpression("happy", 4);
        companionSay("Hi. Nice to meet you.", 2200);
      },
    },
    { label: "Turn into a camera", run: () => companionPet({ type: "shape", noun: "camera" }) },
    { label: "Turn into a coffee cup", run: () => companionPet({ type: "shape", noun: "cup" }) },
    { label: "Show me your shapes", run: () => companionPet({ type: "parade", all: false }) },
    {
      label: "Do a barrel roll",
      run: () => {
        companionReact("barrelroll");
        setCompanionExpression("happy", 6);
        companionSay("Wooo. Barrel roll.", 2200);
      },
    },
  ];

  return (
    <div className="cc-lp-card cc-lp-meet">
      <div>
        <h3 className="cc-lp-h4" id="meet-play">
          Say hi
        </h3>
        <div className="cc-lp-chips" role="group" aria-labelledby="meet-play">
          {plays.map((p) => (
            <button
              key={p.label}
              type="button"
              className="cc-b cc-b-sm"
              onClick={() => {
                // His guide line makes way, so he's free to move and answer.
                closeTips();
                p.run();
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <h3 className="cc-lp-h4" id="meet-mix">
          Try a color mix
        </h3>
        <div className="cc-lp-mixes" role="radiogroup" aria-labelledby="meet-mix">
          {mixes.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={mix === t.id}
              className="cc-lp-mix"
              onClick={() => tryMix(t.id)}
            >
              <span className="cc-lp-mix-dots" aria-hidden>
                <i style={{ background: t.you }} />
                <i style={{ background: t.comp }} />
              </span>
              {t.name}
            </button>
          ))}
        </div>
        <p className="cc-lp-small">Just for a look. Nothing is saved.</p>
      </div>
    </div>
  );
}
