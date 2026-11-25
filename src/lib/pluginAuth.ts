import type { Session } from "@supabase/supabase-js";
import { AppError } from "./errors";

/**
 * What the Lightroom plugin keeps after signing in: the same kind of login a
 * browser holds in its cookies, handed over as JSON because the plugin has no
 * cookies. It is stored in the Mac's keychain by the plugin.
 */
export interface PluginLogin {
  accessToken: string;
  refreshToken: string;
  /** Seconds since 1970 when the access token stops working. */
  expiresAt: number;
  email: string | null;
}

export function toLogin(session: Session | null): PluginLogin {
  if (!session) throw new AppError(401, "SIGN_IN_REQUIRED", "Please sign in to continue.");
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ?? Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600),
    email: session.user?.email ?? null,
  };
}

export const CODE = /^\d{6,10}$/;
