import { describe, expect, it } from "vitest";
import { TOUR, goLine, quoted, tourFor, inMenuLine, menuFirstLine, pathOf, placeGuide, scrollFor, sectionLine } from "../src/lib/companion/tour";
import { readingMs } from "../src/lib/companion/tourSample";

describe("the guided tour's script", () => {
  it("starts with a hello that only talks, and every other stop points at something", () => {
    expect(TOUR[0].spots[0].at).toBeUndefined();
    for (const stop of TOUR.slice(1, -1)) expect(stop.spots.every((spot) => !!spot.at)).toBe(true);
    expect(new Set(TOUR.map((stop) => stop.id)).size).toBe(TOUR.length);
  });

  it("never says a bare \"it\": every line names what it means", () => {
    for (const stop of TOUR) {
      for (const spot of stop.spots) expect(`${spot.title} ${spot.text} ${spot.phoneText ?? ""}`).not.toMatch(/\bit\b/i);
      if (stop.tap) expect(stop.tap.line).not.toMatch(/\bit\b/i);
    }
  });

  it("gives phones their own tour: the bottom bar instead of the top tabs, phone words where a phone differs", () => {
    const phone = tourFor("phone");
    const computer = tourFor("computer");
    expect(phone.some((stop) => stop.id === "phone-bar")).toBe(true);
    expect(phone.some((stop) => stop.id === "nav")).toBe(false);
    expect(computer.some((stop) => stop.id === "nav")).toBe(true);
    expect(computer.some((stop) => stop.id === "phone-bar")).toBe(false);
    for (const tour of [phone, computer]) {
      expect(tour[0].id).toBe("hello");
      expect(tour.at(-1)?.id).toBe("done");
      expect(new Set(tour.map((stop) => stop.id)).size).toBe(tour.length);
    }
    // Where a phone works differently, the phone tour has its own words.
    for (const id of ["home-start", "new-photos", "voice", "feedback", "shoot-post"]) {
      const spot = phone.find((stop) => stop.id === id)?.spots[0];
      expect(spot?.phoneText, id).toBeTruthy();
      expect(spot?.phoneText).not.toMatch(/computer, drag|click/i);
    }
  });

  it("tells you videos work too, in both tours, on the photos stop", () => {
    const photos = TOUR.find((stop) => stop.id === "new-photos")!.spots[0];
    expect(photos.text).toMatch(/Videos work too/);
    expect(photos.phoneText).toMatch(/Videos work too/);
    const words = JSON.stringify(TOUR.find((stop) => stop.id === "home-start"));
    expect(words).toMatch(/photos and videos/);
  });

  it("puts every button and page name he mentions in quotes", () => {
    const names = [
      "New shoot", "Teach me", "Add videos", "Suggest a name", "In their voice", "Post to Instagram", "Skip for now",
      "Save this post", "Say or type something", "Take the tour", "Your shoots", "Feedback", "Set up again",
      "Lively", "Calm", "Quiet",
    ];
    for (const stop of TOUR) {
      const lines = [...stop.spots.flatMap((spot) => [spot.text, spot.phoneText ?? ""]), stop.tap?.line ?? ""];
      for (const line of lines) {
        for (const name of names) {
          // Every mention of the name sits right inside quotes.
          const bare = line.split(quoted(name)).join("");
          expect(bare, `${stop.id}: ${name}`).not.toMatch(new RegExp(`\\b${name}\\b(?![a-z])`));
        }
      }
    }
    expect(goLine("/learning", "Teach me")).toContain(quoted("Teach me"));
  });

  it("says exactly where he's taking you before every page change", () => {
    expect(goLine("/learning", "Teach me")).toBe("Now I'll take you to \u201cTeach me\u201d. I'll tap \u201cTeach me\u201d right here.");
    expect(goLine("/", "Home")).toBe("Now I'll take you back to \u201cHome\u201d. I'll tap \u201cHome\u201d right here.");
    expect(goLine("/new", "New shoot")).toMatch(/^Now I'll take you to \u201cNew shoot\u201d\./);
    expect(goLine("/calendar")).toBe("Now I'll take you to \u201cCalendar\u201d.");
    expect(menuFirstLine("/learning")).toMatch(/^Now I'll take you to \u201cTeach me\u201d\. \u201cTeach me\u201d is in your account menu/);
    expect(inMenuLine("/settings", "Settings")).toContain("Settings");
    // Opening a part of Settings is said first too, with the part's name in quotes and no bare "it".
    expect(sectionLine("Accessibility")).toContain(quoted("Accessibility"));
    expect(sectionLine("Accessibility")).not.toMatch(/\bit\b/i);
    // Write says where it leads, too.
    expect(TOUR.find((stop) => stop.id === "new-write")?.tap?.line).toMatch(/take you to the sample shoot's page/);
  });

  it("shows posting to Instagram from the phone after Approve, and says Personalize me", () => {
    const approve = TOUR.findIndex((stop) => stop.id === "shoot-review");
    const post = TOUR.findIndex((stop) => stop.act === "post");
    expect(post).toBe(approve + 1);
    expect(TOUR[post].page).toBe("shoot");
    expect(TOUR[post].spots[0].text).toMatch(/code/);
    expect(TOUR[post].spots[0].phoneText).toMatch(/share menu/);
    const words = JSON.stringify(TOUR);
    expect(words).not.toMatch(/make me yours/i);
    expect(words).toContain("Personalize me");
  });

  it("shows the account menu in one stop that names every line, then leaves the menu closed", () => {
    const menu = TOUR.map((stop, i) => (stop.menu ? i : -1)).filter((i) => i >= 0);
    // One stop for the menu (each line lights up in turn), plus the Lightroom dots only while linked.
    expect(menu.length).toBeLessThanOrEqual(2);
    expect(TOUR[menu[0]].act).toBe("menu");
    for (const name of ["Settings", "Teach me", "Help and the tour", "Send feedback"]) expect(TOUR[menu[0]].spots[0].text).toContain(quoted(name));
    // One block, never split, and the tour doesn't end inside the menu.
    expect(menu.at(-1)! - menu[0] + 1).toBe(menu.length);
    expect(TOUR.at(-1)?.menu).toBeFalsy();
    // Every menu stop stays on the page the menu was opened on.
    for (const i of menu) expect(TOUR[i].page).toBe("here");
  });

  it("makes the sample shoot on New shoot before any stop on the shoot's page", () => {
    const write = TOUR.findIndex((stop) => stop.id === "new-write");
    expect(TOUR[write].tap?.at).toBeTruthy();
    expect(TOUR.findIndex((stop) => stop.page === "shoot")).toBe(write + 1);
    // The upload is shown on New shoot, before Write.
    const upload = TOUR.findIndex((stop) => stop.act === "upload");
    expect(TOUR[upload].page).toBe("/new");
    expect(upload).toBeLessThan(write);
  });

  it("covers adding voice samples on Teach me", () => {
    const teach = TOUR.filter((stop) => stop.page === "/learning").flatMap((stop) => stop.spots.map((spot) => spot.at ?? ""));
    expect(teach.some((at) => at.includes("teach-step-1"))).toBe(true);
  });

  it("skips shoot stops when there's no shoot, and stays put for 'here'", () => {
    expect(pathOf("shoot", null, "/")).toBeNull();
    expect(pathOf("shoot", "abc", "/")).toBe("/projects/abc");
    expect(pathOf("here", null, "/approved")).toBe("/approved");
    expect(pathOf("/settings", null, "/")).toBe("/settings");
  });

  it("names every part of Settings once, and says who a shoot is for in the app's own words", () => {
    const parts = TOUR.find((stop) => stop.id === "settings-parts")!.spots[0];
    for (const name of ["You", "Companion", "Look", "Writing", "Accessibility", "Connections", "App"]) {
      expect(parts.text).toContain(quoted(name));
      expect(parts.phoneText).toContain(quoted(name));
    }
    const whose = TOUR.find((stop) => stop.id === "new-whose")!.spots[0].text;
    expect(whose).toContain(quoted("My own work"));
    expect(whose).toContain(quoted("A client"));
  });

  it("shows Feedback first: right after the hello he opens the box, as a look only", () => {
    for (const device of ["phone", "computer"] as const) {
      const tour = tourFor(device);
      expect(tour[1].id).toBe("feedback");
      expect(tour[1].tap?.at).toContain("feedback");
      expect(tour[1].tap?.line).toMatch(/Nothing gets sent/);
      expect(tour[2].id).toBe("feedback-box");
      expect(tour[2].feedbackBox).toBe(true);
      // Only the box's own stop holds the box open.
      expect(tour.filter((stop) => stop.feedbackBox).length).toBe(1);
    }
  });

  it("tells you “Change” is only for the post, and app ideas go to “Feedback”", () => {
    const review = TOUR.find((stop) => stop.id === "shoot-review")!.spots[0].text;
    expect(review).toContain("\u201cChange\u201d is only for this post");
    expect(review).toMatch(/idea for the app.*\u201cFeedback\u201d/);
  });

  it("ends with where everything lives, Feedback included, for phones and computers", () => {
    const done = TOUR.at(-1)!.spots[0];
    for (const legend of [done.legend, done.phoneLegend]) {
      const labels = (legend ?? []).map((item) => item.label);
      // The three places, plus Feedback; the legend names where Approved, Teach me and Settings live inside them.
      expect(labels).toEqual(expect.arrayContaining(["Home", "Shoots", "You", "Feedback"]));
      const said = (legend ?? []).map((item) => item.means).join(" ");
      for (const inside of ["Approved", "Teach me", "Settings"]) expect(said).toContain(inside);
    }
  });

  it("stays short: under 30 stops a tour (the Lightroom dots and Plan skip for many), and says an honest length", () => {
    expect(tourFor("phone").length).toBeLessThanOrEqual(28);
    expect(tourFor("computer").length).toBeLessThanOrEqual(29);
    expect(TOUR[0].spots[0].text).toMatch(/about six minutes/);
  });

  it("leaves words up long enough to read before he taps, longer for more words", () => {
    expect(readingMs("Tapping Approve.")).toBeGreaterThanOrEqual(1800);
    const long = "word ".repeat(40);
    expect(readingMs(long)).toBeGreaterThan(readingMs("Tapping your account, up here, to open your account menu."));
    expect(readingMs("word ".repeat(400))).toBeLessThanOrEqual(9000);
  });
});

describe("scrolling a stop into view", () => {
  const view = { scrollY: 1000, top: 64, bottom: 800, maxScroll: 5000 };

  it("puts a small spot a little above the middle of the clear part", () => {
    const top = scrollFor({ top: 1500, height: 60 }, view, 200);
    const onScreen = 1500 - (top - 1000);
    expect(onScreen).toBeGreaterThan(64);
    expect(onScreen + 60).toBeLessThan(800 - 200);
  });

  it("puts a tall spot just under the top bar", () => {
    const top = scrollFor({ top: 900, height: 600 }, view, 96);
    expect(900 - (top - 1000)).toBe(64 + 16);
  });

  it("never scrolls past either end of the page", () => {
    expect(scrollFor({ top: -2000, height: 50 }, view, 96)).toBe(0);
    expect(scrollFor({ top: 9000, height: 50 }, view, 96)).toBe(5000);
  });
});

describe("where his small copy and the bubble hover in Calm and Quiet", () => {
  const area = { left: 12, top: 64, right: 1268, bottom: 700 };
  const card = { width: 300, height: 150 };
  const overlaps = (a: { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it("sits right beside a small spot, never on the spot", () => {
    const spot = { left: 100, top: 300, right: 200, bottom: 340 };
    const place = placeGuide(spot, card, area, 44);
    expect(place.side).toBe("right");
    expect(place.mark.x - spot.right).toBeLessThan(20);
    expect(overlaps(spot, { left: place.card.x, top: place.card.y, right: place.card.x + 300, bottom: place.card.y + 150 })).toBe(false);
  });

  it("goes under a wide spot when the sides have no room", () => {
    const spot = { left: 20, top: 120, right: 1260, bottom: 260 };
    const place = placeGuide(spot, card, area, 44);
    expect(place.side).toBe("below");
    expect(place.mark.y).toBeGreaterThan(spot.bottom);
  });

  it("goes above a spot at the bottom of the screen", () => {
    const spot = { left: 20, top: 600, right: 1260, bottom: 690 };
    expect(placeGuide(spot, card, area, 44).side).toBe("above");
  });

  it("sits in the middle when there's nothing to point at", () => {
    const place = placeGuide(null, card, area, 44);
    expect(place.side).toBe("center");
    expect(place.card.x).toBeCloseTo((12 + 1268) / 2 - 150);
  });
});

describe("his three promises beside any spot, on any screen", () => {
  type B = { left: number; top: number; right: number; bottom: number };
  const ov = (a: B, b: B) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const gap = (a: B, b: B) => Math.hypot(Math.max(a.left - b.right, 0, b.left - a.right), Math.max(a.top - b.bottom, 0, b.top - a.bottom));
  // A fixed pseudo-random sequence, so a failure can be replayed.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const screens = [
    { left: 8, top: 70, right: 382, bottom: 750 },
    { left: 8, top: 70, right: 1272, bottom: 712 },
    { left: 8, top: 70, right: 632, bottom: 390 },
  ];

  it("keeps the bubble fully on screen and never on him, wherever the spot is", () => {
    for (const area of screens) {
      for (let i = 0; i < 400; i++) {
        const W = area.right - area.left;
        const H = area.bottom - area.top;
        const sw = 20 + rnd() * W * 0.9;
        const sh = 20 + rnd() * H * 0.6;
        const left = area.left - 40 + rnd() * (W + 40 - sw);
        const top = area.top - 60 + rnd() * (H + 80 - sh);
        const spot = { left, top, right: left + sw, bottom: top + sh };
        const card = { width: Math.min(300, W - 4), height: Math.min(140 + rnd() * 120, H - 70) };
        const p = placeGuide(spot, card, area, 56);
        const c = { left: p.card.x, top: p.card.y, right: p.card.x + card.width, bottom: p.card.y + card.height };
        const m = { left: p.mark.x, top: p.mark.y, right: p.mark.x + 56, bottom: p.mark.y + 56 };
        expect(c.left).toBeGreaterThanOrEqual(area.left);
        expect(c.right).toBeLessThanOrEqual(area.right + 0.01);
        expect(c.top).toBeGreaterThanOrEqual(area.top);
        expect(c.bottom).toBeLessThanOrEqual(area.bottom + 0.01);
        expect(ov(c, m)).toBeLessThan(1);
      }
    }
  });

  it("hovers right next to a spot that leaves room, without covering the spot", () => {
    for (const area of screens) {
      for (let i = 0; i < 400; i++) {
        const W = area.right - area.left;
        const H = area.bottom - area.top;
        const sw = 20 + rnd() * W * 0.45;
        const sh = 20 + rnd() * H * 0.3;
        const left = area.left + rnd() * (W - sw);
        const top = area.top + rnd() * (H - sh);
        const spot = { left, top, right: left + sw, bottom: top + sh };
        const card = { width: Math.min(276, W - 80), height: Math.min(200, H * 0.4) };
        const p = placeGuide(spot, card, area, 56);
        const m = { left: p.mark.x, top: p.mark.y, right: p.mark.x + 56, bottom: p.mark.y + 56 };
        const c = { left: p.card.x, top: p.card.y, right: p.card.x + card.width, bottom: p.card.y + card.height };
        const why = JSON.stringify({ area, spot, card, p });
        expect(ov(m, spot), why).toBeLessThan(1);
        expect(gap(m, spot), why).toBeLessThanOrEqual(32);
        // A bubble can only stay off the spot when one side of the spot has room for the bubble and him.
        const room =
          spot.top - area.top >= card.height + 56 + 22 ||
          area.bottom - spot.bottom >= card.height + 56 + 22 ||
          spot.left - area.left >= card.width + 56 + 22 ||
          area.right - spot.right >= card.width + 56 + 22;
        if (room) expect(ov(c, spot), why).toBeLessThan(1);
      }
    }
  });

  it("on a phone, a big open menu still gets him beside the menu and the bubble clear of the menu", () => {
    const area = { left: 8, top: 70, right: 382, bottom: 750 };
    const menu = { left: 102, top: 40, right: 390, bottom: 465 };
    const card = { width: 276, height: 240 };
    const p = placeGuide(menu, card, area, 56);
    const m = { left: p.mark.x, top: p.mark.y, right: p.mark.x + 56, bottom: p.mark.y + 56 };
    const c = { left: p.card.x, top: p.card.y, right: p.card.x + 276, bottom: p.card.y + 240 };
    expect(ov(c, menu)).toBe(0);
    expect(ov(c, m)).toBe(0);
    expect(ov(m, menu)).toBe(0);
    expect(gap(m, menu)).toBeLessThanOrEqual(24);
  });
});

describe("the plan stops", () => {
  it("show online only: the app on your own computer has no plans", () => {
    expect(tourFor("computer").map((s) => s.id)).toContain("plan");
    expect(tourFor("phone", false).map((s) => s.id)).not.toContain("plan");
    expect(tourFor("computer", false).map((s) => s.id)).not.toContain("plan");
  });
});
