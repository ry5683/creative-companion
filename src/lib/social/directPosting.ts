/**
 * Posting straight to the platforms (connected accounts, "Post it for me",
 * Replies and Results) is built but can't be used live yet: the platforms
 * haven't approved the app. Until then it stays switched off, and every
 * "Post to <platform>" button hands the post to the phone's share sheet
 * instead (lib/shareToApp.ts).
 *
 * Set NEXT_PUBLIC_CC_DIRECT_POSTING=on in .env.local (and on Vercel) to
 * bring the connected-accounts features back. Safe in the browser and on
 * the server.
 */
export const DIRECT_POSTING = process.env.NEXT_PUBLIC_CC_DIRECT_POSTING === "on";

/** What the app says when something asks for a direct-posting feature while it's off. */
export const DIRECT_POSTING_OFF =
  "Posting straight to your accounts is coming later. For now, tap Post on a post and pick the app from your phone's share sheet.";
