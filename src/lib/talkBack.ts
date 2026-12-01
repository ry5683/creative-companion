import { useEffect, useState } from "react";
import { stopTalking } from "./talk";

/**
 * Talk back: the companion says its replies out loud. On unless turned off,
 * remembered in this browser. Switched in the account menu ("Answer out
 * loud"); the voice bar follows the change straight away.
 */

const TALK_KEY = "cc-talk-back";
const TALK_EVENT = "cc-talk-back-change";

export function talkBackOn(): boolean {
  try {
    return window.localStorage.getItem(TALK_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setTalkBack(on: boolean): void {
  if (!on) stopTalking();
  try {
    window.localStorage.setItem(TALK_KEY, on ? "on" : "off");
  } catch {
    // Not remembered this time; still applies until the page closes.
  }
  window.dispatchEvent(new CustomEvent(TALK_EVENT, { detail: on }));
}

/** Whether talk back is on, kept current when it is switched anywhere. */
export function useTalkBack(): boolean {
  // On until the browser says otherwise, so the server and first render agree.
  const [on, setOn] = useState(true);
  useEffect(() => {
    const update = (event?: Event) => setOn(event instanceof CustomEvent ? event.detail === true : talkBackOn());
    update();
    window.addEventListener(TALK_EVENT, update);
    return () => window.removeEventListener(TALK_EVENT, update);
  }, []);
  return on;
}
