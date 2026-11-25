import { describe, expect, it } from "vitest";
import { QUESTION_SYSTEM } from "@/lib/questions";
import { VOICE_SYSTEM_PROMPT } from "@/lib/brandVoice";
import { SYSTEM_PROMPT, buildBlogPrompt, buildCarouselPrompt, buildContext, buildNarrativePrompt } from "@/lib/prompts";
import type { Project } from "@/lib/types";

const project: Project = {
  id: "p",
  name: "Maya and Jordan",
  createdAt: "",
  updatedAt: "",
  details: [
    { id: "a", label: "Venue", value: "Rosewood Barn", source: "manual" },
    { id: "b", label: "Planner", value: "   ", source: "manual" },
  ],
  notes: [{ id: "n", text: "Jordan cried during the first look.", source: "manual" }],
  photos: [],
  narrative: null,
  carousel: null,
  blog: null,
};

describe("prompts", () => {
  it("fits any photo or video shoot, not only weddings", () => {
    for (const text of [SYSTEM_PROMPT, QUESTION_SYSTEM, VOICE_SYSTEM_PROMPT]) {
      expect(text).not.toMatch(/wedding (photographer|photography|day)|being married/i);
    }
    expect(SYSTEM_PROMPT).toMatch(/photographer or videographer/);
    expect(QUESTION_SYSTEM).toMatch(/photographer or videographer/);
  });

  it("forbids invention in the system prompt", () => {
    expect(SYSTEM_PROMPT).toMatch(/Never invent names, places, venues, vendors/);
  });

  it("forbids putting feelings in the photographer's mouth", () => {
    expect(SYSTEM_PROMPT).toMatch(/Do not put feelings, intentions, memories or opinions in the photographer's mouth/);
  });

  it("asks for a carousel that covers the day, within the photos available", () => {
    const photo = (id: string) => ({ id, fileName: "", originalName: "", mimeType: "image/jpeg", description: "", source: "manual" as const, addedAt: "" });
    const ten = { ...project, photos: Array.from({ length: 10 }, (_, i) => photo(String(i))) };
    expect(buildCarouselPrompt(ten, "story")).toContain("between 5 and 8 of the photos");
    const two = { ...project, photos: [photo("a"), photo("b")] };
    expect(buildCarouselPrompt(two, "story")).toContain("between 2 and 2 of the photos");
  });

  it("includes confirmed details and notes with labels and skips blank ones", () => {
    const context = buildContext(project);
    expect(context).toContain("D1. Venue: Rosewood Barn");
    expect(context).toContain("N1. Jordan cried during the first look.");
    expect(context).not.toContain("Planner");
  });

  it("leaves out sections that have no content", () => {
    const context = buildContext({ ...project, notes: [], photos: [] });
    expect(context).not.toContain("PHOTOGRAPHER'S NOTES");
    expect(context).not.toContain("PHOTOS");
  });

  it("builds each task on the shared context", () => {
    expect(buildNarrativePrompt(project)).toContain('"paragraphs"');
    const carousel = buildCarouselPrompt(project, "The approved story.");
    expect(carousel).toContain("APPROVED NARRATIVE");
    expect(carousel).toContain("The approved story.");
    expect(buildBlogPrompt(project, "The approved story.")).toContain('"title"');
  });
});
