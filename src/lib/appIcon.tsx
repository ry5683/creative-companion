import { ImageResponse } from "next/og";
import { MARK_COMPANION, MARK_YOU } from "@/components/icons";
import { DOCK_COLOURS, type DockTheme } from "./dockIcon";

/**
 * The app's icon for the Dock and home screens: the brand mark on its light
 * or dark ground, as the brand guide sets it, filling the whole square (the
 * system rounds the corners).
 */
export function appIcon(size: number, theme: DockTheme): ImageResponse {
  const colours = DOCK_COLOURS[theme];
  const mark = Math.round(size * 0.64);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: colours.ground }}>
        <svg width={mark} height={mark} viewBox="0 0 44 44" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={MARK_YOU} stroke={colours.you} strokeWidth={6} />
          <path d={MARK_COMPANION} stroke={colours.companion} strokeWidth={4} />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
