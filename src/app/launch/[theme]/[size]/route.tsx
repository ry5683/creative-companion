import { ImageResponse } from "next/og";
import { LAUNCH_GROUND, LAUNCH_SIZES, launchThemeOf } from "@/lib/launchScreens";

type Context = { params: Promise<{ theme: string; size: string }> };

/**
 * /launch/dark/1179x2556 and so on: the picture iOS shows while the Home
 * Screen app starts (see lib/launchScreens). Only the listed device sizes are
 * drawn, so nobody can ask the server for a giant image.
 */
export async function GET(_request: Request, { params }: Context) {
  const { theme: rawTheme, size } = await params;
  const theme = launchThemeOf(rawTheme);
  if (!theme || !LAUNCH_SIZES.has(size)) return new Response("Not found", { status: 404 });
  const [width, height] = size.split("x").map(Number);
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", background: LAUNCH_GROUND[theme] }} />, {
    width,
    height,
    // The address carries LAUNCH_VERSION, so a week's cache is safe.
    headers: { "cache-control": "public, max-age=604800, stale-while-revalidate=2592000" },
  });
}
