import { describe, expect, it } from "vitest";
import { addClientVoice } from "@/lib/clientVoices";
import { checkText, fixEverything } from "@/lib/companion/checks";
import { createShoot } from "@/lib/newShoot";
import { writingRulesFor } from "@/lib/service";
import { getSettings, updateSettings } from "@/lib/settings";
import {
  DEFAULT_WRITING_RULES,
  addSignOff,
  buildWeekRulesSection,
  buildWritingRulesSection,
  cleanWritingRules,
  emojiIn,
  endsWithSignOff,
  noRules,
  type WritingRules,
} from "@/lib/writingRules";
import { useTempDataDir } from "./helpers";

/** Writing rules (Settings > Writing, lib/writingRules.ts). */

const rules = (patch: Partial<WritingRules>): WritingRules => ({ ...DEFAULT_WRITING_RULES, ...patch });

describe("writing rules", () => {
  useTempDataDir();

  it("keep only valid choices, and tidy the words", () => {
    expect(cleanWritingRules(undefined)).toEqual(DEFAULT_WRITING_RULES);
    expect(cleanWritingRules({ emoji: "lots", hashtags: 30, cta: "  Book   now ", ctaExact: "yes", signOff: "\n– Ana\n" })).toEqual({
      emoji: "voice",
      hashtags: 3,
      cta: "Book now",
      ctaExact: false,
      signOff: "– Ana",
      shoots: "",
      area: "",
      book: "",
    });
    expect(cleanWritingRules({ hashtags: 0 }).hashtags).toBe(0);
    // A saved null is "Match my voice", chosen on purpose; never chosen is the marketing default.
    expect(cleanWritingRules({ hashtags: null }).hashtags).toBeNull();
    expect(cleanWritingRules({}).hashtags).toBe(3);
    expect(cleanWritingRules({ signOff: "x".repeat(200) }).signOff).toHaveLength(60);
    expect(noRules(rules({ hashtags: null }))).toBe(true);
    expect(noRules(DEFAULT_WRITING_RULES)).toBe(false);
  });

  it("change nothing in the request when every rule is left to your voice", () => {
    const none = rules({ hashtags: null });
    for (const kind of ["narrative", "carousel", "reel", "blog"] as const) {
      expect(buildWritingRulesSection(none, kind).includes("Hashtags")).toBe(false);
    }
    expect(buildWritingRulesSection(none, "narrative")).toBe("");
    expect(buildWritingRulesSection(none, "blog")).toBe("");
  });

  it("market by default: a few specific hashtags and search words on social posts, never on the story", () => {
    const social = buildWritingRulesSection(DEFAULT_WRITING_RULES, "carousel");
    expect(social).toContain("at most 3");
    expect(social).toMatch(/first sentence name the kind of shoot/);
    expect(buildWritingRulesSection(DEFAULT_WRITING_RULES, "narrative")).toBe("");
    expect(buildWritingRulesSection(DEFAULT_WRITING_RULES, "blog")).not.toMatch(/Hashtags/);
  });

  it("use your business: area for search words, never as where the shoot was, and a booking line", () => {
    const biz = rules({ shoots: "weddings", area: "Sonoma County", book: "anaphoto.com/contact" });
    const social = buildWritingRulesSection(biz, "carousel");
    expect(social).toContain("they shoot weddings; they work in and around Sonoma County");
    expect(social).toMatch(/Never say this shoot happened in that area/);
    expect(social).toMatch(/pointing to: "anaphoto\.com\/contact"/);
    expect(social).toMatch(/link in bio/);
    // Your own call to action wins over the booking line.
    const own = buildWritingRulesSection({ ...biz, cta: "DM me for 2027 dates" }, "carousel");
    expect(own).toContain("DM me for 2027 dates");
    expect(own).not.toMatch(/pointing to:/);
    // A week carries the booking line in two posts at most.
    expect(buildWeekRulesSection(biz)).toMatch(/In at most two of the week's posts: End with one short, plain line/);
  });

  it("tell the writer each rule, social posts all of them and the blog only the ending", () => {
    const set = rules({ emoji: "none", hashtags: 3, cta: "Booking 2027. Link in bio.", signOff: "– Ana" });
    const social = buildWritingRulesSection(set, "carousel");
    expect(social).toContain("WRITING RULES");
    expect(social).toContain('"postCaption"');
    expect(social).toContain("No emoji at all.");
    expect(social).toContain("at most 3");
    expect(social).toMatch(/a little differently from last time.*"Booking 2027\. Link in bio\."/);
    expect(social).toContain('exactly as written: "– Ana"');
    expect(social).toMatch(/replace rule 4/);

    const blog = buildWritingRulesSection(set, "blog");
    expect(blog).not.toMatch(/Emoji|Hashtags/);
    expect(blog).toContain("Booking 2027");
    expect(blog).toContain("– Ana");
    expect(buildWritingRulesSection(set, "narrative")).toBe("");
    expect(buildWritingRulesSection({ ...set, ctaExact: true }, "reel")).toMatch(/word for word: "Booking 2027/);

    // A week of posts carries the call to action only now and then.
    expect(buildWeekRulesSection(set)).toMatch(/at most two of the week's posts/);
  });

  it("are saved with the settings, a part at a time", async () => {
    await updateSettings({ writing: { hashtags: 5, signOff: "– Ana" } });
    await updateSettings({ writing: { emoji: "few" } });
    expect((await getSettings()).writing).toEqual(rules({ hashtags: 5, signOff: "– Ana", emoji: "few" }));
    await expect(updateSettings({ writing: "lots" })).rejects.toMatchObject({ status: 400 });
  });

  it("apply to your own voice only, not a client's", async () => {
    await updateSettings({ writing: { signOff: "– Ana" } });
    const own = await createShoot({ name: "Maya and Jordan", plan: "studio" });
    expect(await writingRulesFor(own, "carousel")).toContain("– Ana");
    const voice = await addClientVoice("Ember Bakery");
    const client = await createShoot({ name: "Menu launch", creatorId: voice.id, plan: "studio" });
    expect(await writingRulesFor(client, "carousel")).toBe("");
  });

  it("count emoji, and find and add the sign-off before any hashtags", () => {
    expect(emojiIn("Golden hour ☀️ and cake 🎂🇺🇸 1️⃣ 👩‍👩‍👧")).toHaveLength(5);
    expect(endsWithSignOff("What a day.\n\n– Ana\n\n#bostonwedding", "– Ana")).toBe(true);
    expect(endsWithSignOff("What a day.", "– Ana")).toBe(false);
    expect(addSignOff("What a day.\n\n#bostonwedding #elopement", "– Ana")).toBe("What a day.\n\n– Ana\n\n#bostonwedding #elopement");
  });

  it("are what the companion holds your captions to", () => {
    const ctx = { rules: rules({ emoji: "none", hashtags: 1, signOff: "– Ana" }) };
    const text = "What a day 🎉 at the barn.\n\n#bostonwedding #barnwedding";
    const found = checkText(text, { rules: true }, ctx).map((c) => c.id);
    expect(found).toEqual(expect.arrayContaining(["hashtags", "emoji-rule", "sign-off"]));
    // Fields that aren't posted captions aren't held to them.
    expect(checkText(text, {}, ctx).map((c) => c.id)).not.toContain("sign-off");

    const fixed = fixEverything(text, () => true, { rules: true }, ctx).text;
    expect(fixed).toBe("What a day at the barn.\n\n– Ana\n\n#bostonwedding");
    expect(checkText(fixed, { rules: true }, ctx)).toEqual([]);

    // Without a rule, the general limit of 5 stands.
    expect(checkText("Hi. #a #b #c #d #e #f", { rules: true }, {}).find((c) => c.id === "hashtags")?.say).toBe("Lots of hashtags.");
  });
});
