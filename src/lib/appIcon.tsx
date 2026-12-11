import { ImageResponse } from "next/og";
import { ICON_JPEG } from "./appIconPictures";
import type { DockTheme } from "./dockIcon";

/**
 * Icons change only when ICON_VERSION does (their addresses carry it), but a
 * day's cache instead of next/og's year means a forgotten bump heals itself.
 */
const CACHE = "public, max-age=86400, stale-while-revalidate=604800";

/**
 * The app's icon for the Dock and home screens (the Tour look, Dec 11): him
 * resting on your tab, two glass tabs with his eyes on, on a light or dark
 * ground that fills the whole square (the system rounds the corners).
 * Maskable icons draw the pair a little smaller so it stays in the safe circle.
 */
export function appIcon(size: number, theme: DockTheme, maskable = false): ImageResponse {
  const key = `${theme}${maskable ? "Maskable" : ""}` as keyof typeof ICON_JPEG;
  const src = `data:image/jpeg;base64,${ICON_JPEG[key]}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={size} height={size} alt="" />
      </div>
    ),
    // Lowercase, so it replaces next/og's own cache-control instead of sitting beside it.
    { width: size, height: size, headers: { "cache-control": CACHE } },
  );
}
