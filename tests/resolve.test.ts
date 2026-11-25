import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const python = spawnSync("python3", ["--version"]).status === 0;

describe("the DaVinci Resolve script", () => {
  it.skipIf(!python)("passes its own tests against a fake Resolve", () => {
    const run = spawnSync("python3", ["-m", "unittest", "discover", "-s", "resolve/tests"], { encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toMatch(/Ran \d+ tests[\s\S]*OK/);
    expect(run.stderr).not.toMatch(/ResourceWarning/);
  });
});
