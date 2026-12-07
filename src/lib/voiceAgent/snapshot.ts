import type { Control, PageSnapshot } from "./plan";

/**
 * The page as the companion is told about it: every control you could tap
 * or type into, with what it says, its state and the section it's in. Each
 * gets a short ref (data-cc-ref) so a plan can point back at it. Browser only.
 */

const SELECTOR = [
  "button",
  "a[href]",
  "summary",
  "select",
  "textarea",
  "input:not([type=hidden]):not([type=file])",
  "[role=tab]",
  "[role=menuitem]",
  "[role=menuitemradio]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=option]",
  "[contenteditable=true]",
].join(",");

const squash = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function nameOf(el: HTMLElement): string {
  const aria = el.getAttribute("aria-label");
  if (aria) return squash(aria);
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const text = by
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.innerText ?? "")
      .join(" ");
    if (squash(text)) return squash(text);
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const label = el.labels?.[0]?.innerText;
    if (squash(label)) return squash(label);
    if ("placeholder" in el && el.placeholder) return squash(el.placeholder);
  }
  return squash(el.innerText || el.getAttribute("title") || (el as HTMLInputElement).value || "");
}

function kindOf(el: HTMLElement): Control["kind"] {
  const role = el.getAttribute("role");
  if (role === "tab") return "tab";
  if (role === "menuitem" || role === "menuitemradio" || role === "option") return "menuitem";
  if (role === "switch") return "switch";
  if (role === "checkbox") return "checkbox";
  if (role === "radio") return "radio";
  if (el instanceof HTMLSelectElement) return "select";
  if (el instanceof HTMLTextAreaElement || el.isContentEditable) return "textarea";
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox") return "checkbox";
    if (el.type === "radio") return "radio";
    if (el.type === "color") return "color";
    if (["button", "submit", "reset"].includes(el.type)) return "button";
    return "text";
  }
  if (el instanceof HTMLAnchorElement) return "link";
  if (el.hasAttribute("aria-pressed")) return "toggle";
  return "button";
}

function stateOf(el: HTMLElement): string | undefined {
  const pressed = el.getAttribute("aria-pressed") ?? el.getAttribute("aria-checked") ?? el.getAttribute("aria-selected");
  if (pressed === "true") return "on";
  if (pressed === "false") return "off";
  if (el.getAttribute("aria-current")) return "current";
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) return el.checked ? "on" : "off";
  if (el instanceof HTMLSelectElement) return squash(el.selectedOptions[0]?.text);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value ? `text: ${el.value.slice(0, 160)}` : "empty";
  if (el.isContentEditable) return `text: ${squash(el.innerText).slice(0, 160)}`;
  if ((el as HTMLButtonElement).disabled) return "disabled";
  return undefined;
}

/** The heading, group or row label a control sits under. */
function sectionOf(el: HTMLElement, headings: HTMLElement[]): string | undefined {
  const group = el.closest<HTMLElement>("[role=group][aria-label], [role=radiogroup][aria-label], [role=tablist][aria-label], [role=menu][aria-label], fieldset, [role=dialog][aria-label]");
  const row = el.closest<HTMLElement>("[data-row]")?.querySelector<HTMLElement>("[data-row-label]");
  const label = row ? squash(row.innerText) : group ? squash(group.getAttribute("aria-label") || group.querySelector("legend")?.textContent) : "";
  // The last heading before it on the page.
  let heading = "";
  for (const h of headings) {
    if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) heading = squash(h.innerText);
    else break;
  }
  return [heading, label].filter(Boolean).join(" › ") || undefined;
}

let counter = 0;

/** Lists the page's controls (just the open dialog's, when one is open) and tags each with its ref. */
export function snapshot(): PageSnapshot {
  document.querySelectorAll("[data-cc-ref]").forEach((el) => el.removeAttribute("data-cc-ref"));
  counter = 0;
  const dialog = [...document.querySelectorAll<HTMLElement>("[aria-modal=true], [role=dialog][data-open], [role=alertdialog]")].find(
    (d) => d.getClientRects().length > 0 && !d.closest(".cc-bubble"),
  );
  const root: ParentNode = dialog ?? document;
  const headings = [...root.querySelectorAll<HTMLElement>("h1, h2, h3, h4, legend")].filter((h) => h.getClientRects().length > 0);
  const controls: Control[] = [];
  const seen = new Set<Element>();
  for (const el of root.querySelectorAll<HTMLElement>(SELECTOR)) {
    if (controls.length >= 220) break;
    if (seen.has(el)) continue;
    seen.add(el);
    // Not the voice bar itself, nothing hidden, inert or put away.
    if (el.closest("[data-voice-bar], [inert], [aria-hidden=true]")) continue;
    if (el.closest(".cc-bubble") && !el.closest(".cc-bubble[data-on]")) continue;
    const rects = el.getClientRects();
    if (!rects.length) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden") continue;
    // A color well's input is invisible on purpose (opacity 0): it still counts.
    if (style.opacity === "0" && !(el instanceof HTMLInputElement && el.type === "color")) continue;
    const name = nameOf(el);
    if (!name && kindOf(el) !== "text" && kindOf(el) !== "textarea") continue;
    const ref = `e${++counter}`;
    el.setAttribute("data-cc-ref", ref);
    const r = rects[0];
    const control: Control = { ref, kind: kindOf(el), name: name.slice(0, 120) };
    const state = stateOf(el);
    if (state) control.state = state;
    const section = sectionOf(el, headings);
    if (section) control.section = section.slice(0, 80);
    if (el instanceof HTMLSelectElement) control.options = [...el.options].map((o) => squash(o.text)).slice(0, 30);
    if (r.bottom < 0 || r.top > innerHeight) control.hidden = true;
    controls.push(control);
  }
  const context: string[] = [];
  const said = document.querySelector(".cc-bubble[data-on] .cc-bubble-title, [data-tour-bubble] .cc-bubble-title");
  if (said) context.push(`The companion's bubble says: ${squash(said.textContent)}`);
  if (dialog) context.push(`A dialog is open: ${squash(dialog.getAttribute("aria-label") || dialog.querySelector("h1,h2,h3")?.textContent)}`);
  for (const h of headings.slice(0, 18)) context.push(`${h.tagName.toLowerCase()}: ${squash(h.innerText).slice(0, 120)}`);
  const title = squash(document.querySelector("main h1, h1")?.textContent);
  return { path: location.pathname + location.search, title, controls, context };
}

/** The element a ref points to, or null when it's gone. */
export function byRef(ref: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-cc-ref="${CSS.escape(ref)}"]`);
}
