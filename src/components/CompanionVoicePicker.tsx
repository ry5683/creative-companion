"use client";

import { useEffect, useRef, useState } from "react";
import { saveAccess } from "@/lib/access";
import { companionName } from "@/lib/look";
import { stopTalking, talk } from "@/lib/talk";
import { useAccess } from "@/lib/useAccess";
import { sampleLine, switchGroup, VOICE_GROUPS, VOICES, voicesOf, type CompanionVoice } from "@/lib/voices";
import { smallBtn } from "./SettingsParts";
import { Seg } from "./ui";

/**
 * Which voice the companion speaks in (Settings > Accessibility, and the
 * setup's accessibility step). Female, Male or Playful on top, then that
 * group's voices as a grid of cards, each with a few words on how it
 * sounds. Picking one saves it at once and he says a line in it, so you
 * hear the difference right away; "Hear it" says it again.
 * The voices themselves are listed in lib/voices.ts.
 */
export function CompanionVoicePicker() {
  const { voice } = useAccess();
  const [playing, setPlaying] = useState(false);
  const live = useRef(true);
  /** Which try-out is the newest, so an older one ending early doesn't flip the button back. */
  const tries = useRef(0);
  useEffect(
    () => () => {
      live.current = false;
      stopTalking();
    },
    [],
  );

  const hear = async (choice: CompanionVoice) => {
    const mine = ++tries.current;
    setPlaying(true);
    await talk(sampleLine(choice, companionName()), choice);
    if (live.current && mine === tries.current) setPlaying(false);
  };
  const pick = (choice: CompanionVoice) => {
    saveAccess({ voice: choice });
    void hear(choice);
  };
  const group = VOICES[voice].group;

  return (
    <div className="grid w-full max-w-xl justify-items-start gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Seg label="Kind of voice" value={group} onChange={(next) => pick(switchGroup(voice, next))} options={VOICE_GROUPS} />
        <button
          type="button"
          className={smallBtn}
          aria-pressed={playing}
          onClick={() => {
            if (playing) {
              tries.current += 1;
              stopTalking();
              setPlaying(false);
            } else void hear(voice);
          }}
        >
          {playing ? "Stop" : "Hear it"}
        </button>
      </div>
      {/* The cards change with the group, so they fade in instead of swapping in a blink. */}
      <div key={group} role="group" aria-label={`${VOICE_GROUPS.find(([g]) => g === group)?.[1]} voices`} className="cc-appear-now grid w-full grid-cols-2 gap-1.5">
        {voicesOf(group).map((k) => {
          const on = k === voice;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              onClick={() => pick(k)}
              className={`grid min-h-12 content-center rounded-[11px] border px-3 py-2 text-left transition-colors duration-200 ${
                on ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--ground)]" : "border-[var(--line)] bg-[var(--surface-color)] text-[var(--ink)] hover:bg-stone-100"
              }`}
            >
              <span className="fs-14 font-medium leading-tight">{VOICES[k].label}</span>
              <span className={`fs-12.5 leading-snug ${on ? "opacity-80" : "text-stone-600"}`}>{VOICES[k].note}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
