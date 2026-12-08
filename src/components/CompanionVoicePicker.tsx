"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { reduceMotion, saveAccess } from "@/lib/access";
import { onSpeaking, prefetchSamples, preview, speaking, stopTalking } from "@/lib/talk";
import { useAccess } from "@/lib/useAccess";
import { switchGroup, VOICE_GROUPS, voiceColor, VOICES, voicesOf, type CompanionVoice } from "@/lib/voices";
import { smallBtn } from "./SettingsParts";
import { Seg } from "./ui";

/**
 * Which voice the companion speaks in (Settings > Companion, and the setup's
 * "Now me" step). Female, Male or Playful on top, then that group's voices
 * as cards, each with a few words on how it sounds.
 *
 * Tapping a card picks it and plays its try-out line at once (each group's
 * lines are loaded as it opens, see prefetchSamples in lib/talk.ts). While
 * one plays, its card shows a live wave in that voice's own color and the
 * other cards dim; tapping another switches to it straight away, and
 * tapping the playing one again starts it over. "Hear it" plays the one
 * picked; "Stop" stops it.
 */
export function CompanionVoicePicker() {
  const { voice } = useAccess();
  const now = useSyncExternalStore(onSpeaking, speaking, () => null);
  /** The card tapped, from the tap until its line ends: it shows as playing while its sound loads too. */
  const [asked, setAsked] = useState<CompanionVoice | null>(null);
  const live = useRef(true);
  const group = VOICES[voice].group;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      stopTalking();
    };
  }, []);
  // Load this group's try-outs before they're tapped, so they play at once.
  useEffect(() => {
    void prefetchSamples(voicesOf(group));
  }, [group]);

  const hear = async (choice: CompanionVoice) => {
    setAsked(choice);
    await preview(choice);
    // A newer tap took over: that one's card stays lit.
    if (live.current) setAsked((was) => (was === choice ? null : was));
  };
  const pick = (choice: CompanionVoice) => {
    saveAccess({ voice: choice });
    void hear(choice);
  };
  const stop = () => {
    stopTalking();
    setAsked(null);
  };
  const playing = now?.voice ?? asked;

  return (
    <div className="grid w-full max-w-xl justify-items-start gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Seg label="Kind of voice" value={group} onChange={(next) => pick(switchGroup(voice, next))} options={VOICE_GROUPS} />
        <button type="button" className={smallBtn} aria-pressed={!!playing} onClick={() => (playing ? stop() : void hear(voice))}>
          {playing ? "Stop" : "Hear it"}
        </button>
      </div>
      {/* The cards change with the group, so they fade in instead of swapping in a blink. */}
      <div key={group} role="group" aria-label={`${VOICE_GROUPS.find(([g]) => g === group)?.[1]} voices`} className="cc-appear-now grid w-full grid-cols-2 gap-1.5">
        {voicesOf(group).map((k) => {
          const on = k === voice;
          const sounding = playing === k;
          const dim = !!playing && !sounding;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              aria-describedby={sounding ? `voice-playing-${k}` : undefined}
              onClick={() => pick(k)}
              className={`relative grid min-h-12 content-center overflow-hidden rounded-[11px] border px-3 pb-4 pt-2 text-left transition-[opacity,background-color,border-color] duration-300 ${
                on ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--ground)]" : "border-[var(--line)] bg-[var(--surface-color)] text-[var(--ink)] hover:bg-stone-100"
              } ${dim ? "opacity-45" : "opacity-100"}`}
            >
              <span className="flex items-center gap-1.5">
                <i aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: voiceColor(k) }} />
                <span className="fs-14 font-medium leading-tight">{VOICES[k].label}</span>
              </span>
              <span className={`fs-12.5 leading-snug ${on ? "opacity-80" : "text-stone-600"}`}>{VOICES[k].note}</span>
              {sounding && (
                <>
                  <span id={`voice-playing-${k}`} className="sr-only">
                    Playing
                  </span>
                  <VoiceWave color={voiceColor(k)} analyser={now?.voice === k ? now.analyser : null} />
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The wave under a card while its voice plays, in that voice's color. With
 * ElevenLabs it follows the real sound; with the browser's own voice (which
 * gives no sound to read) it's a gentle made-up wave. With Less motion on
 * it stays still.
 */
function VoiceWave({ color, analyser }: { color: string; analyser: AnalyserNode | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const still = reduceMotion();
    const data = analyser ? new Uint8Array(analyser.fftSize) : null;
    let frame = 0;
    let level = still ? 0.6 : 0;
    const draw = (time: number) => {
      const w = (el.width = el.clientWidth * devicePixelRatio);
      const h = (el.height = el.clientHeight * devicePixelRatio);
      g.clearRect(0, 0, w, h);
      // How loud it is right now (0 to 1), eased so the wave doesn't flicker.
      let loud = 0.55;
      if (data && analyser) {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        loud = Math.min(1, Math.sqrt(sum / data.length) * 4);
      }
      if (!still) level += (loud - level) * 0.25;
      const t = still ? 0 : time / 1000;
      g.lineWidth = 2 * devicePixelRatio;
      g.lineCap = "round";
      g.strokeStyle = color;
      // Three soft waves on top of each other, the front one strongest.
      for (const [i, alpha] of [
        [2, 0.25],
        [1, 0.45],
        [0, 1],
      ] as const) {
        g.globalAlpha = alpha;
        g.beginPath();
        for (let x = 0; x <= w; x += 3) {
          const p = x / w;
          // Fades out at both ends so it sits softly in the card.
          const edge = Math.sin(Math.PI * p);
          const amp = (h / 2 - 2 * devicePixelRatio) * edge * (0.15 + level * 0.85);
          const y = h / 2 + amp * Math.sin(p * Math.PI * (3 + i) + t * (5 - i) + i);
          if (x === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [analyser, color]);
  return <canvas ref={canvas} aria-hidden className="cc-appear-now pointer-events-none absolute inset-x-0 bottom-0 h-3.5 w-full" />;
}
