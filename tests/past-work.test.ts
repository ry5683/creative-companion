import http from "node:http";
import type { AddressInfo, LookupFunction } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { bluesky } from "@/lib/social/providers/bluesky";
import { instagram } from "@/lib/social/providers/instagram";
import { getBrandVoice, applyBrandVoicePatch, scrubSpecifics } from "@/lib/brandVoice";
import { createCreator } from "@/lib/creators";
import { buildExamplesSection, examplesFor, isPrivateShoot, pickExamples, type ExampleSources } from "@/lib/examples";
import { bestForProfile, forgetPastWork, fromBlog, fromSocial, getPastWork, learnVoiceFromPastWork, readBlogFromSite, savePastPosts, type PastPost } from "@/lib/pastWork";
import { writingStyle } from "@/lib/service";
import { announcedFeeds, parseFeed, plainText } from "@/lib/site/feed";
import { fetchBlogPosts } from "@/lib/site/fetchSite";
import { createProject } from "@/lib/store";
import { confidenceFrom } from "@/lib/voiceConfidence";
import type { CarouselContent, CreatorLearning, FeedbackEvent, Project } from "@/lib/types";
import { useTempDataDir } from "./helpers";

const RSS = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Journal</title>
<item><title>Fog on the hill</title><link>https://lakelight.photo/journal/fog</link><pubDate>Tue, 03 Nov 2026 10:00:00 GMT</pubDate>
<content:encoded><![CDATA[<p>The fog sat on the hill all morning. We waited.</p><p>Then the light came through &amp; everyone went quiet. It&#8217;s the part I remember.</p>]]></content:encoded></item>
<item><title>Short</title><link>https://lakelight.photo/journal/short</link><description>Link in bio.</description></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Notes</title>
<entry><title>A muddy field</title><link rel="alternate" href="https://example.com/a"/><published>2026-10-01T09:00:00Z</published>
<content type="html">&lt;p&gt;Two families, one very muddy field, and a dog who did not want to be in the photos.&lt;/p&gt;</content></entry></feed>`;

describe("reading a blog's feed", () => {
  it("reads RSS with full posts, turning HTML into plain paragraphs", () => {
    const posts = parseFeed(RSS);
    expect(posts).toHaveLength(2);
    expect(posts[0].title).toBe("Fog on the hill");
    expect(posts[0].url).toBe("https://lakelight.photo/journal/fog");
    expect(posts[0].at).toBe("2026-11-03T10:00:00.000Z");
    expect(posts[0].text).toBe("The fog sat on the hill all morning. We waited.\n\nThen the light came through & everyone went quiet. It’s the part I remember.");
  });

  it("reads Atom, with escaped HTML in the content", () => {
    const [post] = parseFeed(ATOM);
    expect(post.title).toBe("A muddy field");
    expect(post.url).toBe("https://example.com/a");
    expect(post.text).toBe("Two families, one very muddy field, and a dog who did not want to be in the photos.");
  });

  it("finds the feed a page announces, but not its comments feed, and ignores pages that aren't feeds", () => {
    const html = `<head><link rel="alternate" type="application/rss+xml" title="Comments" href="/comments/feed"><link rel="alternate" type="application/rss+xml" href="/journal?format=rss&amp;x=1"></head>`;
    expect(announcedFeeds(html)).toEqual(["/journal?format=rss&x=1"]);
    expect(parseFeed("<html><body>Hi</body></html>")).toEqual([]);
    expect(plainText("a<br>b<script>x()</script>")).toBe("a\nb");
  });

  it("keeps only blog posts with enough words to learn from", () => {
    const kept = fromBlog(parseFeed(RSS));
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ source: "blog", kind: "blog", url: "https://lakelight.photo/journal/fog" });
    expect(kept[0].text.startsWith("Fog on the hill\n\nThe fog sat")).toBe(true);
  });
});

describe("fetching a blog from the person's site", () => {
  const toLocal: LookupFunction = (_host, options, callback) => {
    if (options.all) (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address: "127.0.0.1", family: 4 }]);
    else callback(null, "127.0.0.1", 4);
  };
  let server: http.Server;
  let port = 0;
  const asked: string[] = [];
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      asked.push(req.url ?? "");
      if (req.url === "/") {
        res.writeHead(200, { "Content-Type": "text/html" });
        return res.end(`<html><head><link rel="alternate" type="application/rss+xml" href="https://elsewhere.example/feed"></head><body>Hi</body></html>`);
      }
      if (req.url === "/blog?format=rss") {
        res.writeHead(200, { "Content-Type": "application/rss+xml" });
        return res.end(RSS);
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("tries the usual places when the page announces a feed on another site, and stops at the first that works", async () => {
    const posts = await fetchBlogPosts("lakelight.photo", { lookup: toLocal, port });
    expect(posts[0]?.title).toBe("Fog on the hill");
    // The feed on another site was never asked for, and the search stopped at Squarespace's address.
    expect(asked).toEqual(["/", "/feed", "/blog?format=rss"]);
  });
});

describe("learning from past work", () => {
  useTempDataDir();

  const caption = (text: string, reactions?: number, at = "2026-11-01T00:00:00.000Z") => ({ id: text.slice(0, 8), text, url: null, at, ...(reactions !== undefined ? { reactions } : {}) });

  it("keeps social posts with words in them, and forgets them when asked", async () => {
    const posts = fromSocial("instagram", [caption("📸"), caption("the fog sat on the hill all morning. we waited. then the light came through.", 80)]);
    expect(posts).toHaveLength(1);
    await savePastPosts("studio", "instagram", posts);
    expect((await getPastWork()).posts).toHaveLength(1);
    await forgetPastWork("studio", "instagram");
    expect((await getPastWork()).posts).toHaveLength(0);
  });

  it("picks the best-liked posts for a profile, mixing captions and blog posts", () => {
    const at = "2026-11-01T00:00:00.000Z";
    const posts: PastPost[] = [
      { id: "c1", source: "instagram", kind: "caption", text: "a", url: null, at, reactions: 5 },
      { id: "c2", source: "instagram", kind: "caption", text: "b", url: null, at, reactions: 90 },
      { id: "b1", source: "blog", kind: "blog", text: "c", url: null, at },
    ];
    expect(bestForProfile(posts).map((p) => p.id)).toEqual(["c2", "b1", "c1"]);
  });

  it("writes a profile from the posts and puts it to use, without touching one the person already has", async () => {
    await savePastPosts(
      "studio",
      "instagram",
      fromSocial("instagram", [
        caption("the fog sat on the hill all morning. we waited. then the light came through right as they turned around."),
        caption("small wedding, twelve people, one long table under the oaks. nobody looked at their phone once."),
      ]),
    );
    expect(await learnVoiceFromPastWork()).toBe(true);
    const voice = await getBrandVoice();
    expect(voice.approved).toBe(true);
    expect(voice.fromPosts).toBe(true);
    expect(voice.samples).toHaveLength(2);
    // Once there is a profile, more posts never replace it.
    expect(await learnVoiceFromPastWork()).toBe(false);
    // Editing it makes it the person's own: the "from your posts" mark goes.
    await applyBrandVoicePatch({ profile: { ...voice.profile, tone: "Mine now." } });
    expect((await getBrandVoice()).fromPosts).toBeUndefined();
  });

  it("reads the blog from the site the person connected and learns from it", async () => {
    const read = await readBlogFromSite("lakelight.photo", { fetch: async () => parseFeed(RSS) });
    expect(read).toBe(1);
    expect((await getPastWork()).posts[0].source).toBe("blog");
  });

  it("puts examples of their own writing into the draft request", async () => {
    await savePastPosts("studio", "instagram", fromSocial("instagram", [caption("the fog sat on the hill all morning with Priya and Sam. we waited, then the light came through.")]));
    const project = await createProject("Hill elopement");
    const { style } = await writingStyle(project, "carousel");
    expect(style).toContain("HOW THEY HAVE WRITTEN BEFORE");
    expect(style).toContain("the fog sat on the hill all morning with [name] and [name]");
    // A client's voice never gets the photographer's past posts.
    const client = await createCreator({ name: "Juniper & Vale", client: true });
    expect(await examplesFor(await createProject("Their launch", client.id), "carousel")).toEqual([]);
    // The private story is never written from examples.
    expect((await writingStyle(project, "narrative")).style).not.toContain("HOW THEY HAVE WRITTEN BEFORE");
  });
});

describe("picking examples", () => {
  const content = (postCaption: string): CarouselContent => ({ concept: "", slides: [], postCaption });
  function shoot(id: string, over: Partial<Project> & { caption?: string; edited?: string } = {}): Project {
    const { caption, edited, ...rest } = over;
    return {
      id,
      name: id,
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-20T00:00:00.000Z",
      details: [],
      notes: [],
      photos: [],
      narrative: null,
      blog: null,
      carousel: caption
        ? ({ ...content(edited ?? caption), generated: content(caption), approved: true, generatedAt: "", provider: "mock", narrativeSnapshot: "" } as Project["carousel"])
        : null,
      ...rest,
    };
  }
  const empty: ExampleSources = { projects: [], past: [], measured: [] };
  const long = (s: string) => `${s} — and the rest of the day went the way good days do, slowly and then all at once.`;

  it("prefers drafts they edited, then ones approved as written, then past posts", () => {
    const here = shoot("here");
    const sources: ExampleSources = {
      projects: [shoot("a", { caption: long("as written") }), shoot("b", { caption: long("first try"), edited: long("their own words") })],
      past: [{ id: "p", source: "instagram", kind: "caption", text: long("from instagram"), url: null, at: "2026-01-01T00:00:00.000Z" }],
      measured: [],
    };
    const picked = pickExamples(here, "carousel", sources, Date.parse("2026-12-01"));
    expect(picked.map((e) => e.text.split(" —")[0])).toEqual(["their own words", "as written", "from instagram"]);
    expect(picked[0].from).toContain("after editing");
  });

  it("never uses the shoot being written, the tour's sample, a private shoot or another voice's work", () => {
    const here = shoot("here", { caption: long("this shoot") });
    const projects = [
      here,
      shoot("sample", { caption: long("tour"), sample: true }),
      { ...shoot("private", { caption: long("private") }), okToPost: "no" } as Project,
      shoot("client", { caption: long("client"), creatorId: "11111111-1111-4111-8111-111111111111" }),
    ];
    expect(isPrivateShoot(projects[2])).toBe(true);
    expect(pickExamples(here, "carousel", { ...empty, projects })).toEqual([]);
    // A client's voice never sees the photographer's shoots.
    const forClient = shoot("c2", { creatorId: "11111111-1111-4111-8111-111111111111" });
    expect(pickExamples(forClient, "carousel", { ...empty, projects: [shoot("own", { caption: long("mine") })] })).toEqual([]);
  });

  it("takes names, years, handles and links out, and leaves no section when there's nothing", () => {
    expect(scrubSpecifics("Shot with Priya at Hollyhock Farm in 2025, and Priya's dad cried. Thanks @juniper.vale https://x.co/a")).toBe(
      "Shot with [name] at [name] [name] in [year], and [name]'s dad cried. Thanks @[account]",
    );
    expect(buildExamplesSection([])).toBe("");
  });
});

describe("how well it knows someone", () => {
  const approve = (version: number, edited: boolean, i: number): FeedbackEvent => ({
    id: `e${i}`,
    at: `2026-11-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
    projectId: `p${i}`,
    kind: "carousel",
    component: "whole",
    version,
    verdict: "approve",
    text: "",
    scope: null,
    source: "manual",
    snapshot: "",
    edited,
  });
  const learning = (events: FeedbackEvent[]): CreatorLearning => ({ preferences: [], events });

  it("is new with nothing, learning once there's anything, and knows them once most drafts go out as written", () => {
    expect(confidenceFrom({ learning: learning([]), pastPosts: {}, hasProfile: false }).level).toBe("new");
    const some = confidenceFrom({ learning: learning([approve(1, true, 0)]), pastPosts: { instagram: 12 }, hasProfile: false });
    expect(some.level).toBe("learning");
    expect(some.line).toContain("12 posts on your Instagram");
    expect(some.asks).toBe(true);
    const knows = confidenceFrom({ learning: learning([approve(1, false, 0), approve(1, false, 1), approve(2, false, 2), approve(1, false, 3)]), pastPosts: {}, hasProfile: false });
    expect(knows.level).toBe("knows");
    expect(knows.recent).toEqual({ approved: 4, asWritten: 3 });
    expect(knows.asks).toBe(false);
  });

  it("knows them sooner when it has read many of their posts and wrote a profile from them", () => {
    const events = [approve(1, false, 0), approve(1, true, 1)];
    expect(confidenceFrom({ learning: learning(events), pastPosts: { instagram: 30 }, hasProfile: true }).level).toBe("knows");
    expect(confidenceFrom({ learning: learning(events), pastPosts: { instagram: 30 }, hasProfile: false }).level).toBe("learning");
  });
});

describe("reading earlier posts from a connected account", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));

  it("Instagram: captions with likes and comments, skipping photo-only posts", async () => {
    const fetch = answer({
      data: [
        { id: "1", caption: "the fog sat on the hill", permalink: "https://www.instagram.com/p/1/", timestamp: "2026-11-01T10:00:00+0000", like_count: 40, comments_count: 2 },
        { id: "2", permalink: "https://www.instagram.com/p/2/", timestamp: "2026-10-01T10:00:00+0000" },
      ],
    });
    vi.stubGlobal("fetch", fetch);
    const posts = await instagram.fetchEarlierPosts!({ account: { id: "me", name: "Me", handle: "@me" }, tokens: { access: "t" } }, 50);
    expect(posts).toEqual([{ id: "1", text: "the fog sat on the hill", url: "https://www.instagram.com/p/1/", at: "2026-11-01T10:00:00.000Z", reactions: 42 }]);
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toContain("/me/media?fields=id%2Ccaption");
  });

  it("Bluesky: the person's own posts, leaving reposts out", async () => {
    vi.stubGlobal(
      "fetch",
      answer({
        feed: [
          { post: { uri: "at://did:me/app.bsky.feed.post/abc", record: { text: "a muddy field", createdAt: "2026-11-02T00:00:00.000Z" }, likeCount: 3, replyCount: 1 } },
          { reason: { $type: "repost" }, post: { uri: "at://did:x/app.bsky.feed.post/zzz", record: { text: "someone else", createdAt: "2026-11-02T00:00:00.000Z" } } },
        ],
      }),
    );
    const posts = await bluesky.fetchEarlierPosts!({ account: { id: "did:me", name: "Me", handle: "@me.bsky.social" }, tokens: { access: "t" } }, 50);
    expect(posts).toEqual([{ id: "at://did:me/app.bsky.feed.post/abc", text: "a muddy field", url: "https://bsky.app/profile/me.bsky.social/post/abc", at: "2026-11-02T00:00:00.000Z", reactions: 4 }]);
  });
});
