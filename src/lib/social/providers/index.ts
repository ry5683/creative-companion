import type { Platform } from "../accounts";
import { PLATFORM_NAMES } from "../accounts";
import { bluesky } from "./bluesky";
import { facebook } from "./facebook";
import { instagram } from "./instagram";
import { linkedin } from "./linkedin";
import { threads } from "./threads";
import type { SocialProvider } from "./types";
import { x } from "./x";

/**
 * Each platform's code, by name. With CC_SOCIAL=mock (for trying the app
 * and for tests), every platform is a stand-in that connects at once and
 * "posts" without reaching anyone, so the whole flow can be seen without
 * any platform accounts.
 */

const REAL: Record<Platform, SocialProvider> = { instagram, facebook, threads, linkedin, x, bluesky };

export const isMockSocial = () => process.env.CC_SOCIAL === "mock";

/** Posts the stand-in "made", for tests. */
export const mockPosted: { platform: Platform; text: string; photos: number }[] = [];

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
    async publish(_connection, post) {
      mockPosted.push({ platform, text: post.text, photos: post.photos.length });
      const id = `mock-${Date.now().toString(36)}-${mockPosted.length}`;
      return { id, url: null };
    },
  };
}

export function providerFor(platform: Platform): SocialProvider {
  return isMockSocial() ? mock(platform) : REAL[platform];
}
