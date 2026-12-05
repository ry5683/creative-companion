import { describe, expect, it } from "vitest";
import { verdictKey, type KeyContext } from "@/lib/verdictKeys";

const base: KeyContext = {
  key: "p",
  repeat: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  typing: false,
  overlayOpen: false,
  reviewActive: true,
};

describe("review keys", () => {
  it("A approves, C asks for a change and S skips, in either case", () => {
    expect(verdictKey({ ...base, key: "a" })).toBe("yes");
    expect(verdictKey({ ...base, key: "C" })).toBe("no");
    expect(verdictKey({ ...base, key: "s" })).toBe("skip");
  });
  it("P is yes and X is no, in either case", () => {
    expect(verdictKey(base)).toBe("yes");
    expect(verdictKey({ ...base, key: "X" })).toBe("no");
    expect(verdictKey({ ...base, key: "P" })).toBe("yes");
  });
  it("does nothing while typing, or with a menu or sheet open", () => {
    expect(verdictKey({ ...base, typing: true })).toBeNull();
    expect(verdictKey({ ...base, overlayOpen: true })).toBeNull();
  });
  it("does nothing without a review on screen", () => {
    expect(verdictKey({ ...base, reviewActive: false })).toBeNull();
  });
  it("ignores shortcuts with modifier keys and held-down repeats", () => {
    expect(verdictKey({ ...base, metaKey: true })).toBeNull();
    expect(verdictKey({ ...base, ctrlKey: true })).toBeNull();
    expect(verdictKey({ ...base, altKey: true })).toBeNull();
    expect(verdictKey({ ...base, repeat: true })).toBeNull();
  });
  it("ignores other keys", () => {
    expect(verdictKey({ ...base, key: "y" })).toBeNull();
    expect(verdictKey({ ...base, key: "Enter" })).toBeNull();
  });
});
