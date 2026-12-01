import { appIcon } from "@/lib/appIcon";

/** The icon Safari uses for Add to Dock and Add to Home Screen. */
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return appIcon(180);
}
