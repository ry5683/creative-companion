import { describe, expect, it } from "vitest";
import { destinationId, destinationName, destinationsFor, inAppSteps, nativeOpenUrl, phoneKind, primaryStoreLink, readDestination, storeLinks } from "@/lib/postTo";

describe("destinations", () => {
  it("round-trips through a link, story and all", () => {
    for (const to of [
      { app: "instagram", as: "post" },
      { app: "instagram", as: "story" },
      { app: "facebook", as: "story" },
      { app: "tiktok", as: "post" },
      { app: "bluesky", as: "post" },
    ] as const) {
      expect(readDestination(destinationId(to))).toEqual(to);
    }
  });

  it("refuses apps it doesn't know and stories where there are none", () => {
    expect(readDestination("myspace")).toBeNull();
    expect(readDestination("x-story")).toBeNull();
    expect(readDestination("tiktok-story")).toBeNull();
    expect(readDestination("")).toBeNull();
    expect(readDestination(null)).toBeNull();
  });

  it("lists each platform with its story after it, then TikTok, only for approved drafts", () => {
    const all = destinationsFor(["instagram", "x"], { post: true, tiktok: true }).map(destinationName);
    expect(all).toEqual(["Instagram", "Instagram story", "X", "TikTok"]);
    expect(destinationsFor(["instagram"], { post: false, tiktok: true }).map(destinationId)).toEqual(["tiktok"]);
    expect(destinationsFor(["instagram"], { post: false, tiktok: false })).toEqual([]);
  });

  it("tells story steps apart from feed steps", () => {
    expect(inAppSteps({ app: "instagram", as: "story" })).toContain("Story");
    expect(inAppSteps({ app: "instagram", as: "post" })).toContain("Feed");
  });
});

describe("getting the app", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
  const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
  const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";

  it("knows which store a phone uses, iPads included", () => {
    expect(phoneKind(IPHONE)).toBe("iphone");
    expect(phoneKind(IPAD, 5)).toBe("iphone");
    expect(phoneKind(IPAD, 0)).toBe("other");
    expect(phoneKind(ANDROID)).toBe("android");
  });

  it("links the right store page", () => {
    expect(storeLinks("instagram", "iphone")).toEqual([{ store: "App Store", url: "https://apps.apple.com/app/id389801252" }]);
    expect(storeLinks("tiktok", "android")).toEqual([
      { store: "Google Play", url: "https://play.google.com/store/apps/details?id=com.zhiliaoapp.musically" },
    ]);
    expect(storeLinks("threads", "other").map((l) => l.store)).toEqual(["App Store", "Google Play"]);
    expect(primaryStoreLink("instagram", IPHONE).store).toBe("App Store");
    expect(primaryStoreLink("instagram", ANDROID).store).toBe("Google Play");
  });

  it("builds native deep links for each social app", () => {
    expect(nativeOpenUrl({ app: "instagram", as: "post" })).toBe("instagram://camera");
    expect(nativeOpenUrl({ app: "instagram", as: "story" })).toBe("instagram-stories://share");
    expect(nativeOpenUrl({ app: "tiktok", as: "post" })).toBe("tiktok://");
    expect(nativeOpenUrl({ app: "facebook", as: "post" })).toBe("fb://composer");
    expect(nativeOpenUrl({ app: "x", as: "post" }, "Hello world")).toContain("twitter://post?message=Hello%20world");
    expect(nativeOpenUrl({ app: "bluesky", as: "post" }, "Hi")).toContain("bluesky://intent/compose?text=Hi");
    expect(nativeOpenUrl({ app: "linkedin", as: "post" })).toBe("linkedin://shareArticle");
    expect(nativeOpenUrl({ app: "threads", as: "post" })).toBe("barcelona://create");
  });
});
