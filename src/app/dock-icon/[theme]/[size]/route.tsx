import { appIcon } from "@/lib/appIcon";
import { DOCK_ICON_SIZES, dockThemeOf } from "@/lib/dockIcon";

type Context = { params: Promise<{ theme: string; size: string }> };

/**
 * /dock-icon/light/512, /dock-icon/dark/180 and so on: the icons for installing the app.
 * ?maskable=1 gives the Android/Chrome version with room around the mark; ?v= only busts caches.
 */
export async function GET(request: Request, { params }: Context) {
  const { theme: rawTheme, size: rawSize } = await params;
  const theme = dockThemeOf(rawTheme);
  const size = Number(rawSize);
  if (!theme || !(DOCK_ICON_SIZES as readonly number[]).includes(size)) return new Response("Not found", { status: 404 });
  const maskable = new URL(request.url).searchParams.get("maskable") === "1";
  return appIcon(size, theme, maskable);
}
