/**
 * Knows when you've finished talking, so the mic stops by itself.
 *
 * Fed the microphone's loudness about 20 times a second. Rather than one
 * fixed loudness for "silence" (a fan, a café or a laptop's own hiss can sit
 * above that forever, so the mic never stopped), it learns the room's
 * background level as it goes and counts speech only well above it. It
 * says "stop" once you've spoken and then paused, and "nothing" when no
 * speech came at all, so an empty recording is dropped. Pure, for tests.
 */

export interface PauseOptions {
  /** After speaking, this long a pause ends it. */
  pauseMs?: number;
  /** With no speech at all for this long, it gives up. */
  waitMs?: number;
  /** Speech must last this long to count (a cough or a click doesn't). */
  speechMs?: number;
}

export type Heard = "listening" | "speaking" | "stop" | "nothing";

/** The quietest level ever counted as speech, for a silent room. */
const FLOOR_MIN = 0.004;
/** Speech is this many times louder than the room, at least. */
const ABOVE = 2.6;
/** And at least this much louder. */
const MARGIN = 0.008;
/** How long it listens to the room before counting anything as speech. */
const CALIBRATE_MS = 300;

export class PauseDetector {
  private floor = FLOOR_MIN;
  private start = -1;
  /** The first moment is spent hearing the room. */
  private calib: number[] = [];
  private loudSince = -1;
  private quietSince = -1;
  /** Speech has been heard. */
  heard = false;
  private readonly pauseMs: number;
  private readonly waitMs: number;
  private readonly speechMs: number;

  constructor(options: PauseOptions = {}) {
    this.pauseMs = options.pauseMs ?? 1200;
    this.waitMs = options.waitMs ?? 7000;
    this.speechMs = options.speechMs ?? 160;
  }

  /** The level that counts as speech right now. */
  threshold(): number {
    return Math.max(this.floor * ABOVE, this.floor + MARGIN);
  }

  /** One reading: the loudness (RMS, 0 to 1) at time `now` (ms). */
  feed(level: number, now: number): Heard {
    if (this.start < 0) {
      this.start = now;
      this.quietSince = now;
    }
    if (now - this.start < CALIBRATE_MS) {
      this.calib.push(level);
      return "listening";
    }
    if (this.calib.length) {
      // The room, as heard in the first moment (its quieter half, in case speech started early).
      const sorted = [...this.calib].sort((a, b) => a - b);
      this.floor = Math.max(FLOOR_MIN, sorted[Math.floor((sorted.length - 1) / 2)]);
      this.calib = [];
    }
    const loud = level > this.threshold();
    if (loud) this.floor += (level - this.floor) * 0.003;
    if (!loud) {
      // The room's level: follows quiet readings, quickly down and slowly up.
      const k = level < this.floor ? 0.3 : 0.05;
      this.floor = Math.max(FLOOR_MIN, this.floor + (level - this.floor) * k);
      this.loudSince = -1;
    } else if (this.loudSince < 0) this.loudSince = now;
    if (loud && now - this.loudSince >= this.speechMs) {
      this.heard = true;
      this.quietSince = now;
      return "speaking";
    }
    if (loud) return this.heard ? "speaking" : "listening";
    if (this.heard) return now - this.quietSince > this.pauseMs ? "stop" : "speaking";
    return now - this.start > this.waitMs ? "nothing" : "listening";
  }
}
