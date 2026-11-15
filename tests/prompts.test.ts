import { describe, expect, it } from "vitest";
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
  it("forbids invention in the system prompt", () => {
    expect(SYSTEM_PROMPT).toMatch(/Never invent names, places, venues, vendors/);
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
