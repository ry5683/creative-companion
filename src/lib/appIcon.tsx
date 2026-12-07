import { ImageResponse } from "next/og";
import { DOCK_COLORS, type DockTheme } from "./dockIcon";
import { markSvg } from "./mark";

/** Mark size in the box: 0.72 for the regular icon; smaller for maskable so it stays in the safe circle. */
const SCALE = { regular: 0.72, maskable: 0.64 } as const;

/**
 * Icons change only when ICON_VERSION does (their addresses carry it), but a
 * day's cache instead of next/og's year means a forgotten bump heals itself.
 */
const CACHE = "public, max-age=86400, stale-while-revalidate=604800";

/**
 * The app's icon for the Dock and home screens: the squares mark on its light
 * or dark ground, filling the whole square (the system rounds the corners).
 */
export function appIcon(size: number, theme: DockTheme, maskable = false): ImageResponse {
  const c = DOCK_COLORS[theme];
  const scale = maskable ? SCALE.maskable : SCALE.regular;
  const svg = markSvg({ you: c.you, companion: c.companion, idea: c.idea, ground: c.ground, scale });
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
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
