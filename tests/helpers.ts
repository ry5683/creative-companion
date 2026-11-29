import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";

/** Gives each test its own empty data folder. */
export function useTempDataDir(): void {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "cc-test-"));
    process.env.CC_DATA_DIR = dir;
  });
  afterEach(async () => {
    delete process.env.CC_DATA_DIR;
    await rm(dir, { recursive: true, force: true });
  });
}

// A valid 1x1 JPEG is not needed: storage treats photos as opaque bytes.
export const PHOTO_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
export const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
