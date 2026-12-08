import type { Platform } from "../accounts";
import { CAN, PLATFORM_NAMES } from "../accounts";
import { bluesky } from "./bluesky";
import { facebook } from "./facebook";
import { google } from "./google";
import { instagram } from "./instagram";
import { linkedin } from "./linkedin";
import { pinterest } from "./pinterest";
import { threads } from "./threads";
import type { Incoming } from "../inbox";
import type { SocialProvider } from "./types";
import { x } from "./x";

/**
 * Each platform's code, by name. With CC_SOCIAL=mock (for trying the app
 * and for tests), every platform is a stand-in that connects at once and
 * "posts" without reaching anyone, so the whole flow can be seen without
 * any platform accounts.
 */

const REAL: Record<Platform, SocialProvider> = { instagram, facebook, threads, linkedin, x, bluesky, pinterest, google };

export const isMockSocial = () => process.env.CC_SOCIAL === "mock";

/** Replies the stand-in "sent", for tests. */
export const mockReplies: { platform: Platform; to: string; text: string }[] = [];

const MOCK_INCOMING: Record<"instagram" | "facebook", { kind: "comment" | "message"; name: string; handle: string | null; text: string; minutes: number }[]> = {
  instagram: [
    { kind: "message", name: "@maya.and.jordan", handle: "@maya.and.jordan", text: "Hi! We're getting married June 14 next year in Big Sur. Are you available, and what are your packages?", minutes: 25 },
    { kind: "comment", name: "@lenslover", handle: "@lenslover", text: "What lens did you use for the second one?", minutes: 70 },
    { kind: "comment", name: "@ana.r", handle: "@ana.r", text: "This is unreal, the light!!", minutes: 140 },
    { kind: "comment", name: "@growfast_now", handle: "@growfast_now", text: "Promote this on our page for 10k followers, DM us", minutes: 200 },
  ],
  facebook: [{ kind: "comment", name: "Linda Park", handle: null, text: "Do you do family sessions too? Looking for something in October.", minutes: 300 }],
};

/** Posts the stand-in "made", for tests. */
export const mockPosted: { platform: Platform; text: string; photos: number }[] = [];

const MOCK_EARLIER = [
  "the fog sat on the hill all morning. we waited. then the light came through right as they turned around. some days you just get lucky.",
  "small wedding, twelve people, one long table under the oaks. nobody looked at their phone once. that's the whole review.",
  "a quiet one from last weekend. her grandmother's veil, his brother's terrible jokes, and the softest golden hour we've had all year.",
  "two families, one very muddy field, and a dog who absolutely did not want to be in the photos. he's in all of them.",
];

function mock(platform: Platform): SocialProvider {
  return {
    platform,
    configured: () => true,
    authorizeUrl: ({ state, redirectUri }) => `${redirectUri}?${new URLSearchParams({ code: "mock", state })}`,
    async finishConnect() {
      return { account: { id: `mock-${platform}`, name: `Demo ${PLATFORM_NAMES[platform]}`, handle: "@demo" }, tokens: { access: "mock" } };
    },
    async connectWithPassword(handle) {
      return { account: { id: `mock-${platform}`, name: handle || "Demo", handle: `@${handle.replace(/^@/, "") || "demo"}` }, tokens: { access: "mock" } };
    },
    async refresh() {
      return null;
    },
    async fetchIncoming() {
      // A few made-up comments and messages, the same ones each time (so they're only added once), to try the page.
      if (platform !== "instagram" && platform !== "facebook") return [];
      const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
      const post = { id: `${platform}-post-1`, text: "The fog didn't lift until the vows. Then it did, all at once.", url: null };
      return MOCK_INCOMING[platform].map((m, i): Incoming => ({
        id: `${platform}-demo-${i + 1}`,
        kind: m.kind,
        from: { id: `fan-${i}`, name: m.name, handle: m.handle },
        text: m.text,
        at: ago(m.minutes),
        ...(m.kind === "comment" ? { post } : {}),
        replyTo: m.kind === "comment" ? { comment: `${platform}-demo-${i + 1}` } : { recipient: `fan-${i}` },
      }));
    },
    async fetchEarlierPosts() {
      // A few made-up earlier captions, to try learning from past posts.
      const day = 86_400_000;
      return MOCK_EARLIER.map((text, i) => ({ id: `${platform}-earlier-${i + 1}`, text, url: null, at: new Date(Date.now() - (i + 1) * 9 * day).toISOString(), reactions: 40 + ((i * 37) % 90) }));
    },
    async sendReply(_connection, item, text) {
      mockReplies.push({ platform, to: item.id, text });
      return { id: `mock-reply-${mockReplies.length}`, url: null };
    },
    async publish(_connection, post) {
      mockPosted.push({ platform, text: post.text, photos: post.photos.length });
      const id = `mock-${Date.now().toString(36)}-${mockPosted.length}`;
      return { id, url: null };
    },
    ...(CAN[platform].results
      ? {
          async fetchResults(_connection: unknown, externalId: string) {
            // Made-up but steady numbers, the same for a post each time it's read.
            let h = 7;
            for (const c of externalId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
            const likes = 20 + (h % 180);
            return { likes, comments: Math.round(likes / 12), shares: h % 9, saves: (h >> 3) % 15, reach: likes * 9 + (h % 400) };
          },
        }
      : {}),
  };
}

export function providerFor(platform: Platform): SocialProvider {
  return isMockSocial() ? mock(platform) : REAL[platform];
}
