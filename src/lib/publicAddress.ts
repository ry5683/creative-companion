import { isIP } from "node:net";

/**
 * Web addresses that come from a person's account and that this server will
 * contact on their behalf: their Bluesky server (lib/social/providers/bluesky.ts)
 * and their browser's notification service (lib/social/notify.ts).
 *
 * People can save these to the database without going through the app's own
 * pages, so they are checked here again at the moment they're used.
 * Otherwise someone could point the server at an address only it can reach.
 *
 * Only https with a real host name passes. The https certificate then proves
 * the server really is that name, so a name that secretly points at a
 * private address fails to connect. Pages a person asks the app to read
 * (their website, a gallery) may be plain http, so those use the stricter
 * address check in lib/site/fetchSite.ts instead.
 */
export function isPublicHttps(address: unknown): address is string {
  if (typeof address !== "string" || !URL.canParse(address)) return false;
  const url = new URL(address);
  // "name." is the same place as "name".
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    !isIP(host) &&
    host.includes(".") &&
    !host.includes("..") &&
    !/\.(localhost|local|internal|lan|home|corp|intranet|arpa)$/i.test(host)
  );
}
