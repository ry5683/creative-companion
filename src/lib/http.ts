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
  return new Set([...LOOPBACK, ...extra, ...previewHosts()]);
}

/**
 * A Vercel preview (the testing site, docs/deployment.md) answers at its own
 * addresses: the branch's fixed one and this build's own. Vercel sets both
 * for the build, so they are this deployment's names and nobody else's.
 * Production still answers only at the names in CC_ALLOWED_HOSTS.
 */
function previewHosts(): string[] {
  if (process.env.VERCEL_ENV !== "preview") return [];
  return [process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL].flatMap((host) => (host ? [host.trim().toLowerCase()] : []));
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
export function checkRequestSource(request: Request, options: { navigation?: boolean } = {}): AppError | null {
  const forbidden = (why: string) => new AppError(403, "FORBIDDEN_SOURCE", why);
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const name = hostname(host);
  if (!name || !allowedHosts().has(name)) {
    return forbidden("This page only works at the app's own address. Open it from there instead.");
  }
  // A platform's sign-in page sending someone back is a top-level visit from
  // another site, which is how it must work. Such routes check their own
  // proof instead (the sign-in's state, kept in a sealed cookie).
  if (options.navigation && request.method === "GET") return null;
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
  options: { signedOut?: boolean; navigation?: boolean } = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
  return async (request: Request, ...rest: Rest) => {
    const refused = checkRequestSource(request, options);
    if (refused) return errorResponse(refused);
    try {
      if (isHosted() && !options.signedOut) {
        // Loaded only when hosted: it needs the request's cookies.
        const { signedInStorage } = await import("./auth");
        const storage = await signedInStorage(request);
        return await runWithStorage(storage, () => handler(request, ...rest));
      }
      return await handler(request, ...rest);
    } catch (error) {
      if (error instanceof AppError) return errorResponse(error);
      logServerError(request, error);
      await alertFounder(request, error);
      return Response.json(
        { error: { code: "INTERNAL", message: "Something went wrong on the server." } },
        { status: 500 },
      );
    }
  };
}

/**
 * What goes to the server log for an unexpected error: the route and the
 * kind of error, never the request body, so no shoot details, notes,
 * photos or recordings end up in logs. Ids in the path are kept: they are
 * random and say nothing about anyone.
 */
export function logServerError(request: Request, error: unknown): void {
  const e = error instanceof Error ? error : new Error(String(error));
  const code = (error as { code?: unknown }).code;
  const where = `${request.method} ${new URL(request.url).pathname}`;
  console.error(`[server error] ${where} ${e.name}${typeof code === "string" ? ` ${code}` : ""}: ${e.message.slice(0, 300)}`);
}

/** Emails the founder about an unexpected error (hosted, when email is set up). Never throws. */
async function alertFounder(request: Request, error: unknown): Promise<void> {
  if (!isHosted()) return;
  try {
    const { alertServerError } = await import("./email");
    const e = error instanceof Error ? error : new Error(String(error));
    const code = (error as { code?: unknown }).code;
    // Ids in the path are random; they say nothing about anyone.
    const where = `${request.method} ${new URL(request.url).pathname}`;
    await alertServerError(where, `${e.name}${typeof code === "string" ? ` ${code}` : ""}`);
  } catch {
    // An alert must never turn into a second error.
  }
}

export const MAX_JSON_BYTES = 512 * 1024;

const tooLarge = (what: string) => new AppError(413, "TOO_LARGE", what);

/** Refuses a body over the limit before reading it, when the size is declared. */
export function checkBodySize(request: Request, maxBytes: number, message: string): void {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(message);
}

/** Reads an upload form, refusing anything over maxBytes. */
export async function readForm(request: Request, maxBytes: number, message: string): Promise<FormData> {
  checkBodySize(request, maxBytes, message);
  try {
    return await request.formData();
  } catch {
    throw new AppError(400, "BAD_REQUEST", "Send the file as an upload.");
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  checkBodySize(request, MAX_JSON_BYTES, "That is too much text to send at once.");
  try {
    const raw = await request.text();
    if (raw.length > MAX_JSON_BYTES) throw tooLarge("That is too much text to send at once.");
    const body: unknown = JSON.parse(raw);
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    // otherwise not JSON: fall through
  }
  throw new AppError(400, "BAD_REQUEST", "The request body was not valid JSON.");
}
