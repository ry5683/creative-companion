import { AppError } from "./errors";
import { getStorage, isHosted } from "./storage";
import { SupabaseStorage } from "./supabaseStorage";

/**
 * Limits on paid AI work for the hosted version. Each AI or transcription
 * call is started in the usage ledger before it runs (see
 * supabase/migrations/*_ai_usage.sql), which refuses it when the user
 * already has one running or has used their allowance. The local version
 * has no ledger and no limits; its spending is capped by its API key.
 */

export interface UsageTokens {
  inputTokens: number;
  outputTokens: number;
}

export interface UsageLedger {
  start(kind: string): Promise<string>;
  finish(id: string, outcome: "ok" | "failed", tokens?: UsageTokens): Promise<void>;
}

const REFUSALS: Record<string, AppError> = {
  cc_busy: new AppError(
    409,
    "AI_ALREADY_RUNNING",
    "The companion is still working on your last request. Wait for it to finish, then try again.",
  ),
  cc_daily_limit: new AppError(
    429,
    "AI_DAILY_LIMIT",
    "You have reached the daily limit for AI requests. It frees up gradually over the next 24 hours; your work is saved.",
  ),
  cc_site_limit: new AppError(
    429,
    "AI_SITE_LIMIT",
    "Creative Companion has reached its AI limit for today. Please try again later; your work is saved.",
  ),
};

/** The ledger in the user's own Supabase account, reached with their own token. */
export class SupabaseLedger implements UsageLedger {
  constructor(private readonly db: SupabaseStorage["db"]) {}

  async start(kind: string): Promise<string> {
    const { data, error } = await this.db.rpc("start_ai_call", { p_kind: kind });
    if (error) {
      const refusal = Object.keys(REFUSALS).find((code) => error.message.includes(code));
      if (refusal) throw REFUSALS[refusal];
      console.error(`Usage ledger start failed: ${error.code ?? ""} ${error.message}`);
      // Fail closed: without the ledger there is no limit.
      throw new AppError(503, "AI_UNAVAILABLE", "The AI is not available right now. Please try again in a moment.");
    }
    return data as string;
  }

  async finish(id: string, outcome: "ok" | "failed", tokens?: UsageTokens): Promise<void> {
    const { error } = await this.db.rpc("finish_ai_call", {
      p_id: id,
      p_outcome: outcome,
      p_input_tokens: tokens?.inputTokens ?? null,
      p_output_tokens: tokens?.outputTokens ?? null,
    });
    // The call already happened; a missed finish only means it stops
    // blocking the next one after the ledger's stale_after.
    if (error) console.error(`Usage ledger finish failed: ${error.code ?? ""} ${error.message}`);
  }
}

/** This request's ledger: the signed-in user's when hosted, none locally. */
export function currentLedger(): UsageLedger | null {
  if (!isHosted()) return null;
  const storage = getStorage();
  if (!(storage instanceof SupabaseStorage)) {
    throw new AppError(503, "AI_UNAVAILABLE", "The AI is not available right now. Please try again in a moment.");
  }
  return new SupabaseLedger(storage.db);
}

/**
 * Runs one paid call under the ledger. `report` lets the call hand back
 * its token counts for the record.
 */
export async function metered<T>(
  kind: string,
  work: (report: (tokens: UsageTokens) => void) => Promise<T>,
  ledger: UsageLedger | null = currentLedger(),
): Promise<T> {
  if (!ledger) return work(() => {});
  const id = await ledger.start(kind);
  let tokens: UsageTokens | undefined;
  try {
    const result = await work((t) => {
      tokens = t;
    });
    await ledger.finish(id, "ok", tokens);
    return result;
  } catch (error) {
    await ledger.finish(id, "failed", tokens);
    throw error;
  }
}
