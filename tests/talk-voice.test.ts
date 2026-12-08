import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/ai/mock";
import type { AIProvider, AIRequest } from "@/lib/ai/provider";
import { buildSaidSection, getLearning } from "@/lib/learning";
import { buildTalkPrompt, editTalkNotes, learnFromTalk, parseTalkNotes } from "@/lib/talkVoice";
import { TALK_QUESTIONS } from "@/lib/talkQuestions";
import { teachVoice } from "@/lib/tones";
import type { SaidSample } from "@/lib/types";
import { useTempDataDir } from "./helpers";

const said = (text: string, question?: string): SaidSample => ({ id: text.slice(0, 8), text, at: "2026-12-08T00:00:00Z", how: "said", question });

function replying(reply: string, seen: AIRequest[] = []): AIProvider {
  return {
    name: "fixed",
    async complete(request) {
      seen.push(request);
      return reply;
    },
  };
}

describe("the questions", () => {
  it("alternate between work and everyday life, so two answers cover both", () => {
    expect(TALK_QUESTIONS.length).toBeGreaterThanOrEqual(4);
    TALK_QUESTIONS.forEach((q, i) => expect(q.about).toBe(i % 2 === 0 ? "shoot" : "everyday"));
    expect(new Set(TALK_QUESTIONS.map((q) => q.id)).size).toBe(TALK_QUESTIONS.length);
  });
});

describe("reading the notes", () => {
  const answers = [said("so we drove out to Millbrook Farm and honestly it was pouring the whole time"), said("Last weekend I just made soup with Priya and slept")];

  it("keeps one note per line without bullets, and drops any line carrying a name from the answers", () => {
    const raw = "Here are the notes:\n- You start in the middle of the moment.\n* You say honestly a lot.\n- You mention Priya warmly.\n1. Short sentences, then one long one.";
    expect(parseTalkNotes(raw, answers).split("\n")).toEqual([
      "You start in the middle of the moment.",
      "You say honestly a lot.",
      "Short sentences, then one long one.",
    ]);
  });

  it("asks with each question beside its answer", () => {
    const prompt = buildTalkPrompt([said("it rained and we laughed about it the whole day", "What went wrong?")]);
    expect(prompt).toContain("QUESTION: What went wrong?");
    expect(prompt).toContain("SAID OUT LOUD");
  });
});

describe("learning from talking", () => {
  useTempDataDir();

  it("needs two real answers, then saves notes that every draft is written with", async () => {
    await teachVoice("studio", "it rained all morning and nobody cared at all", "said", TALK_QUESTIONS[0].text);
    await expect(learnFromTalk("studio", { provider: new MockProvider() })).rejects.toThrow(/at least 2/);
    await teachVoice("studio", "last weekend I mostly fixed my bike and ate too much pie", "typed", TALK_QUESTIONS[1].text);

    const seen: AIRequest[] = [];
    const talk = await learnFromTalk("studio", { provider: replying("- You tell it like it's happening now.\n- You laugh at yourself.", seen) });
    expect(seen.map((r) => r.kind)).toEqual(["talk"]);
    expect(seen[0].user).toContain(TALK_QUESTIONS[1].text);
    expect(talk).toMatchObject({ notes: "You tell it like it's happening now.\nYou laugh at yourself.", answers: 2 });

    const learning = await getLearning("studio");
    expect(learning.said?.[0].question).toBe(TALK_QUESTIONS[0].text);
    expect(buildSaidSection(learning)).toContain("- You laugh at yourself.");
  });

  it("keeps the person's edits, and clearing them removes the notes", async () => {
    await teachVoice("studio", "it rained all morning and nobody cared at all", "said");
    await teachVoice("studio", "last weekend I mostly fixed my bike and ate too much pie", "said");
    await learnFromTalk("studio", { provider: replying("- You keep it short.") });
    const edited = await editTalkNotes("studio", "  You keep it short.\n\n  No emoji, ever.  ");
    expect(edited).toMatchObject({ notes: "You keep it short.\nNo emoji, ever.", generated: "You keep it short." });
    expect(buildSaidSection(await getLearning("studio"))).toContain("- No emoji, ever.");
    expect(await editTalkNotes("studio", "   ")).toBeNull();
    expect((await getLearning("studio")).talk).toBeUndefined();
  });
});
