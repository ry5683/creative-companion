import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import luaparse from "luaparse";
import { describe, expect, it } from "vitest";

const dir = path.resolve("lightroom/CreativeCompanion.lrplugin");
const files = readdirSync(dir).filter((f) => f.endsWith(".lua"));
const read = (file: string) => readFileSync(path.join(dir, file), "utf8");

describe("the Lightroom Classic plugin", () => {
  it("is valid Lua 5.1, the version Lightroom runs", () => {
    expect(files.length).toBeGreaterThan(8);
    for (const file of files) expect(() => luaparse.parse(read(file), { luaVersion: "5.1" }), file).not.toThrow();
  });

  it("points every menu item and its settings at files that exist", () => {
    const info = read("Info.lua");
    const named = [...info.matchAll(/(?:file|LrPluginInfoProvider)\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(4);
    for (const file of named) expect(files, file).toContain(file);
  });

  it("loads only modules it has", () => {
    for (const file of files) {
      for (const [, name] of read(file).matchAll(/require\s*\(?\s*"([^"]+)"/g)) expect(files, `${file} requires ${name}`).toContain(`${name}.lua`);
    }
  });

  it("holds no keys, talks to the companion over HTTPS by default, and never sends RAW files", () => {
    for (const file of files) {
      const source = read(file);
      expect(/sb_secret_|sb_publishable_|SUPABASE|ANTHROPIC|ELEVENLABS/.test(source), file).toBe(false);
    }
    expect(read("Settings.lua")).toContain('DEFAULT_SITE = "https://creative-companion.app"');
    const upload = read("Upload.lua");
    expect(upload).toContain('LR_format = "JPEG"');
    expect(upload).toContain("LR_removeLocationMetadata = true");
    expect(upload).toContain("LR_size_maxHeight = edge");
    expect(read("Session.lua")).toContain("MAX_UPLOADS = 12");
  });
});
