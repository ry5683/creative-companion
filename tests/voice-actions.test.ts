import { describe, expect, it } from "vitest";
import { matchProject, parseAction, parseCommand, replaceOnce } from "@/lib/commands";

describe("using the whole app by voice", () => {
  it("makes and opens shoots from the home page", () => {
    expect(parseAction("New shoot, Maya and Jordan.", "home")).toEqual({ type: "new", name: "Maya and Jordan" });
    expect(parseAction("start a new shoot called Ana and Theo", "home")).toEqual({ type: "new", name: "Ana and Theo" });
    expect(parseAction("Open Maya and Jordan", "home")).toEqual({ type: "open", name: "Maya and Jordan" });
    expect(parseAction("yes to the writing", "home")).toBeNull();
  });

  it("understands the shoot commands", () => {
    expect(parseAction("Write my posts", "shoot")).toEqual({ type: "write" });
    expect(parseAction("Write the TikTok script", "shoot")).toEqual({ type: "write-one", kind: "reel" });
    expect(parseAction("make the blog post", "shoot")).toEqual({ type: "write-one", kind: "blog" });
    expect(parseAction("write the social post", "shoot")).toEqual({ type: "write-one", kind: "carousel" });
    expect(parseAction("Press Looks good.", "shoot")).toEqual({ type: "press", label: "Looks good" });
    expect(parseAction("tap the Edit the caption button", "home")).toEqual({ type: "press", label: "Edit the caption" });
    expect(parseAction("write it again", "shoot")).toBeNull();
    // How speech-to-text often hears "reel".
    expect(parseAction("Write the real script.", "shoot")).toEqual({ type: "write-one", kind: "reel" });
    expect(parseAction("can you write the new TikTok script", "shoot")).toEqual({ type: "write-one", kind: "reel" });
    expect(parseCommand("show me the real")?.target).toBe("reel");
    expect(parseAction("Rosewood Barn is right", "shoot")).toEqual({ type: "confirm", phrase: "Rosewood Barn" });
    expect(parseAction("they're all right", "shoot")).toBeNull();
    expect(parseAction("They're right", "shoot")).toEqual({ type: "confirm", phrase: null });
    expect(parseAction("120 isn't a fact", "shoot")).toEqual({ type: "dismiss", phrase: "120" });
    expect(parseAction("Priya is not a name", "shoot")).toEqual({ type: "dismiss", phrase: "Priya" });
    expect(parseAction("add them", "shoot")).toEqual({ type: "add-suggestions" });
    expect(parseAction("Change “golden evening” to “warm evening”", "shoot")).toEqual({ type: "replace", from: "golden evening", to: "warm evening" });
    expect(parseAction("Show the QR code", "shoot")).toEqual({ type: "qr" });
    expect(parseAction("copy the caption", "shoot")).toEqual({ type: "copy" });
    expect(parseAction("Undo", "shoot")).toEqual({ type: "undo" });
    expect(parseAction("Send feedback: the copy button did nothing", "shoot")).toEqual({ type: "feedback", text: "the copy button did nothing" });
  });

  it("moves around, closes, types and adds notes", () => {
    expect(parseAction("Scroll down", "shoot")).toEqual({ type: "scroll", to: "down" });
    expect(parseAction("Add photos", "shoot")).toEqual({ type: "add-photos" });
    expect(parseAction("upload some pictures", "shoot")).toEqual({ type: "add-photos" });
    expect(parseAction("go up a bit", "home")).toEqual({ type: "scroll", to: "up" });
    expect(parseAction("scroll to the bottom", "shoot")).toEqual({ type: "scroll", to: "bottom" });
    expect(parseAction("Top", "shoot")).toEqual({ type: "scroll", to: "top" });
    expect(parseAction("close that", "shoot")).toEqual({ type: "close" });
    expect(parseAction("Done", "shoot")).toEqual({ type: "close" });
    expect(parseAction("Go back", "shoot")).toEqual({ type: "back" });
    expect(parseAction("go back to my shoots", "shoot")).toEqual({ type: "back" });
    expect(parseAction("Type: Golden hour vows", "shoot")).toEqual({ type: "type", text: "Golden hour vows" });
    expect(parseAction("Add a note, the rain stopped for the vows.", "shoot")).toEqual({ type: "note", text: "the rain stopped for the vows" });
  });

  it("leaves yes and no to the existing commands", () => {
    for (const said of ["That is right", "It's right", "Yes to the writing", "No, make it shorter", "Show me the blog post"]) {
      expect(parseAction(said, "shoot"), said).toBeNull();
    }
    expect(parseCommand("That's right")?.all).toBe("yes");
  });

  it("finds the shoot that was named, even said a little differently", () => {
    const projects = [{ name: "Maya and Jordan, October 2026" }, { name: "Ana and Theo" }];
    expect(matchProject("maya jordan", projects)?.name).toBe("Maya and Jordan, October 2026");
    expect(matchProject("Theo", projects)?.name).toBe("Ana and Theo");
    expect(matchProject("Sam", projects)).toBeNull();
  });

  it("changes exact words once, whatever their case", () => {
    expect(replaceOnce("A Golden evening, golden light.", "golden evening", "warm evening")).toBe("A warm evening, golden light.");
    expect(replaceOnce("Nothing here.", "golden", "warm")).toBeNull();
  });
});
