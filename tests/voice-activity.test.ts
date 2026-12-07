import { describe, expect, it } from "vitest";
import { PauseDetector } from "../src/lib/voiceActivity";

/** Feeds a level every 50 ms for `ms`; returns the last answer. */
function run(d: PauseDetector, level: number | (() => number), from: number, ms: number) {
  let last = "listening";
  for (let t = from; t < from + ms; t += 50) {
    last = d.feed(typeof level === "number" ? level : level(), t);
    if (last === "stop" || last === "nothing") return { last, at: t };
  }
  return { last, at: from + ms };
}

describe("knowing when you've finished talking", () => {
  it("stops after you speak and pause, in a quiet room", () => {
    const d = new PauseDetector();
    run(d, 0.002, 0, 500);
    run(d, 0.08, 500, 1500);
    const end = run(d, 0.002, 2000, 3000);
    expect(end.last).toBe("stop");
    expect(end.at - 2000).toBeLessThan(1500);
  });

  it("still stops in a noisy room, where a fixed silence level never would", () => {
    const d = new PauseDetector();
    let n = 0;
    const room = () => 0.03 + 0.006 * Math.sin(n++);
    run(d, room, 0, 800);
    run(d, 0.16, 800, 1500);
    const end = run(d, room, 2300, 3000);
    expect(end.last).toBe("stop");
  });

  it("gives up when nothing is said, so the recording is dropped", () => {
    const d = new PauseDetector({ waitMs: 3000 });
    const end = run(d, 0.003, 0, 5000);
    expect(end.last).toBe("nothing");
    expect(d.heard).toBe(false);
  });

  it("doesn't count a short click or cough as speech", () => {
    const d = new PauseDetector({ waitMs: 2000 });
    run(d, 0.002, 0, 400);
    run(d, 0.2, 400, 100);
    expect(d.heard).toBe(false);
    expect(run(d, 0.002, 500, 3000).last).toBe("nothing");
  });

  it("waits through a short breath between words", () => {
    const d = new PauseDetector();
    run(d, 0.002, 0, 300);
    run(d, 0.08, 300, 800);
    expect(run(d, 0.002, 1100, 700).last).toBe("speaking");
    run(d, 0.08, 1800, 800);
    expect(d.heard).toBe(true);
  });
});
