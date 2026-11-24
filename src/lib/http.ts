import { AppError } from "./errors";
import { isHosted, runWithStorage } from "./storage";

/**
 * Which host names may reach the API. The app is meant to run on this
 * computer only, so by default that is just the loopback names. A hosted
 * deployment lists its own domain in CC_ALLOWED_HOSTS (comma separated).
 */
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

export function allowedHosts(): Set<string> {
  const extra = (process.env.CC_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...LOOPBACK, ...extra]);
}

/** "localhost:3000" -> "localhost"; "[::1]:3000" -> "[::1]". */
function hostname(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Refuses requests that did not come from this app's own pages.
 *
 * - Host: a web page on another site can make its domain point at this
 *   computer ("DNS rebinding") and then read the API as if it were the app.
 *   The browser still sends that site's name as the Host, so only known
 *   host names are accepted.
 * - Sec-Fetch-Site and Origin: a page on another site can send requests to
 *   localhost (it cannot read the replies, but a request can still create a
 *   project or spend AI credit). Browsers label such requests, so they are
 *   refused.
 *
 * Requests without these headers (curl, scripts on this computer, tests)
 * pass the second check: they are not coming from a web page.
 */
export function checkRequestSource(request: Request): AppError | null {
  const forbidden = (why: string) => new AppError(403, "FORBIDDEN_SOURCE", why);
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const name = hostname(host);
  if (!name || !allowedHosts().has(name)) {
    return forbidden("This app only answers requests addressed to it on this computer.");
  }
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    return forbidden("Requests from other websites are not accepted.");
  }
  const origin = request.headers.get("origin");
  if (origin !== null) {
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      // "null" and other unreadable origins are refused below.
    }
    if (originHost !== host.toLowerCase()) {
      return forbidden("Requests from other websites are not accepted.");
    }
  }
  return null;
}

function errorResponse(error: AppError): Response {
  return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
}

/**
 * Wraps a route handler so every failure becomes a readable JSON error,
 * and every request is checked to come from the app itself first.
 *
 * Hosted (CC_STORAGE=supabase), the request must also come from a signed-in
 * user, checked here on the server before the route runs, and the route
 * then works only with that user's storage. Routes that must work signed
 * out (signing in itself) pass { signedOut: true } and get no storage.
 */
export function handle<Rest extends unknown[]>(
  handler: (request: Request, ...rest: Rest) => Promise<Response>,
  options: { signedOut?: boolean } = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
  return async (request: Request, ...rest: Rest) => {
    const refused = checkRequestSource(request);
    if (refused) return errorResponse(refused);
    try {
      if (isHosted() && !options.signedOut) {
        // Loaded only when hosted: it needs the request's cookies.
        const { signedInStorage } = await import("./auth");
        const storage = await signedInStorage();
        return await runWithStorage(storage, () => handler(request, ...rest));
      }
      return await handler(request, ...rest);
    } catch (error) {
      if (error instanceof AppError) return errorResponse(error);
      console.error(error);
      return Response.json(
        { error: { code: "INTERNAL", message: "Something went wrong on the server." } },
        { status: 500 },
      );
    }
  };
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new AppError(400, "BAD_REQUEST", "The request body was not valid JSON.");
}
