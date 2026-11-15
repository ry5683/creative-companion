import { AppError } from "./errors";

/** Wraps a route handler so every failure becomes a readable JSON error. */
export function handle<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof AppError) {
        return Response.json(
          { error: { code: error.code, message: error.message } },
          { status: error.status },
        );
      }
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
