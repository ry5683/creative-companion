"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { Seg } from "./ui";

/**
 * Settings > Connections > Export from: whether the companion writes an
 * export's posts as soon as Lightroom or Resolve finishes (lib/exportDrafts.ts),
 * or waits until you open the shoot. Kept the moment you choose, like the
 * rest of Connections. Either way nothing is approved or posted without you.
 */
export function ExportDraftsChoice() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ settings: { exportDrafts?: boolean } }>("/api/settings")
      .then((r) => setOn(r.settings.exportDrafts !== false))
      .catch(() => setOn(null));
  }, []);

  if (on === null) return null;

  function choose(next: "on" | "off") {
    const value = next === "on";
    if (value === on) return;
    const before = on;
    setOn(value);
    setError(null);
    api("/api/settings", jsonRequest("PATCH", { exportDrafts: value })).catch((cause) => {
      setOn(before);
      setError((cause as Error).message);
    });
  }

  return (
    <div className="cc-appear mt-3 grid gap-1.5">
      <span className="fs-13 font-medium text-[var(--ink)]">When an export arrives</span>
      <Seg<"on" | "off">
        label="When an export arrives"
        value={on ? "on" : "off"}
        onChange={choose}
        small
        options={[
          ["on", "Write the posts right away"],
          ["off", "Wait until I open it"],
        ]}
      />
      <span key={on ? "on" : "off"} className="cc-appear fs-13 text-[var(--ink-muted)]">
        {on
          ? "I pick the cover, write the posts you usually make, and Home asks for your yes. Nothing is approved or posted without you."
          : "I write the posts when you open the shoot."}
      </span>
      {error && (
        <span role="alert" className="cc-rise fs-13 text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}
