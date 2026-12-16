import type { NextConfig } from "next";
import { KIT_HEADERS, securityHeaders } from "./src/lib/securityHeaders";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // The server's own ffmpeg (lib/ffmpeg.ts), for the routes that read videos:
  // hosting has none installed. It is looked up by path, so Next can't see it.
  outputFileTracingIncludes: {
    "/api/projects/*/photos/*/playable": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/projects/*/videos/process": ["./node_modules/ffmpeg-static/ffmpeg"],
    // The tour's sample shoot reads its photos from disk (lib/sampleShoot.ts).
    "/api/projects/sample": ["./public/sample-shoot/**"],
  },
  async redirects() {
    // Brand voice used to be its own page; its samples and profile now live on
    // Teach me. The query (?creator=) is carried over by Next.
    // Approved and the calendar are parts of Shoots now; old links (emails, notifications, bookmarks) still land there.
    return [
      { source: "/studio", destination: "/learning#samples", permanent: false },
      { source: "/approved", destination: "/shoots#approved", permanent: false },
      { source: "/calendar", destination: "/shoots#planned", permanent: false },
      // The click-through of the new design (public/prototype): its start page.
      { source: "/prototype", destination: "/prototype/Start.dc.html", permanent: false },
    ];
  },
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      { source: "/:path*", headers: securityHeaders(process.env.CC_STORAGE === "supabase") },
      // The tour (public/tour) is shown in a frame over the app, so this site, and only this site, may frame it.
      { source: "/tour/:path*", headers: securityHeaders(process.env.CC_STORAGE === "supabase", undefined, true) },
      // The click-through of the new design (public/prototype) runs a design runtime that compiles each screen's logic.
      { source: "/prototype/:path*", headers: securityHeaders(process.env.CC_STORAGE === "supabase", undefined, false, true) },
      { source: "/kit", headers: KIT_HEADERS },
      { source: "/approve", headers: KIT_HEADERS },
      // The spell checker's dictionary (about 550 KB) rarely changes: keep it a day, refresh in the background after.
      // The emails' mark and fonts (lib/email-design): mail apps load them from another origin, and they rarely change.
      {
        source: "/email/:file*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        ],
      },
      { source: "/dictionaries/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
