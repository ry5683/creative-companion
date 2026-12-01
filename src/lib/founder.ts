import { currentUser } from "./auth";
import { isHosted } from "./storage";

/**
 * Whether the person asking is the founder, for things testers don't need to
 * see (the learning page's feedback stats). Locally there are no accounts,
 * so it's always the founder. Hosted, it's the account whose email matches
 * CC_FOUNDER_EMAIL; with that unset, nobody is.
 */
export async function isFounder(): Promise<boolean> {
  if (!isHosted()) return true;
  const user = await currentUser();
  return isFounderEmail(user?.email, process.env.CC_FOUNDER_EMAIL);
}

/** True when the email is the founder's, ignoring case and spaces. */
export function isFounderEmail(email: string | null | undefined, founder: string | undefined): boolean {
  const wanted = founder?.trim().toLowerCase();
  return !!wanted && email?.trim().toLowerCase() === wanted;
}
