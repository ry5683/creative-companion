import { prefsTouched } from "./prefsSync";

/**
 * The setup (/setup): the first thing a new person sees, before the tour.
 * Once finished or skipped it never opens by itself again, on any device
 * (kept in localStorage cc-setup and in the account). "Set up again" in
 * Settings opens it any time.
 */

export const SETUP_KEY = "cc-setup";
export const SETUP_PATH = "/setup";

export function setupDone(): boolean {
  try {
    return localStorage.getItem(SETUP_KEY) !== null;
  } catch {
    // Storage is off: never send them round in circles.
    return true;
  }
}

export function markSetupDone(how: "done" | "skipped"): void {
  try {
    localStorage.setItem(SETUP_KEY, how);
    prefsTouched();
  } catch {
    // Not kept: it may show again next visit.
  }
}
