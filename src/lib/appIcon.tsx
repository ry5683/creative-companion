import { ImageResponse } from "next/og";
import { DOCK_COLORS, type DockTheme } from "./dockIcon";
import { markSvg } from "./mark";

/**
 * The app's icon for the Dock and home screens: the squares mark on its light
 * or dark ground, filling the whole square (the system rounds the corners).
 */
export function appIcon(size: number, theme: DockTheme): ImageResponse {
  const c = DOCK_COLORS[theme];
  const svg = markSvg({ you: c.you, companion: c.companion, idea: c.idea, ground: c.ground, scale: 0.72 });
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={size} height={size} alt="" />
      </div>
    ),
    { width: size, height: size },
  );
}
