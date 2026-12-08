"use client";

import { useEffect, useState } from "react";
import { FIRST_PAINT_CSS, THEME_SCRIPT } from "@/lib/theme";
import { canReloadForNewVersion, isStaleBuildError, reloadForNewVersion } from "@/lib/staleBuild";

/**
 * The last resort, when even the app's frame (top bar, voice bar) failed. It
 * replaces the whole page, so it brings its own theme and plain styles: in the
 * app's cream or near-black, never Next's white error page. An error that
 * only means "the app was just updated" loads the new version by itself.
 */
export default function GlobalError({ error }: { error: unknown }) {
  // Decided once, when the error arrives: a stale page reloads (at most once a minute).
  const [updating] = useState(() => isStaleBuildError(error) && canReloadForNewVersion());
  useEffect(() => {
    console.error(error);
    if (updating) reloadForNewVersion();
  }, [error, updating]);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Creative Companion</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: FIRST_PAINT_CSS + GLOBAL_ERROR_CSS }} />
      </head>
      <body>
        <main role="alert">
          <h1>{updating ? "Getting the new version…" : "Something went wrong"}</h1>
          <p>{updating ? "The app was just updated. One moment." : "Nothing you saved is lost. Reload the app to carry on."}</p>
          {!updating && (
            <button type="button" onClick={() => window.location.reload()}>
              Reload the app
            </button>
          )}
        </main>
      </body>
    </html>
  );
}

const GLOBAL_ERROR_CSS = `
body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;font:16px/1.5 ui-sans-serif,system-ui,-apple-system,sans-serif;color:#191816}
html.dark body{color:#f3f0e8}
main{max-width:26rem;padding:24px}
h1{font-size:1.5rem;margin:0 0 8px}
p{margin:0 0 16px;opacity:.75}
button{font:inherit;font-weight:600;padding:10px 18px;border-radius:12px;border:0;background:#191816;color:#f3f0e8;cursor:pointer}
html.dark button{background:#f3f0e8;color:#191816}
`;
