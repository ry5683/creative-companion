import { describe, expect, it } from "vitest";
import {
  cleanHandle,
  cleanWebsite,
  collaboratorsOf,
  creditsLine,
  creditsMarkdown,
  readCredits,
  roleForLabel,
  withCredits,
  type Credit,
} from "@/lib/credits";
import { blogToMarkdown } from "@/lib/drafts";
import { buildContext } from "@/lib/prompts";
import { applyPatch } from "@/lib/service";
import { createProject } from "@/lib/store";
import { forgetVendor, getVendors, rememberVendors } from "@/lib/vendors";
import { useTempDataDir } from "./helpers";

let n = 0;
const id = () => `id-${++n}`;
const credit = (over: Partial<Credit>): Credit => ({ id: id(), role: "", name: "", handle: "", website: "", collab: false, ...over });

const planner = credit({ role: "Planning", name: "Rosewood Events", handle: "rosewoodevents", website: "https://rosewood.example/" });
const florist = credit({ role: "Flowers", name: "Wild Stem" });

describe("vendor credits", () => {
  it("cleans Instagram usernames as typed or pasted", () => {
    expect(cleanHandle("@Wild.Stem")).toBe("wild.stem");
    expect(cleanHandle("https://www.instagram.com/wild_stem/?hl=en")).toBe("wild_stem");
    expect(cleanHandle("wild stem")).toBe("");
    expect(cleanHandle("a".repeat(31))).toBe("");
    expect(cleanHandle(42)).toBe("");
  });

  it("turns typed websites into links and refuses the rest", () => {
    expect(cleanWebsite("wildstem.com")).toBe("https://wildstem.com/");
    expect(cleanWebsite("javascript:alert(1)")).toBe("");
    expect(cleanWebsite("https://user:pw@wildstem.com")).toBe("");
    expect(cleanWebsite("nothing")).toBe("");
  });

  it("keeps at most three collaborators, and only ones with a username", () => {
    const list = readCredits(
      [
        { name: "A", handle: "a", collab: true },
        { name: "B", collab: true },
        { name: "C", handle: "c", collab: true },
        { name: "D", handle: "d", collab: true },
        { name: "E", handle: "e", collab: true },
        { name: "  ", handle: "nobody" },
      ],
      id,
    );
    expect(list.map((c) => c.name)).toEqual(["A", "B", "C", "D", "E"]);
    expect(collaboratorsOf(list)).toEqual(["a", "c", "d"]);
  });

  it("tags on Instagram and Threads, names elsewhere", () => {
    expect(creditsLine([planner, florist], "instagram")).toBe("Planning @rosewoodevents · Flowers Wild Stem");
    expect(creditsLine([planner, florist], "facebook")).toBe("Planning: Rosewood Events · Flowers: Wild Stem");
    expect(creditsLine([], "instagram")).toBe("");
  });

  it("adds the credits once, and only when they fit the platform", () => {
    const once = withCredits("A lovely day.", [planner], "instagram");
    expect(once).toBe("A lovely day.\n\nPlanning @rosewoodevents");
    expect(withCredits(once, [planner], "instagram")).toBe(once);
    const long = "x".repeat(270);
    expect(withCredits(long, [planner], "x")).toBe(long);
  });

  it("lists vendors in the blog post, linked to their websites", () => {
    expect(creditsMarkdown([planner, florist])).toBe(
      "## Vendors\n\n- Planning: [Rosewood Events](https://rosewood.example/)\n- Flowers: Wild Stem",
    );
  });

  it("knows which details name a vendor", () => {
    expect(roleForLabel("Planner")).toBe("Planning");
    expect(roleForLabel("Florist")).toBe("Flowers");
    expect(roleForLabel("Venue")).toBe("Venue");
    expect(roleForLabel("Couple")).toBeNull();
  });
});

describe("vendors remembered across shoots", () => {
  useTempDataDir();

  it("remembers new vendors, counts each shoot once and keeps what was known", async () => {
    await rememberVendors([planner]);
    await rememberVendors([planner], [planner]);
    let vendors = await getVendors();
    expect(vendors).toHaveLength(1);
    expect(vendors[0]).toMatchObject({ name: "Rosewood Events", handle: "rosewoodevents", uses: 1 });

    // A new shoot credits them without a username: it's kept, and counted.
    await rememberVendors([credit({ name: "rosewood events" })]);
    vendors = await getVendors();
    expect(vendors[0]).toMatchObject({ handle: "rosewoodevents", uses: 2 });

    vendors = await forgetVendor(vendors[0].id);
    expect(vendors).toEqual([]);
  });

  it("saves credits from the shoot page and tells the writer about them", async () => {
    const project = await createProject("Maya and Jordan");
    const saved = await applyPatch(project.id, { credits: [{ ...planner, collab: true }] });
    expect(saved.credits?.[0]).toMatchObject({ name: "Rosewood Events", collab: true });
    expect((await getVendors()).map((v) => v.name)).toEqual(["Rosewood Events"]);
    const context = buildContext(saved);
    expect(context).toContain("VENDOR CREDITS");
    expect(context).toContain("Planning: Rosewood Events");
    expect(blogToMarkdown({ ...saved, blog: { title: "T", body: "B", generated: { title: "T", body: "B" }, narrativeSnapshot: "", approved: false, version: 1 } as never })).toContain(
      "## Vendors",
    );
  });
});
