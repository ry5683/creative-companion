import { appIcon } from "@/lib/appIcon";

/**
 * Safari and some home-screen tools ask for /apple-touch-icon.png directly when
 * they don't read the page's link. Give them the main (dark) icon, never a 404.
 */
export function GET() {
  return appIcon(180, "dark");
}
