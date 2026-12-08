"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { canReloadForNewVersion, isStaleBuildError, reloadForNewVersion } from "@/lib/staleBuild";

/**
 * Shown in place of a page that hit an error, inside the app (the top bar and
 * the voice bar stay). Without it, any error left a blank white window.
 * When the error only means the app was just updated, it loads the new
 * version by itself and says so.
 */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  // Decided once, when the error arrives: a stale page reloads (at most once a minute).
  const [updating] = useState(() => isStaleBuildError(error) && canReloadForNewVersion());
  useEffect(() => {
    console.error(error);
    if (updating) reloadForNewVersion();
  }, [error, updating]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-col items-start justify-center gap-3 px-5 py-16" role="alert">
      <h1 className="font-display text-2xl font-bold text-stone-900">{updating ? "Getting the new version…" : "This page hit a snag"}</h1>
      <p className="text-sm text-stone-600">
        {updating
          ? "The app was just updated. One moment."
          : "Nothing you saved is lost. Try again, and if it keeps happening, tell us with Feedback in the top bar."}
      </p>
      {!updating && (
        <div className="flex gap-2">
          {/* The main action goes last (the app's button order). */}
          <Button onClick={() => window.location.reload()}>Reload the app</Button>
          <Button variant="primary" onClick={() => retry()}>
            Try again
          </Button>
        </div>
      )}
    </main>
  );
}
