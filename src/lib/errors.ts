/** An error that is safe to show to the user, with an HTTP status. */
export class AppError extends Error {
  /**
   * For AI_UNREADABLE: what the model actually replied. Kept for
   * diagnosis (experiments save it); never sent to the browser.
   */
  aiReply?: string;

  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (what: string) =>
  new AppError(404, "NOT_FOUND", `${what} was not found.`);

export const badRequest = (message: string, code = "BAD_REQUEST") =>
  new AppError(400, code, message);
