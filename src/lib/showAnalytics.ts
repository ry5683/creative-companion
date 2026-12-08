/**
 * Numbers about how posts are doing (the Monthly report, Results and the
 * Home analytics) are built but hidden for now: Ryan wants to settle how
 * they should work before people see them (Dec 7). The code stays.
 *
 * Results and the Home numbers also need connected accounts, so they wait
 * for direct posting as well (lib/social/directPosting.ts).
 *
 * Set NEXT_PUBLIC_CC_ANALYTICS=on in .env.local (and on Vercel, then
 * redeploy) to show them again. Safe in the browser and on the server.
 */
export const SHOW_ANALYTICS = process.env.NEXT_PUBLIC_CC_ANALYTICS === "on";
