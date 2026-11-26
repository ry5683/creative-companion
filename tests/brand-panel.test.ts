import { describe, expect, it } from "vitest";
import { learningStage } from "@/lib/learningStage";
import { sessionState } from "@/lib/sessionView";
import type { LightroomSession, Preference, Project } from "@/lib/types";

function pref(strength: Preference["strength"], status: Preference["status"] = "active"): Preference {
  return {
    id: Math.random().toString(36),
    text: "No exclamation marks",
    appliesTo: "all",
    origin: strength === "established" ? "explicit" : "inferred",
    strength,
    status,
    evidence: [],
    createdAt: "2026-11-25T00:00:00Z",
    updatedAt: "2026-11-25T00:00:00Z",
  } as Preference;
}

describe("learning stage", () => {
  it("counts only confirmed preferences still in use", () => {
    expect(learningStage([]).level).toBe(1);
    expect(learningStage([pref("tentative"), pref("tentative")]).level).toBe(1);
    expect(learningStage([pref("established")]).label).toBe("Getting to know you");
    expect(learningStage([pref("established"), pref("established"), pref("established", "retired")]).level).toBe(2);
    const three = learningStage([pref("established"), pref("established"), pref("established")]);
    expect(three).toEqual({ level: 3, label: "Knows your preferences", confirmed: 3 });
  });
  it("never claims to write like you", () => {
    for (const n of [0, 1, 5]) {
      expect(learningStage(Array.from({ length: n }, () => pref("established"))).label).not.toMatch(/writes like you/i);
    }
  });
});

describe("session state", () => {
  const now = Date.parse("2026-11-25T12:00:00Z");
  const session = (over: Partial<LightroomSession>): Project =>
    ({ sessions: [{ id: "s", startedAt: "2026-11-25T11:00:00Z", updatedAt: "2026-11-25T11:58:00Z", seen: 3, photos: [], ...over }] }) as unknown as Project;
  it("follows a session heard from recently", () => {
    expect(sessionState(session({}), now)).toBe("following");
  });
  it("is quiet when nothing was heard for over ten minutes", () => {
    expect(sessionState(session({ updatedAt: "2026-11-25T11:40:00Z" }), now)).toBe("quiet");
  });
  it("is ended when stopped, or for a Resolve timeline", () => {
    expect(sessionState(session({ endedAt: "2026-11-25T11:59:00Z" }), now)).toBe("ended");
    expect(sessionState(session({ source: "resolve" }), now)).toBe("ended");
  });
  it("is null without a session", () => {
    expect(sessionState({ sessions: [] } as unknown as Project, now)).toBeNull();
  });
});
