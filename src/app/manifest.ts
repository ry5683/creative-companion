import type { MetadataRoute } from "next";

/**
 * Makes the site installable: Safari's File > Add to Dock, or Chrome's
 * Install. It then opens in its own window with its own Dock icon. Nothing
 * works offline; it's the same site in an app window.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Creative Companion",
    short_name: "Companion",
    description: "Turn a shoot into posts in your voice.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f7f5",
    theme_color: "#f7f7f5",
    icons: [
      { src: "/app-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/app-icon/512", sizes: "512x512", type: "image/png" },
    ],
  };
}
