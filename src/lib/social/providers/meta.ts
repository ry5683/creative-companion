import { PlatformError } from "./types";
import { call, wait } from "./http";

/**
 * What Instagram, Facebook and Threads share: Meta's Graph API version, and
 * Meta's way of making a post with photos (make a "container" for each
 * photo, wait for it to be ready, then publish).
 */

/** Meta's Graph API version. Meta keeps each for about two years; override with META_GRAPH_VERSION. */
export const GRAPH_VERSION = () => process.env.META_GRAPH_VERSION?.trim() || "v26.0";

/** Waits until a media container is ready to publish, or throws when it can't be. */
export async function waitUntilReady(
  platform: string,
  statusUrl: (id: string) => string,
  id: string,
  field: "status_code" | "status",
  tries = 15,
): Promise<void> {
  for (let i = 0; i < tries; i++) {
    const { body } = await call(platform, statusUrl(id));
    const status = String((body as Record<string, unknown> | null)?.[field] ?? "");
    if (status === "FINISHED" || status === "PUBLISHED") return;
    if (status === "ERROR" || status === "EXPIRED") {
      throw new PlatformError(`${platform} couldn't use one of the photos. Check it's a JPEG between portrait (4:5) and landscape (1.91:1).`);
    }
    await wait(Math.min(1000 + i * 500, 4000));
  }
  throw new PlatformError(`${platform} is still getting the photos ready. It will be tried again.`, { retry: true });
}
