import { describe, expect, it } from "vitest";
import { getLearning } from "@/lib/learning";
import { createProject, updateProject } from "@/lib/store";
import { creatorOf } from "@/lib/creators";
import { inYourWords, putBackYourWords, yourWordsInstruction } from "@/lib/yourWords";
import { useTempDataDir } from "./helpers";

describe("How would you say it? (setup on Home)", () => {
  useTempDataDir();

  const withPieces = async (blogApproved = false) => {
    const p = await createProject("City Hall");
    const carousel = { concept: "A sunny engagement session at City Hall.", slides: [{ photoId: null, caption: "one" }], postCaption: "A plain caption." };
    const blog = { title: "City Hall", body: "A plain blog.", photoIds: [] as string[] };
    await updateProject(p.id, (x) => {
      x.narrative = { generatedAt: "", provider: "mock", approved: true, text: "The story.", generated: { text: "The story.", paragraphs: [] } } as unknown as typeof x.narrative;
      x.carousel = { generatedAt: "", provider: "mock", approved: false, ...structuredClone(carousel), generated: carousel, narrativeSnapshot: "" };
      x.blog = { generatedAt: "", provider: "mock", approved: blogApproved, ...structuredClone(blog), generated: blog, narrativeSnapshot: "" } as unknown as typeof x.blog;
    });
    return p;
  };

  it("rewrites every piece not approved, headline too, and puts them all back", async () => {
    const p = await withPieces();
    const after = await inYourWords(p.id, "She never let go of his arm.", "typed");
    expect(after.carousel!.concept).not.toBe("A sunny engagement session at City Hall.");
    expect(after.carousel!.postCaption).toContain("placeholder revision");
    expect(after.blog!.body).not.toBe("A plain blog.");
    expect(after.notes.map((n) => n.text)).toContain("She never let go of his arm.");
    expect(after.yourWordsUndo?.instructionIds).toHaveLength(2);

    const back = await putBackYourWords(p.id);
    expect(back.carousel!.concept).toBe("A sunny engagement session at City Hall.");
    expect(back.blog!.body).toBe("A plain blog.");
    expect(back.notes).toEqual([]);
    expect(back.instructions ?? []).toEqual([]);
    expect(back.yourWordsUndo).toBeUndefined();
    await expect(putBackYourWords(p.id)).rejects.toThrow("nothing to put back");
  });

  it("keeps what you said for Your voice, even after put back", async () => {
    const p = await withPieces();
    await inYourWords(p.id, "Honestly, I barely had to pose them.", "said");
    await putBackYourWords(p.id);
    const said = (await getLearning(creatorOf(p))).said ?? [];
    expect(said.map((s) => [s.text, s.how])).toContainEqual(["Honestly, I barely had to pose them.", "said"]);
  });

  it("leaves an approved piece alone", async () => {
    const p = await withPieces(true);
    const after = await inYourWords(p.id, "They met at City Hall.", "typed");
    expect(after.blog!.body).toBe("A plain blog.");
    expect(after.yourWordsUndo?.blog).toBeUndefined();
  });

  it("asks for words first", async () => {
    const p = await withPieces();
    await expect(inYourWords(p.id, " ", "typed")).rejects.toThrow("Say or type");
  });

  it("tells the writer to keep their phrases and add nothing", () => {
    const text = yourWordsInstruction("She never let go.");
    expect(text).toContain('"She never let go."');
    expect(text).toMatch(/keep their own phrases/);
    expect(text).toMatch(/add nothing/);
  });
});
