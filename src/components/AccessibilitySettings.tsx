"use client";

import { saveAccess, type Access } from "@/lib/access";
import { readMode, setCompanionMode } from "@/lib/companion/store";
import { HANDS_FREE_ENABLED, setHandsFree, useHandsFree } from "@/lib/handsFree";
import { setTalkBack, useTalkBack } from "@/lib/talkBack";
import { forThem, useLook } from "@/lib/look";
import { useAccess } from "@/lib/useAccess";
import { Group, hint, Row } from "./SettingsParts";
import { TextSize } from "./TextSize";
import { Named } from "./Named";
import { Seg } from "./ui";

/**
 * Settings > Accessibility: everything that makes the app easier to see,
 * hear, press and keep up with, grouped by need so people find theirs
 * quickly. Unlike the rest of Settings, each change is kept the moment you
 * make it (no Save): someone who needs bigger text shouldn't have to find
 * the Save button first. What each setting does is in lib/access.ts.
 *
 * The setup's accessibility step (SetupFlow.tsx) offers the most-needed of
 * these too.
 */

const ON_OFF: [string, string][] = [
  ["off", "Off"],
  ["on", "On"],
];

/** A two-way choice kept in lib/access: shown as Off/On (or the given words), saved at once. */
function Choice<K extends keyof Access>({
  name,
  value,
  set,
  options,
}: {
  name: string;
  value: Access[K];
  set: (v: Access[K]) => void;
  options: [Access[K], string][];
}) {
  return <Seg label={name} value={String(value)} onChange={(v) => set(options.find(([k]) => String(k) === v)![0])} options={options.map(([k, t]) => [String(k), t])} />;
}

export function AccessibilitySection() {
  const access = useAccess();
  const talkBack = useTalkBack();
  const handsFree = useHandsFree();
  /** Sentences about the companion follow He, she or they (Settings > Companion). */
  const pronoun = useLook().pronoun;
  const say = (text: string) => forThem(text, pronoun);
  const sayN = (text: string) => <Named text={say(text)} pronoun={pronoun} />;
  const set = <K extends keyof Access>(key: K) => (v: Access[K]) => saveAccess({ [key]: v } as Partial<Access>);

  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <Group title="Seeing">
        <Row label="Text size" top guide="settings-access">
          <TextSize />
          <p className={hint}>Every word in the app grows or shrinks together.</p>
        </Row>
        <Row label="Font" top>
          <Choice<"font"> name="Font" value={access.font} set={set("font")} options={[["usual", "Usual"], ["easy", "Easier to read"]]} />
          <p className={hint}>
            {access.font === "easy"
              ? "Atkinson Hyperlegible: made so letters that look alike (I, l and 1, or O and 0) are easy to tell apart. Helps with low vision and dyslexia."
              : "Try “Easier to read” for a font made for low vision and dyslexia."}
          </p>
        </Row>
        <Row label="Spacing" top>
          <Choice<"spacing"> name="Text spacing" value={access.spacing} set={set("spacing")} options={[["usual", "Usual"], ["roomy", "Roomier"]]} />
          <p className={hint}>Roomier puts more space between letters, words and lines, so lines are easier to follow.</p>
        </Row>
        <Row label="Contrast" top>
          <Choice<"contrast"> name="Contrast" value={access.contrast} set={set("contrast")} options={[["auto", "Match device"], ["more", "More contrast"]]} />
          <p className={hint}>
            {access.contrast === "more"
              ? "Gray words and edges turn darker, and see-through glass and film grain are gone."
              : "Turns to more contrast by itself when your computer or phone asks for it."}
          </p>
        </Row>
        <Row label="Colors" top>
          <Choice<"colors"> name="Status colors" value={access.colors} set={set("colors")} options={[["usual", "Usual"], ["safe", "Color-blind safe"]]} />
          <p className={hint}>
            Color-blind safe shows “all good” in blue and “needs you” in orange, which every kind of color vision can tell apart.
          </p>
        </Row>
        <Row label="Focus" top>
          <Choice<"focus"> name="Keyboard focus" value={access.focus} set={set("focus")} options={[["usual", "Usual"], ["bold", "Bold"]]} />
          <p className={hint}>Bold draws a thick ring around whatever the keyboard is on, so you never lose your place.</p>
        </Row>
      </Group>

      <div className="grid gap-3">
        <Group title="Hearing and speaking" note={say("Nothing here depends on sound: everything he says is also written on screen.")}>
          <Row label="Read aloud" top>
            <Seg label="Read aloud" value={access.readAloud ? "on" : "off"} onChange={(v) => saveAccess({ readAloud: v === "on" })} options={ON_OFF} />
            <p className={hint}>
              {sayN("He says everything he tells you out loud: his bubbles, his tips, and the tour.")}{" "}
              <a href="#companion-voice" className="font-medium text-[var(--ink)] underline underline-offset-2">
                {sayN("Pick his voice")}
              </a>{" "}
              in Companion.
            </p>
          </Row>
          <Row label="Answer out loud" top>
            <Seg label="Answer out loud" value={talkBack ? "on" : "off"} onChange={(v) => setTalkBack(v === "on")} options={ON_OFF} />
            <p className={hint}>{sayN("He says his replies when you talk to him.")}</p>
          </Row>
          {/* Hidden for now, with Always on (lib/handsFree.ts). */}
          {HANDS_FREE_ENABLED && (
            <Row label="Hands-free" top>
              <Seg label="Hands-free" value={handsFree ? "on" : "off"} onChange={(v) => setHandsFree(v === "on")} options={ON_OFF} />
              <p className={hint}>
                {sayN("After you tap your tab once, the mic opens again after each thing you say, so you can use the whole app by voice. Say “stop listening”, or just go quiet, to end.")}
              </p>
            </Row>
          )}
        </Group>

        <Group title="Moving and pressing">
          <Row label="Buttons" top>
            <Choice<"targets"> name="Button size" value={access.targets} set={set("targets")} options={[["usual", "Usual"], ["big", "Bigger"]]} />
            <p className={hint}>Bigger makes every button, tab and box at least 52 pixels each way, with bigger icons to match, easier to hit with a shaky hand or a big finger.</p>
          </Row>
          <Row label="Motion" top>
            <Seg
              label="Motion"
              value={access.motion}
              onChange={(motion) => {
                saveAccess({ motion });
                // Lively shows as Calm with less motion: tell him to look again.
                setCompanionMode(readMode());
              }}
              options={[["auto", "Match device"], ["less", "Less motion"]]}
            />
            <p className={hint}>
              {access.motion === "less"
                ? say("Pages change without sliding, nothing loops or bounces, and he stays in the bar (Lively shows as Calm).")
                : "Follows your computer or phone. Turn on Less motion to keep the app still whatever the device says."}
            </p>
          </Row>
          <Row label="Videos" top>
            <Choice<"videos"> name="Videos" value={access.videos} set={set("videos")} options={[["auto", "Play by themselves"], ["tap", "Wait for me"]]} />
            <p className={hint}>Wait for me keeps videos and TikTok previews still until you press play.</p>
          </Row>
          <Row label="Letter keys" top>
            <Seg label="One-letter shortcuts" value={access.keys ? "on" : "off"} onChange={(v) => saveAccess({ keys: v === "on" })} options={ON_OFF} />
            <p className={hint}>
              {access.keys
                ? "On a computer, A approves, C asks for a change and S skips. Turn these off if you use speech typing or tend to brush keys by accident."
                : say("Letters never approve or skip anything. Use the buttons, or tell him.")}
            </p>
          </Row>
        </Group>

        <Group title="Time">
          <Row label="Bubbles" top>
            <Seg label={say("How long his bubbles stay")} value={access.bubbles} onChange={(bubbles) => saveAccess({ bubbles })} options={[["normal", "Usual"], ["longer", "Longer"], ["longest", "Longest"]]} />
            <p className={hint}>
              {sayN(access.bubbles === "normal" ? "His tips stay up for 10 seconds." : access.bubbles === "longer" ? "His tips stay up for 20 seconds, and his short lines twice as long." : "His tips stay up for 30 seconds, and his short lines three times as long.")}{" "}
              Hovering a tip always holds it.
            </p>
          </Row>
        </Group>
        <p className="m-0 px-1 fs-13.5 leading-snug text-stone-600">Every change here is kept right away, on this device and every device you sign in on.</p>
      </div>
    </div>
  );
}
