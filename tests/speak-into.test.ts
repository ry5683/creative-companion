import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Dec 8: "Talk to me" on Teach me scrolled the page far down. Its dialog sat
 * inside a box whose fade-in animation stayed applied after it ended, and a
 * leftover transform makes "fixed" pop-ups fixed to that box, not the
 * screen. And: speaking instead of typing goes through one piece, VoiceNote,
 * where your square jumps up from the voice bar to listen.
 */
const css = readFileSync(join(__dirname, "../src/app/globals.css"), "utf8");
const components = join(__dirname, "../src/components");

/** The declarations of the rule for `selector` alone (the last one, past any shared group). */
function rule(selector: string): string {
  const at = css.lastIndexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  const open = css.indexOf("{", at);
  return css.slice(open + 1, css.indexOf("}", open));
}

describe("speaking instead of typing", () => {
  it("leaves no transform behind on content that fades in (it would trap dialogs)", () => {
    for (const selector of [".cc-loaded", ".cc-rise"]) {
      const animation = rule(selector).match(/animation:\s*([^;]+);/)?.[1] ?? "";
      expect(animation, selector).toContain("cc-rise-in");
      expect(animation, selector).not.toMatch(/\b(both|forwards)\b/);
    }
  });

  it("keeps the flying square steady through page changes and above dialogs", () => {
    const steady = css.slice(0, css.indexOf("view-transition-class: cc-steady"));
    expect(steady.slice(steady.lastIndexOf("}"))).toContain(".cc-you-visit");
    const z = Number(rule(".cc-you-visit").match(/z-index:\s*(\d+)/)?.[1]);
    // Feedback and Help are z-[55]; the idea-born burst (60) stays on top.
    expect(z).toBeGreaterThan(55);
    expect(z).toBeLessThan(60);
  });

  it("records only through VoiceNote (so every spot gets the flying square)", () => {
    const own = new Set(["VoiceNote.tsx", "VoiceBar.tsx", "useSpeakInto.ts"]);
    const files = readdirSync(components, { recursive: true }) as string[];
    for (const file of files) {
      if (!/\.tsx?$/.test(file) || own.has(file)) continue;
      const source = readFileSync(join(components, file), "utf8");
      expect(source.includes("new MediaRecorder("), file).toBe(false);
    }
  });
});
