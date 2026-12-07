import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// These cover posting straight to the platforms, which is switched off by default (lib/social/directPosting.ts).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_CC_DIRECT_POSTING = "on";
});
import { emptyInbox, headline, learnFromSent, MAX_ITEMS, mergeItems, sortItems, type InboxItem } from "@/lib/social/inbox";
import { mockReplies } from "@/lib/social/providers";
import { connectWithPassword, finishConnect, startConnect } from "@/lib/social/publishServer";
import { applyDrafts, buildRepliesPrompt, redraft, replies, sendReply, setSkipped, waitingCount } from "@/lib/social/repliesServer";
import { useTempDataDir } from "./helpers";

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "1",
    key: "instagram:1",
    platform: "instagram",
    kind: "comment",
    from: { id: "u1", name: "Maya", handle: "@maya" },
    text: "Are you free June 14?",
    at: "2026-12-07T10:00:00Z",
    replyTo: { comment: "1" },
    category: "other",
    draft: "",
    why: "",
    status: "new",
    ...over,
  };
}

describe("the replies inbox, as plain rules", () => {
  it("puts people asking to book first, new before answered, newest first", () => {
    const sorted = sortItems([
      item({ key: "a", category: "thanks", at: "2026-12-07T12:00:00Z" }),
      item({ key: "b", category: "lead", status: "sent" }),
      item({ key: "c", category: "lead", at: "2026-12-07T09:00:00Z" }),
      item({ key: "d", category: "lead", at: "2026-12-07T11:00:00Z" }),
      item({ key: "e", category: "question" }),
    ]);
    expect(sorted.map((i) => i.key)).toEqual(["d", "c", "e", "a", "b"]);
  });

  it("keeps drafts and answers when the same comment comes back, and drops old answered ones first", () => {
    const kept = mergeItems([item({ draft: "Mine", status: "sent" })], [item({ draft: "New" }), item({ key: "instagram:2", id: "2" })]);
    expect(kept).toHaveLength(2);
    expect(kept[0]).toMatchObject({ draft: "Mine", status: "sent" });
    const many = Array.from({ length: MAX_ITEMS }, (_, n) => item({ key: `k${n}`, status: n === 0 ? "sent" : "new" }));
    const after = mergeItems(many, [item({ key: "fresh" })]);
    expect(after).toHaveLength(MAX_ITEMS);
    expect(after.some((i) => i.key === "k0")).toBe(false);
    expect(after.some((i) => i.key === "fresh")).toBe(true);
  });

  it("learns only from replies the person changed", () => {
    expect(learnFromSent([], "Hi", "Thanks!", "  thanks! ")).toEqual([]);
    expect(learnFromSent([], "Hi", "Thanks!", "Hey you, thank you")).toEqual([{ theirs: "Hi", reply: "Hey you, thank you" }]);
  });

  it("says what's waiting in a sentence, without counting spam", () => {
    expect(headline([])).toBe("You're all caught up.");
    expect(headline([item({ category: "lead" }), item({ category: "thanks" }), item({ category: "spam" })])).toBe(
      "1 person asking to book or buy, and 1 more to answer.",
    );
    expect(headline([item({ category: "question" }), item({ category: "question" })])).toBe("2 replies ready for you to check.");
  });

  it("reads the AI's answer safely: unknown categories, missing entries, spam gets no draft, long replies are cut", () => {
    const items = [item(), item({ key: "x:2", platform: "x" }), item({ key: "3" })];
    applyDrafts(items, JSON.stringify({ replies: [{ n: 1, category: "lead", why: "asks for a date", reply: "Yes!" }, { n: 2, category: "spam", reply: "Hi" }, { n: 9, reply: "?" }, { n: 3, category: "weird", reply: "a".repeat(5000) }] }));
    expect(items[0]).toMatchObject({ category: "lead", why: "asks for a date", draft: "Yes!" });
    expect(items[1]).toMatchObject({ category: "spam", draft: "" });
    expect(items[2].category).toBe("other");
    expect(items[2].draft).toHaveLength(2200);
  });

  it("gives the AI the platform, the post and how the person really answers", () => {
    const prompt = buildRepliesPrompt([item({ post: { id: "p", text: "Fog at dawn", url: null } })], [{ theirs: "Love it", reply: "You're the best" }], "Wren");
    expect(prompt).toContain("comment on Instagram");
    expect(prompt).toContain("Fog at dawn");
    expect(prompt).toContain("You're the best");
    expect(emptyInbox().items).toEqual([]);
  });
});

describe("replies, end to end (stand-in platforms and AI)", () => {
  useTempDataDir();
  beforeEach(() => {
    vi.stubEnv("CC_SOCIAL", "mock");
    vi.stubEnv("AI_PROVIDER", "mock");
    mockReplies.length = 0;
  });
  afterEach(() => vi.unstubAllEnvs());

  async function connect() {
    const { url, cookie } = await startConnect("instagram", "http://localhost:3000/settings");
    await finishConnect("instagram", new URL(url).searchParams, cookie, "http://localhost:3000/api/social/callback/instagram");
    await connectWithPassword("bluesky", "wren.bsky.social", "abcd-efgh-ijkl-mnop");
  }

  it("shows a friendly empty inbox when nothing is connected", async () => {
    const view = await replies({ refresh: true });
    expect(view).toMatchObject({ items: [], platforms: [], headline: "You're all caught up." });
  });

  it("reads, sorts and drafts; sends what's approved; learns the person's own words", async () => {
    await connect();
    const view = await replies({ refresh: true });
    expect(view.platforms.map((p) => p.platform).sort()).toEqual(["bluesky", "instagram"]);
    expect(view.items).toHaveLength(4);
    const [lead] = view.items;
    expect(lead).toMatchObject({ category: "lead", status: "new" });
    expect(lead.draft).toMatch(/date/);
    expect(view.items.find((i) => i.text.includes("10k followers"))).toMatchObject({ category: "spam", draft: "" });
    expect(view.headline).toMatch(/^1 person asking to book/);

    // Reading again soon after adds nothing and asks no one twice.
    expect((await replies({ refresh: true, force: true })).items).toHaveLength(4);

    const after = await sendReply(lead.key, "Hi Maya! June 14 is open. Where in Big Sur?");
    expect(mockReplies).toEqual([{ platform: "instagram", to: lead.id, text: "Hi Maya! June 14 is open. Where in Big Sur?" }]);
    expect(after.items.find((i) => i.key === lead.key)).toMatchObject({ status: "sent", sent: { text: "Hi Maya! June 14 is open. Where in Big Sur?" } });
    await expect(sendReply(lead.key, "again")).rejects.toThrow(/already answered/);
    await expect(sendReply("instagram:nope", "hi")).rejects.toThrow(/isn't here/);

    const question = after.items.find((i) => i.category === "question")!;
    await expect(sendReply(question.key, "   ")).rejects.toThrow(/Write a reply/);
    await expect(sendReply(question.key, "a".repeat(2201))).rejects.toThrow(/2200 characters/);

    // A draft can be written again, shorter, warmer or more formal.
    const redrafted = await redraft(question.key, "shorter");
    expect(redrafted.items.find((i) => i.key === question.key)?.draft).toBeTruthy();

    await setSkipped(question.key, true);
    expect(await waitingCount()).toEqual({ waiting: 1, leads: 0 });
    await setSkipped(question.key, false);
    expect(await waitingCount()).toEqual({ waiting: 2, leads: 0 });
  });
});
