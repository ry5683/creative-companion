// Finds styles nothing uses any more, which `knip` can't see. Part of
// `npm run unused`, so it runs in `npm run check` and on every pull request.
//
// It lists each class name and movement (@keyframes) in the style files whose
// name appears nowhere in the pages' code. Names built from parts, such as
// `cc-mood-${mood}`, count as used when their beginning matches.
//
// If it finds one: delete that style. When the name sits in a list with
// others, such as `:not(:is(.old, .card) *)`, take out only the name. Then
// look at the pages that use the rest, with everything on them opened.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "src", "public"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => /\.(tsx?|css|html|js)$/.test(file) && existsSync(file));
const read = (file) => readFileSync(file, "utf8");
const styles = files.filter((file) => file.endsWith(".css"));
const code = files.filter((file) => !file.endsWith(".css")).map(read).join("\n");
const css = styles.map((file) => read(file).replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");

const words = new Set(code.match(/[\w-]+/g));
const beginnings = [...code.matchAll(/([\w-]*-)\$\{/g)].map((match) => match[1]).filter((start) => start.length > 3);
// A page change's own names (`view-transition-class: cc-steady`) are given out in the style files.
for (const [, name] of css.matchAll(/view-transition-class:\s*([\w-]+)/g)) words.add(name);
const inCode = (name) => words.has(name) || beginnings.some((start) => name.startsWith(start));

const problems = [];
const classes = new Set([...css.replace(/url\("[^"]*"\)|"[^"\n]*"/g, "").matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((match) => match[1]));
for (const name of classes) if (!inCode(name)) problems.push(`The style .${name} isn't used by any page.`);
for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) {
  const uses = css.match(new RegExp(`(?<![\\w-])${name}(?![\\w-])`, "g")).length;
  if (uses < 2 && !inCode(name)) problems.push(`The movement ${name} isn't used by any style.`);
}

if (problems.length > 0) {
  console.error(`${problems.join("\n")}\n\nWhat to do is at the top of scripts/check-styles.mjs.`);
  process.exit(1);
}
console.log(`Every one of the ${classes.size} styles is used.`);
