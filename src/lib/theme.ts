import { prefsTouched } from "@/lib/prefsSync";
import { ACCESS_SCRIPT } from "@/lib/access";
import { LANDING_PATH } from "@/lib/publicPages";

/**
 * Light, dark, "auto" (follow the device), or "tool" (match the editing app
 * each shoot came from; see lib/look.ts). The choice is kept in this browser
 * only. THEME_SCRIPT runs before the page paints, so a dark page never
 * flashes white first, and your own colors (or your editor's greys) are
 * there from the first frame: it replays what lib/look's paint() left in
 * localStorage under "cc-paint". It also puts the text size and Less motion
 * on <html> (lib/access.ts). The landing page (LANDING_PATH) skips the
 * saved look and theme: everyone starts on Cinema, following the device.
 */

export type ThemeChoice = "auto" | "light" | "dark" | "tool";

export const THEME_KEY = "cc-theme";

export const THEME_SCRIPT = `(function(){try{var r=document.documentElement,t=localStorage.getItem("${THEME_KEY}"),m=window.matchMedia("(prefers-color-scheme: dark)").matches,p=null,l=location.pathname==="${LANDING_PATH}";if(l)t=null;else try{p=JSON.parse(localStorage.getItem("cc-paint")||"null")}catch(e){}var d=t==="dark"||(t!=="light"&&t!=="tool"&&m);if(p&&t==="tool"&&p.editor)d=p.mode==="dark";r.classList.toggle("dark",d);if(p){var v=Object.assign({},t==="tool"&&p.editor?p.editor:{},d?p.dark:p.light);for(var k in v)r.style.setProperty(k,v[k])}try{if(sessionStorage.getItem("cc-sample-reset")){r.setAttribute("data-cc-reset","");setTimeout(function(){r.removeAttribute("data-cc-reset")},4000)}}catch(e){}${ACCESS_SCRIPT}}catch(e){}})();`;

/**
 * The page's ground color, inline in <head>, so a page that is loading
 * (opening the installed app, a reload after an update) is never white for a
 * moment: the window shows cream, or near-black in dark mode, from the first
 * frame. --ground is your own colors when THEME_SCRIPT has set them; the
 * fallbacks match globals.css. color-scheme makes the browser's own
 * scrollbars and overscroll follow too.
 */
export const FIRST_PAINT_CSS = `html{background-color:var(--ground,#f4f1ea);color-scheme:light}html.dark{background-color:var(--ground,#121210);color-scheme:dark}`;

export function readThemeChoice(): ThemeChoice {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === "light" || value === "dark" || value === "tool" ? value : "auto";
  } catch {
    return "auto";
  }
}

/** Remembers a choice; false when this browser couldn't. Call lib/look's paint() to show it. */
export function saveThemeChoice(choice: ThemeChoice): boolean {
  try {
    const was = window.localStorage.getItem(THEME_KEY);
    if (choice === "auto") window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
    if (was !== window.localStorage.getItem(THEME_KEY)) prefsTouched();
    return true;
  } catch {
    return false;
  }
}
