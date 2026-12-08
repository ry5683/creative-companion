import { connection } from "next/server";
import { currentUser } from "@/lib/auth";
import { emailConfigured, emailFounder, rateLimiter } from "@/lib/email";
import { AppError, badRequest } from "@/lib/errors";
import { MAX_FEEDBACK_CHARS, feedbackPage } from "@/lib/feedback";
import { handle, readJson } from "@/lib/http";
import { isMissingFromDatabase, logMissingMigration } from "@/lib/dbErrors";
import { getStorage, isHosted } from "@/lib/storage";
import { SupabaseStorage } from "@/lib/supabaseStorage";

const perPerson = rateLimiter(10, 60 * 60 * 1000);

/**
 * Keeps the note in the founder's feedback inbox on the admin board
 * (send_feedback, supabase/migrations/*_admin_board.sql). False when it
 * couldn't be kept, for example before that migration is run. Never throws.
 */
async function keepInInbox(page: string, message: string): Promise<boolean> {
  try {
    const storage = getStorage();
    if (!(storage instanceof SupabaseStorage)) return false;
    const { error } = await storage.db.rpc("send_feedback", { p_page: page, p_message: message });
    if (!error) return true;
    if (error.message.includes("cc_feedback_limit")) throw TOO_MANY;
    if (isMissingFromDatabase(error)) logMissingMigration("The feedback inbox", "20261215000000_admin_board.sql");
    else console.error(`[feedback] not kept in the inbox: ${error.code ?? ""}`);
    return false;
  } catch (error) {
    if (error === TOO_MANY) throw error;
    return false;
  }
}

const TOO_MANY = new AppError(429, "TOO_MANY_REQUESTS", "That's a lot of notes in one hour. Please wait a little.");

/**
 * A tester's note to the founder, with who sent it and from which page:
 * kept in the admin board's feedback inbox and emailed. Only what the
 * tester typed is sent: no photos, drafts or project contents. It counts
 * as sent when either worked. Signed in only (handle() checks), hosted only.
 */
export const POST = handle(async (request: Request) => {
  await connection();
  if (!isHosted()) throw new AppError(404, "NOT_FOUND", "Feedback is only sent from the hosted version.");
  const body = await readJson(request);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) throw badRequest("Write a few words first.");
  if (message.length > MAX_FEEDBACK_CHARS) throw badRequest(`Keep it under ${MAX_FEEDBACK_CHARS} characters.`);
  const user = await currentUser();
  const email = user?.email ?? "(unknown)";
  if (!perPerson(user?.id ?? "unknown")) throw TOO_MANY;
  const page = feedbackPage(body.page);
  const kept = await keepInInbox(page, message);
  const mailed =
    emailConfigured() &&
    (await emailFounder({
      subject: `Feedback from ${email}`,
      text: `${message}\n\n—\nFrom: ${email}\nPage: ${page}\nTime: ${new Date().toISOString()}${kept ? "\nAlso in your feedback inbox on the admin board." : ""}`,
      replyTo: user?.email ?? undefined,
    }));
  if (!kept && !mailed) throw new AppError(503, "FEEDBACK_UNAVAILABLE", "Your note didn't send. Please try again in a minute.");
  return Response.json({ sent: true });
});
