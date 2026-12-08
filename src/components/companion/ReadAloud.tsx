"use client";

import { useEffect, useRef } from "react";
import { ACCESS_EVENT, readAccess } from "@/lib/access";
import { onCompanionSay } from "@/lib/companion/store";
import { openTip, subscribeTips, tipState } from "@/lib/companion/tips";
import { stopTalking, talk } from "@/lib/talk";

/** What he says, ready to speak: no curly quotes or stray symbols, sentences ending cleanly. */
export function speakable(...parts: (string | undefined)[]): string {
  return parts
    .map((p) => (p ?? "").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((p) => (/[.!?…:]$/.test(p) ? p : `${p}.`))
    .join(" ");
}

/**
 * Read aloud (Settings > Accessibility): he says out loud whatever he tells
 * you, in the same voice as his spoken replies: the short lines in his
 * bubble, each tip or suggestion as it opens, and every tour stop. Lines he
 * repeats within a few seconds are said once. Turning it off stops him
 * mid-sentence.
 */
export function ReadAloud() {
  const last = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  useEffect(() => {
    const say = (text: string) => {
      if (!readAccess().readAloud || !text) return;
      const now = Date.now();
      if (text === last.current.text && now - last.current.at < 6000) return;
      last.current = { text, at: now };
      void talk(text);
    };
    const offSay = onCompanionSay((text) => say(speakable(text)));
    let shownKey: number | null = null;
    const offTips = subscribeTips(() => {
      const open = openTip(tipState());
      if (!open) {
        shownKey = null;
        return;
      }
      if (open.key === shownKey) return;
      shownKey = open.key;
      say(speakable(open.lead, open.tip.title, open.tip.text));
    });
    const onAccess = () => {
      if (!readAccess().readAloud) stopTalking();
    };
    window.addEventListener(ACCESS_EVENT, onAccess);
    return () => {
      offSay();
      offTips();
      window.removeEventListener(ACCESS_EVENT, onAccess);
    };
  }, []);
  return null;
}
