import { describe, expect, it } from "vitest";
import { codeFromText, readCodeLink } from "@/lib/signInCode";

describe("codeFromText", () => {
  it("takes a bare code, or one split by spaces or dashes", () => {
    expect(codeFromText("123456")).toBe("123456");
    expect(codeFromText(" 123 456 \n")).toBe("123456");
    expect(codeFromText("123-456")).toBe("123456");
    expect(codeFromText("12345678")).toBe("12345678");
  });

  it("finds the code in a line copied from the email", () => {
    expect(codeFromText("Using the installed app? Enter this code: 482913")).toBe("482913");
  });

  it("never guesses", () => {
    expect(codeFromText("")).toBeNull();
    expect(codeFromText("12345")).toBeNull();
    expect(codeFromText("12345678901")).toBeNull();
    expect(codeFromText("codes 111111 and 222222")).toBeNull();
    expect(codeFromText("hello")).toBeNull();
  });
});

describe("readCodeLink", () => {
  it("reads the code and the email after the #", () => {
    expect(readCodeLink("#c=482913&e=ana%2Bstudio%40example.com")).toEqual({ code: "482913", email: "ana+studio@example.com" });
  });

  it("keeps a raw + in the address", () => {
    expect(readCodeLink("#c=482913&e=ana+studio@example.com").email).toBe("ana+studio@example.com");
  });

  it("leaves out what isn't a code or an address", () => {
    expect(readCodeLink("#c=abc&e=not-an-email")).toEqual({ code: null, email: null });
    expect(readCodeLink("")).toEqual({ code: null, email: null });
    expect(readCodeLink("#c=%E0%A4%A&e=")).toEqual({ code: null, email: null });
  });
});
