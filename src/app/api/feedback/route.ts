import { connection } from "next/server";
import { currentUser } from "@/lib/auth";
import { emailConfigured, emailFounder, rateLimiter } from "@/lib/email";
import { AppError, badRequest } from "@/lib/errors";
import { MAX_FEEDBACK_CHARS, feedbackPage } from "@/lib/feedback";
import { handle, readJson } from "@/lib/http";
import { isHosted } from "@/lib/storage";

const perPerson = rateLimiter(10, 60 * 60 * 1000);

/**
 * A tester's note, emailed to the founder with who sent it and from which
 * page. Only what the tester typed is sent: no photos, drafts or project
 * contents. Signed in only (handle() checks), hosted only.
 */
export const POST = handle(async (request: Request) => {
  await connection();
  if (!isHosted()) throw new AppError(404, "NOT_FOUND", "Feedback is only sent from the hosted version.");
  const body = await readJson(request);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) throw badRequest("Write a few words first.");
  if (message.length > MAX_FEEDBACK_CHARS) throw badRequest(`Keep it under ${MAX_FEEDBACK_CHARS} characters.`);
  if (!emailConfigured()) {
    throw new AppError(503, "FEEDBACK_UNAVAILABLE", "Feedback can't be sent right now. Please email it instead.");
  }
  const user = await currentUser();
  const email = user?.email ?? "(unknown)";
  if (!perPerson(user?.id ?? "unknown")) {
    throw new AppError(429, "TOO_MANY_REQUESTS", "That's a lot of notes in one hour. Please wait a little.");
  }
  const page = feedbackPage(body.page);
  const sent = await emailFounder({
    subject: `Feedback from ${email}`,
    text: `${message}\n\n—\nFrom: ${email}\nPage: ${page}\nTime: ${new Date().toISOString()}`,
    replyTo: user?.email ?? undefined,
  });
  if (!sent) throw new AppError(503, "FEEDBACK_UNAVAILABLE", "Your note didn't send. Please try again in a minute.");
  return Response.json({ sent: true });
});
