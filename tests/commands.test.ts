import { describe, expect, it } from "vitest";
import { describeCommand, parseCommand } from "@/lib/commands";

describe("understanding spoken commands", () => {
  it("separates the writing from the photos", () => {
    expect(parseCommand("Yes to the writing, no to the photos.")).toEqual({ writing: "yes", photos: "no" });
    expect(parseCommand("yes to the writing and no to the photos")).toEqual({ writing: "yes", photos: "no" });
    expect(parseCommand("Love the pictures but change the caption")).toEqual({ photos: "yes", writing: "no" });
    expect(parseCommand("different photos please")).toEqual({ photos: "no" });
  });

  it("reads a plain yes or no as an answer to the whole draft", () => {
    expect(parseCommand("Yes")).toEqual({ all: "yes" });
    expect(parseCommand("Yep, looks good")).toEqual({ all: "yes" });
    expect(parseCommand("No.")).toEqual({ all: "no" });
  });

  it("keeps what should change as the reason, and reads an instruction alone as no to the writing", () => {
    expect(parseCommand("No to the writing, it's too long")).toEqual({ writing: "no", reason: "It's too long" });
    expect(parseCommand("Make it shorter and mention the vows")).toEqual({
      writing: "no",
      reason: "Make it shorter and mention the vows",
    });
    expect(parseCommand("No, make it more playful")).toEqual({ writing: "no", reason: "Make it more playful" });
    expect(parseCommand("Yes to the photos, but make the caption shorter")).toMatchObject({
      photos: "yes",
      writing: "no",
      reason: "Make the caption shorter",
    });
  });

  it("never takes a request for a change as a yes", () => {
    expect(parseCommand("I'd like it shorter")).toEqual({ writing: "no", reason: "I'd like it shorter" });
    expect(parseCommand("Keep it under fifty words")).toEqual({ writing: "no", reason: "Keep it under fifty words" });
    expect(parseCommand("Looks good")).toEqual({ all: "yes" });
  });

  it("names the draft it is about", () => {
    expect(parseCommand("Yes to the blog post")).toEqual({ target: "blog", all: "yes" });
    expect(parseCommand("No to the photos on the TikTok")).toEqual({ target: "reel", photos: "no" });
    expect(parseCommand("Approve the story")).toEqual({ target: "narrative", all: "yes" });
    expect(parseCommand("Show me the Instagram post")).toEqual({ target: "carousel", show: true });
  });

  it("starts over, and ignores what it cannot act on", () => {
    expect(parseCommand("Write it again")).toEqual({ rewrite: true });
    expect(parseCommand("Start over on the blog")).toEqual({ target: "blog", rewrite: true });
    expect(parseCommand("")).toBeNull();
    expect(parseCommand("   ")).toBeNull();
    expect(parseCommand("um")).toBeNull();
  });

  it("says what it is about to do in plain words", () => {
    expect(describeCommand({ writing: "yes", photos: "no" }, "carousel", true)).toBe(
      "The social post: yes to the writing, choose new photos.",
    );
    expect(describeCommand({ writing: "no", reason: "Shorter" }, "blog", true)).toBe("The blog post: rewrite the writing (“Shorter”).");
    expect(describeCommand({ all: "yes" }, "narrative", false)).toBe("The story: approve it.");
    expect(describeCommand({ photos: "no" }, "narrative", false)).toBe("The story has no photos to change.");
  });
});
