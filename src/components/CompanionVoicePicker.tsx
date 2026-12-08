"use client";

import { useEffect, useRef, useState } from "react";
import { saveAccess } from "@/lib/access";
import { companionName } from "@/lib/look";
import { stopTalking, talk } from "@/lib/talk";
import { useAccess } from "@/lib/useAccess";
import { sampleLine, switchWho, VOICES, voicesOf, type CompanionVoice } from "@/lib/voices";
import { smallBtn } from "./SettingsParts";
import { Seg } from "./ui";

/**
 * Which voice the companion speaks in (Settings > Accessibility, and the
 * setup's accessibility step): female or male, then warm, brighter or
 * deeper, or British. Picking one saves it at once and he says a line in
 * it, so you hear the difference right away; "Hear it" says it again.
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
  const who = VOICES[voice].who;

  return (
    <div className="grid justify-items-start gap-2">
      <Seg
        label="Female or male voice"
        value={who}
        onChange={(next) => pick(switchWho(voice, next))}
        options={[
          ["her", "Female"],
          ["him", "Male"],
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        {/* Its voices change with Female or Male, so they fade in instead of swapping in a blink. */}
        <Seg key={who} className="cc-appear-now" label="Kind of voice" value={voice} onChange={pick} options={voicesOf(who).map((k) => [k, VOICES[k].label])} />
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
    </div>
  );
}
