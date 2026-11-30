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
