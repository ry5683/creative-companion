"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { BACKGROUND_HEADER } from "@/lib/idle";
import { makePasskey, usePasskeysSupported } from "@/lib/passkeyBrowser";
import { useHosted } from "@/lib/useHosted";
import { ConfirmDialog } from "./ConfirmDialog";
import { useNativeApp } from "@/lib/useNativeApp";
import { Row, hint } from "./SettingsParts";

const smallBtn =
  "inline-flex min-h-10 cursor-pointer items-center rounded-[10px] border border-stone-200 px-3 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:cursor-default disabled:opacity-60 sm:min-h-8";

type Passkey = { id: string; name: string; createdAt: string; lastUsedAt: string | null };

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Settings > You > Passkeys: add Face ID, Touch ID, a fingerprint or
 * Windows Hello as a way to sign in, see which devices have one, and remove
 * one. Not part of Save: each change happens at once. Hidden unless the
 * app is hosted and passkeys are switched on (lib/signInOptions).
 */
export function PasskeySettings() {
  const hosted = useHosted();
  const [list, setList] = useState<Passkey[] | null>(null);
  const supported = usePasskeysSupported();
  // Passkeys need the iPhone app tied to the site first (docs/ios-app.md), so the app doesn't offer them yet.
  const app = useNativeApp();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [removing, setRemoving] = useState<Passkey | null>(null);

  const fetchList = () =>
    api<{ available: boolean; passkeys: Passkey[] }>("/api/auth/passkeys", { headers: { [BACKGROUND_HEADER]: "1" } }).then(
      (r) => (r.available ? r.passkeys : null),
      () => null,
    );
  const load = async () => setList(await fetchList());

  useEffect(() => {
    if (!hosted) return;
    let stopped = false;
    void fetchList().then((found) => !stopped && setList(found));
    return () => {
      stopped = true;
    };
  }, [hosted]);

  if (!hosted || list === null || app) return null;

  async function add() {
    setBusy(true);
    setNote(null);
    try {
      const { challengeId, options } = await api<{ challengeId: string; options: Record<string, unknown> }>(
        "/api/auth/passkeys/options",
        jsonRequest("POST", {}),
      );
      const credential = await makePasskey(options);
      if (credential) {
        const added = await api<{ name: string }>("/api/auth/passkeys", jsonRequest("POST", { challengeId, credential }));
        setNote({ text: `Added. Next time, choose "Sign in with a passkey" and use ${added.name === "Passkey" ? "this device" : added.name}.` });
        await load();
      }
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : "That didn't work. Try again.", bad: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Row label="Passkeys" top>
      <div className="cc-rise space-y-2" data-testid="passkey-settings">
        {list.length > 0 && (
          <ul className="space-y-1.5">
            {list.map((p) => (
              <li key={p.id} className="cc-rise flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="fs-14.5 font-medium text-[var(--ink)]">{p.name}</span>
                <span className="fs-13 text-[var(--ink-muted)]">
                  Added {day(p.createdAt)}
                  {p.lastUsedAt ? `, last used ${day(p.lastUsedAt)}` : ""}
                </span>
                <button type="button" className={smallBtn} onClick={() => setRemoving(p)} aria-label={`Remove ${p.name}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        {supported ? (
          <button type="button" className={smallBtn} onClick={add} disabled={busy}>
            {busy ? "Waiting for your device…" : "Add Face ID or fingerprint sign-in"}
          </button>
        ) : (
          <p className={hint}>This browser can&apos;t make passkeys. Try Safari, Chrome or Edge.</p>
        )}
        <p key={note?.text ?? "about"} className={`cc-rise ${note?.bad ? "fs-13.5 leading-snug text-[var(--danger)]" : hint}`} role={note ? (note.bad ? "alert" : "status") : undefined}>
          {note?.text ??
            "Sign in with your face or fingerprint instead of an email. It only works on this website, so it can't be phished, and it syncs through your iCloud Keychain or Google Password Manager."}
        </p>
      </div>
      <ConfirmDialog
        open={removing !== null}
        title="Remove this passkey?"
        confirmLabel="Remove passkey"
        busyLabel="Removing…"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await api(`/api/auth/passkeys?id=${encodeURIComponent(removing.id)}`, { method: "DELETE" });
          setRemoving(null);
          setNote({ text: "Removed. You can still sign in by email." });
          await load();
        }}
      >
        <p>
          {removing?.name ?? "This passkey"} won&apos;t sign you in any more. Also delete it from your device&apos;s passwords so it isn&apos;t offered
          again.
        </p>
      </ConfirmDialog>
    </Row>
  );
}
