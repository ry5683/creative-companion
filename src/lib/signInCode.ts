/**
 * The sign-in code from the email, as the browser side handles it: pulling
 * it out of pasted text, and reading the "Copy code" link.
 *
 * The code is 6 to 10 digits (Supabase lets the project choose the length),
 * the same rule the server checks (lib/pluginAuth CODE).
 */

/** The shortest and longest code Supabase can send. */
const CODE_IN_TEXT = /(?<!\d)\d{6,10}(?!\d)/;

/**
 * The code inside whatever was pasted: "123456", "123 456", or a whole
 * line copied from the email such as "Enter this code: 123456".
 * Returns null when there is no code, or when there is more than one
 * number that could be it, so a guess is never sent.
 */
export function codeFromText(text: string): string | null {
  const trimmed = text.trim();
  // Only digits, maybe split by spaces or dashes ("123 456"): join them up.
  if (/^[\d\s-]+$/.test(trimmed)) {
    const digits = trimmed.replace(/\D/g, "");
    return /^\d{6,10}$/.test(digits) ? digits : null;
  }
  const all = trimmed.match(new RegExp(CODE_IN_TEXT.source, "g")) ?? [];
  return all.length === 1 ? all[0] : null;
}

/** How long Supabase makes you wait between two sign-in emails to one address (its default, 60 s). */
export const RESEND_WAIT_S = 60;

/**
 * The "Copy code" link in the email is /sign-in/code#c=<code>&e=<email>.
 * Both sit after the #, so the browser never sends them to the server and
 * they stay out of every log. The email is there so that, when the link
 * opens inside the installed app (Android and computers can do that), the
 * page can sign the app in straight away instead of asking to copy.
 *
 * Read by hand, not with URLSearchParams, which would turn the "+" in an
 * address such as ana+studio@example.com into a space.
 */
export function readCodeLink(hash: string): { code: string | null; email: string | null } {
  const parts = new Map<string, string>();
  for (const piece of hash.replace(/^#/, "").split("&")) {
    const at = piece.indexOf("=");
    if (at < 1) continue;
    try {
      parts.set(piece.slice(0, at), decodeURIComponent(piece.slice(at + 1)));
    } catch {
      // A broken escape: leave that part out.
    }
  }
  const code = codeFromText(parts.get("c") ?? "");
  const email = (parts.get("e") ?? "").trim();
  return { code, email: /^[^\s@]+@[^\s@]+$/.test(email) ? email : null };
}
