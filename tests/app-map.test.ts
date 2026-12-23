import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");
const map = readFileSync(path.join(ROOT, "docs/app-map.md"), "utf8");

/** Folders directly inside `dir` that hold something people can open (a `page.tsx` or a `route.ts`, at any depth). */
function foldersWith(dir: string, file: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => readdirSync(path.join(ROOT, dir, name), { recursive: true }).some((found) => path.basename(String(found)) === file));
}

/** docs/app-map.md is how someone who doesn't write code finds their way, so it has to stay true. */
describe("the app map", () => {
  it("only names files that exist", () => {
    const named = [...map.matchAll(/`((?:src|docs|supabase|tests|ios-shell)\/[^`\s]+|ios-shell\/|vercel\.json|capacitor\.config\.ts)`/g)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(40);
    expect(named.filter((file) => !existsSync(path.join(ROOT, file)))).toEqual([]);
  });

  it("lists every page", () => {
    // The whole name: `/settings` in the list must not count for a page called `/set`.
    const listed = (page: string) => map.includes(`\`/${page}\``) || map.includes(`\`/${page}/`);
    expect(foldersWith("src/app", "page.tsx").filter((page) => !listed(page))).toEqual([]);
  });

  it("lists every group of routes", () => {
    const doors = map.slice(map.indexOf("## Every door"));
    expect(foldersWith("src/app/api", "route.ts").filter((route) => !doors.includes(`\`${route}\``))).toEqual([]);
  });
});
