import { readdirSync, readFileSync } from "node:fs";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LocalStorage, assertKey, dataDir, type Storage } from "@/lib/storage";
import { useTempDataDir } from "./helpers";

describe("local storage", () => {
  useTempDataDir();
  const storage: Storage = new LocalStorage();

  it("reads back what it wrote, and returns null for keys that were never written", async () => {
    expect(await storage.readJson("projects/missing.json")).toBeNull();
    await storage.writeJson("projects/a.json", { id: "a" });
    expect(await storage.readJson("projects/a.json")).toEqual({ id: "a" });
    // Same layout as before the interface existed: one file per key.
    expect(JSON.parse(readFileSync(path.join(dataDir(), "projects", "a.json"), "utf8"))).toEqual({ id: "a" });
  });

  it("lists the documents under a prefix and skips unreadable ones", async () => {
    expect(await storage.listJson("projects")).toEqual([]);
    await storage.writeJson("projects/a.json", { id: "a" });
    await storage.writeJson("projects/b.json", { id: "b" });
    await writeFile(path.join(dataDir(), "projects", "broken.json"), "{ not json");
    await writeFile(path.join(dataDir(), "projects", "notes.txt"), "ignored");
    const ids = (await storage.listJson<{ id: string }>("projects")).map((p) => p.id).sort();
    expect(ids).toEqual(["a", "b"]);
  });

  it("stores photos as bytes and removes a key or a whole prefix", async () => {
    expect(await storage.readBlob("uploads/p/x.jpg")).toBeNull();
    await storage.writeBlob("uploads/p/x.jpg", Buffer.from("jpeg"), "image/jpeg");
    await storage.writeBlob("uploads/p/y.jpg", Buffer.from("jpeg2"), "image/jpeg");
    expect((await storage.readBlob("uploads/p/x.jpg"))?.toString()).toBe("jpeg");
    await storage.remove("uploads/p/x.jpg");
    await storage.remove("uploads/p/never-there.jpg");
    expect(await storage.readBlob("uploads/p/x.jpg")).toBeNull();
    await storage.removeAll("uploads/p");
    expect(await storage.readBlob("uploads/p/y.jpg")).toBeNull();
  });

  it("still throws on a document that exists but cannot be read", async () => {
    await mkdir(path.join(dataDir(), "projects"), { recursive: true });
    await writeFile(path.join(dataDir(), "projects", "bad.json"), "{ not json");
    await expect(storage.readJson("projects/bad.json")).rejects.toThrow();
  });

  it("refuses keys that could reach outside the data folder", () => {
    for (const key of ["../secrets", "projects/../../x", "/etc/passwd", "a//b", "", "projects/./a.json", "a\\b"]) {
      expect(() => assertKey(key), key).toThrow(/Invalid storage key/);
    }
    expect(assertKey("creators/studio/learning.json")).toBe("creators/studio/learning.json");
  });
});

describe("one place for persistence", () => {
  // Whisper and the video helpers only use scratch files in the temp folder for ffmpeg (and look for ffmpeg itself); nothing is kept there.
  it("no module except storage (and the local Whisper and video helpers) touches the file system directly", () => {
    const dir = path.join(__dirname, "..", "src", "lib");
    const offenders: string[] = [];
    const walk = (folder: string) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && /from "node:fs/.test(readFileSync(full, "utf8"))) {
          offenders.push(path.relative(dir, full));
        }
      }
    };
    walk(dir);
    // sampleShoot.ts only reads the tour's sample photos that ship with the app (public/sample-shoot).
    expect(offenders.sort()).toEqual(["storage.ts", path.join("transcription", "whisper.ts"), "videoProcess.ts", "ffmpeg.ts", "playableVideo.ts", "sampleShoot.ts"].sort());
  });
});
