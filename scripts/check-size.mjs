// Keeps the code and the pages from quietly growing. Run by `npm run check`
// and by the Checks workflow on every pull request:
//
//   npm run size           files: no code file passes its line limit
//   npm run size -- pages  pages: how much each page downloads (after a build)
//
// The limits are in scripts/size-limits.json. A file that isn't listed there
// may have up to `newFile` lines. The listed ones were already longer when
// this check was added (December 2026): each has about 5% of room, and when
// one shrinks well below its number, lower it so it can't grow back.
//
// Over a limit? First look for something to remove or reuse, or a part that
// makes sense on its own in another file. Don't split a file only to pass.
// If the new code really belongs there, raise the number in the same change
// and say why in the pull request.

import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const limits = JSON.parse(readFileSync("scripts/size-limits.json", "utf8"));
const problems = [];

/** Lines in every code file git knows about, checked against its limit. */
function checkFiles() {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "src", "scripts"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(tsx?|m?js|css)$/.test(file) && existsSync(file));
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n").length - 1;
    const limit = limits.files[file] ?? limits.newFile;
    if (lines > limit) problems.push(`${file} has ${lines} lines, over its limit of ${limit}.`);
    else if (limits.files[file] && lines < limit * 0.85) {
      console.log(`${file} is down to ${lines} lines. Lower its limit (${limit}) in scripts/size-limits.json.`);
    }
  }
  for (const file of Object.keys(limits.files)) {
    if (!files.includes(file)) problems.push(`${file} is in scripts/size-limits.json but no longer exists. Remove it there.`);
  }
  console.log(`Checked the length of ${files.length} code files.`);
}

/** What a first visit to each page downloads (its scripts and styles, compressed as they are sent). */
function checkPages() {
  const pages = globSync(".next/server/app/**/*.html");
  if (pages.length === 0) {
    problems.push("No built pages found. Run `npm run build` first.");
    return;
  }
  const sizes = new Map();
  const kb = (file) => {
    if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(`.next/${file}`)).length / 1024);
    return sizes.get(file);
  };
  const weights = pages.map((page) => {
    // Old browsers alone load the "noModule" script, so it doesn't count.
    const html = readFileSync(page, "utf8").replace(/<script[^>]*\bnoModule\b[^>]*>/gi, "");
    const files = new Set([...html.matchAll(/\/_next\/(static\/[^"?\\]+\.(?:js|css))/g)].map((match) => match[1]));
    const total = Math.round([...files].reduce((sum, file) => sum + kb(file), 0));
    return { page: page.replace(".next/server/app", "").replace(/\.html$/, "").replace(/^\/index$/, "/"), total };
  });
  for (const { page, total } of weights) {
    const limit = limits.pagesKb[page] ?? limits.pageKb;
    if (total > limit) problems.push(`The page ${page} downloads ${total} KB of code, over its limit of ${limit} KB.`);
  }
  const heaviest = weights.sort((a, b) => b.total - a.total).slice(0, 5);
  console.log(`Checked ${pages.length} pages. Heaviest: ${heaviest.map(({ page, total }) => `${page} ${total} KB`).join(", ")}.`);
}

if (process.argv.includes("pages")) checkPages();
else checkFiles();

if (problems.length > 0) {
  console.error(`\n${problems.join("\n")}\n\nWhat to do is at the top of scripts/check-size.mjs.`);
  process.exit(1);
}
