import { describe, expect, it } from "vitest";
import { afterVoice, firstMake, MIN_PHOTOS, photosAsk, setupLead } from "@/lib/firstSetup";
import { hostOf } from "@/components/home/Setup";

describe("setup on Home", () => {
  it("makes all three on the first shoot where the plan allows", () => {
    expect(firstMake(null)).toEqual(["carousel", "blog", "reel"]);
    expect(firstMake("free")).toEqual(["carousel"]);
  });

  it("asks for at least four photos", () => {
    expect(MIN_PHOTOS).toBe(4);
    expect(photosAsk(0).title).toBe("Drop the photos here");
    expect(photosAsk(3).line).toBe("1 more, please. I need at least 4 to find the story.");
    expect(photosAsk(1).title).toBe("1 photo so far");
  });

  it("asks about the headline first, and every question can be skipped", () => {
    const ask = setupLead({ is: "ask" });
    expect(ask.line).toMatch(/How would you say it\?/);
    expect(ask.actions.map((a) => a.do)).toEqual(["sayIt", "notNow"]);
    expect(setupLead({ is: "site" }).actions.map((a) => a.do)).toEqual(["addSite", "noSite"]);
    expect(setupLead({ is: "result" }).actions.map((a) => a.do)).toEqual(["likeMe", "notQuite"]);
    expect(setupLead({ is: "rewriting" }).actions).toEqual([]);
  });

  it("asks about the website only when it can be matched", () => {
    expect(afterVoice(true)).toEqual({ is: "site" });
    expect(afterVoice(false)).toEqual({ is: "done" });
    expect(setupLead({ is: "siteSaved", host: "yourstudio.com" }).line).toContain("yourstudio.com");
  });

  it("reads the host out of whatever address is typed", () => {
    expect(hostOf("https://www.YourStudio.com/blog?x=1")).toBe("yourstudio.com");
    expect(hostOf("yourstudio.com")).toBe("yourstudio.com");
  });
});
