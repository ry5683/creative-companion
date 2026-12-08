import type { MetadataRoute } from "next";
import { dockIconPath, dockThemeOf } from "@/lib/dockIcon";

type Context = { params: Promise<{ theme: string }> };

/**
 * Makes the site installable (Safari's File > Add to Dock, Chrome's Install),
 * with the light or dark icon the person chose. It opens in its own window
 * with its own Dock icon. Nothing works offline; it's the same site.
 */
export async function GET(_request: Request, { params }: Context) {
  const theme = dockThemeOf((await params).theme);
  if (!theme) return new Response("Not found", { status: 404 });
  const manifest: MetadataRoute.Manifest = {
    name: "Creative Companion",
    short_name: "Companion",
    description: "Turn a shoot into posts in your voice.",
    // Same id for both, so changing the icon doesn't count as a different app.
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // Where Chrome opens this site's links in the installed app (Android, and
    // computers since Chrome 139), a link from the sign-in email reuses the
    // app's open window instead of opening a second one, so the link signs
    // the app itself in. Safari and iPhones ignore this.
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    background_color: "#f4f1ea",
    theme_color: "#f4f1ea",
    icons: [
      { src: dockIconPath(theme, 192), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: dockIconPath(theme, 512), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: dockIconPath(theme, 192, true), sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: dockIconPath(theme, 512, true), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  // Never kept stale: the manifest is how an installed app learns its icon changed.
  return Response.json(manifest, {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" },
  });
}
