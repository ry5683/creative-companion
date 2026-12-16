import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Ryan's rule (Dec 7): a new screen never shows until the old one is gone.
 * Two pages fading through each other looked messy, so every leaving picture
 * must finish within --vt-out, and every arriving one must wait that long.
 */
const css = readFileSync(join(__dirname, "../src/app/globals.css"), "utf8");

/** The declarations of the first rule that lists `selector` (alone or in a group). */
function rule(selector: string): string {
  const at = css.indexOf(selector);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  const open = css.indexOf("{", at);
  return css.slice(open + 1, css.indexOf("}", open));
}

const SCREENS = ["cc-pane"];
const PAGE = "html[data-cc-page-change]";

describe("page transitions", () => {
  it("keeps the leave short and named", () => {
    expect(css).toMatch(/--vt-out:\s*\d+ms/);
    expect(css).toMatch(/--vt-in:\s*\d+ms/);
  });

  for (const name of SCREENS) {
    it(`${name}: the old screen ends hidden within --vt-out`, () => {
      const old = rule(`::view-transition-old(.${name})`);
      expect(old).toMatch(/var\(--vt-out\)[^,;]*both cc-vt-out/);
      expect(old).not.toMatch(/var\(--vt-in\)/);
    });
    it(`${name}: the new screen waits for --vt-out before showing`, () => {
      const fresh = rule(`::view-transition-new(.${name})`);
      const animations = fresh.slice(fresh.indexOf("animation:")).split(/[,;]/).filter((a) => /cc-vt-/.test(a));
      expect(animations.length).toBeGreaterThan(0);
      for (const a of animations) expect(a).toMatch(/var\(--vt-in\) var\(--ease-arrive\) var\(--vt-out\) both/);
    });
  }

  it("pages leave and arrive as the window's picture, one after the other", () => {
    expect(rule(`${PAGE}::view-transition-old(root)`)).toMatch(/var\(--vt-out\)[^,;]*both cc-vt-out/);
    expect(rule(`${PAGE}::view-transition-new(root)`)).toMatch(/var\(--vt-in\) var\(--ease-arrive\) var\(--vt-out\) both cc-vt-fade/);
    for (const type of ["nav-forward", "nav-back"]) {
      expect(css).toContain(`${PAGE}:active-view-transition-type(${type})::view-transition-old(root)`);
      expect(css).toContain(`${PAGE}:active-view-transition-type(${type})::view-transition-new(root)`);
    }
  });

  it("never pictures a whole page: iPhone Safari can't draw a long one and leaves it under the next page", () => {
    const motion = readFileSync(join(__dirname, "../src/components/PageMotion.tsx"), "utf8");
    expect(motion).toMatch(/<ViewTransition enter="none" exit="none" default="none">/);
    expect(motion).toMatch(/data-cc-page-change/);
  });

  it("content that can be taller than the screen swaps with plain CSS, never a view transition picture", () => {
    const read = (f: string) => readFileSync(join(__dirname, `../src/components/${f}`), "utf8");
    // A draft, a post preview, a setup step: each can run past the bottom of a phone.
    expect(read("sections.tsx")).toMatch(/<PaneSwap id=\{active\}>/);
    expect(read("PostPreview.tsx")).toMatch(/<PaneSwap id=\{`\$\{current\}:\$\{view\}`\}/);
    expect(read("SetupFlow.tsx").match(/<PaneSwap id=\{step\}/g)).toHaveLength(2);
    expect(rule(".cc-swap-leave")).toMatch(/var\(--vt-out\)[^,;]*both cc-vt-out/);
    // The arrival never stays applied, so it can't become the frame for a dialog inside it.
    expect(rule(".cc-swap-arrive")).not.toMatch(/\bboth\b|forwards/);
  });

  it("reduced motion: no slide, and still one screen at a time", () => {
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {\n  ::view-transition-group(*)"));
    expect(reduced).toMatch(/::view-transition-old\(\*\) \{\s*animation: (\d+)ms linear both cc-vt-out/);
    const out = Number(/::view-transition-old\(\*\) \{\s*animation: (\d+)ms/.exec(reduced)![1]);
    const delay = Number(/::view-transition-new\(\*\) \{\s*animation: \d+ms linear (\d+)ms/.exec(reduced)![1]);
    expect(delay).toBeGreaterThanOrEqual(out);
  });

  it("the voice bar and companion keep their own live layer on top", () => {
    expect(rule("::view-transition-old(.cc-steady)")).toMatch(/display:\s*none/);
    const vt = readFileSync(join(__dirname, "../src/components/VoiceContext.tsx"), "utf8");
    expect(vt).toMatch(/className="cc-voice-dock /);
  });

  it("a new screen waits, invisible, until it settles, then fades in", () => {
    expect(rule(".cc-page[data-waiting]")).toMatch(/opacity:\s*0/);
    const motion = readFileSync(join(__dirname, "../src/components/PageMotion.tsx"), "utf8");
    expect(motion).toMatch(/whenPageSettles/);
    // The first screen of a visit (painted by the server) is never hidden.
    expect(motion).toMatch(/typeof window !== "undefined" && shownOnce/);
  });

  it("screens with an id in the address count going to another of the same kind as a new screen", () => {
    for (const page of ["projects/[id]", "results/[metric]", "results/post/[id]"]) {
      expect(readFileSync(join(__dirname, `../src/app/${page}/page.tsx`), "utf8")).toMatch(/<SameKindPageMotion>/);
    }
  });

  it("every screen is wrapped in PageMotion (except redirects and the landing page)", () => {
    const app = join(__dirname, "../src/app");
    const pages: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (f === "page.tsx") pages.push(p);
      }
    };
    walk(app);
    const missing = pages
      .filter((p) => !/PageMotion/.test(readFileSync(p, "utf8")))
      .filter((p) => !/redirect\(/.test(readFileSync(p, "utf8")))
      .map((p) => p.slice(app.length))
      // The landing page is a page of its own for visitors, not a screen of the app.
      .filter((p) => p !== "/welcome/page.tsx")
      // The new Home brings its own motion (new-home.css), as it does at "/" when on for everyone.
      .filter((p) => p !== "/new-home/page.tsx");
    expect(missing).toEqual([]);
  });
});
