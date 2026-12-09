"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { useHosted } from "@/lib/useHosted";
import { useNativeApp } from "@/lib/useNativeApp";
import { ConfirmDialog } from "./ConfirmDialog";
import { Row, hint, smallBtn } from "./SettingsParts";

/**
 * "Delete my account" in Settings, for the iPhone app, where the App Store
 * requires it (docs/ios-app.md). Shown only once the server can do it
 * (lib/accountDeletion.ts). The website doesn't show it yet.
 */
export function DeleteAccount() {
  const hosted = useHosted();
  const app = useNativeApp();
  const [available, setAvailable] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!hosted || !app) return;
    let stopped = false;
    api<{ available: boolean }>("/api/auth/account")
      .then((r) => !stopped && setAvailable(r.available))
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [hosted, app]);

  if (!available) return null;
  return (
    <Row label="Account" top>
      <div className="cc-rise space-y-2">
        <button type="button" className={`${smallBtn} text-[var(--danger)]`} onClick={() => setAsking(true)}>
          Delete my account
        </button>
        <p className={hint}>Removes your shoots, photos, drafts and everything the companion learned, and cancels any plan.</p>
      </div>
      <ConfirmDialog
        open={asking}
        title="Delete your account?"
        confirmLabel="Delete everything"
        busyLabel="Deleting…"
        cancelLabel="Keep my account"
        onClose={() => setAsking(false)}
        onConfirm={async () => {
          await api("/api/auth/account", jsonRequest("DELETE", { confirm: "delete" }));
          window.location.replace("/sign-in");
        }}
      >
        <p>
          Every shoot, photo, draft and lesson goes for good, and a paid plan stops right away with no further charges. This can&apos;t be
          undone.
        </p>
      </ConfirmDialog>
    </Row>
  );
}
