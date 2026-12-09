"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";

/**
 * Where voice notes are transcribed: on this Mac, in the cloud, or either.
 * Only in the app run on your own computer (online it's always the cloud).
 * Lives in Settings, App; it used to sit at the bottom of Your shoots.
 */

export interface TranscriptionState {
  settings: { transcription: "auto" | "local" | "cloud" };
  transcription: {
    active: "whisper" | "elevenlabs" | "mock";
    localReady: boolean;
    cloudReady: boolean;
    cloudAllowed: boolean;
  };
  testingTools: boolean;
  hosted?: boolean;
}

export const ACTIVE_LABEL = {
  whisper: "on this Mac (Whisper)",
  elevenlabs: "in the cloud (ElevenLabs)",
  mock: "with the placeholder transcriber",
};

export function TranscriptionSetting({ field, hint }: { field: string; hint: string }) {
  const [state, setState] = useState<TranscriptionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<TranscriptionState>("/api/settings")
      .then((r) => live && setState(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!state || state.hosted) return null;
  const cloudAllowed = state.transcription.cloudAllowed;
  async function choose(value: string) {
    setError(null);
    try {
      setState(await api<TranscriptionState>("/api/settings", jsonRequest("PATCH", { transcription: value })));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }
  const t = state.transcription;
  return (
    <div className="grid gap-1.5">
      <select id="transcription" aria-label="Voice notes are transcribed" className={field} value={state.settings.transcription} onChange={(e) => void choose(e.target.value)}>
        <option value="auto">{cloudAllowed ? "On this Mac when it can, otherwise in the cloud" : "On this Mac"}</option>
        <option value="local" disabled={!t.localReady}>
          On this Mac only (private){t.localReady ? "" : " – not installed"}
        </option>
        {cloudAllowed && (
          <option value="cloud" disabled={!t.cloudReady}>
            In the cloud only (more accurate){t.cloudReady ? "" : " – no key"}
          </option>
        )}
      </select>
      <p className={hint}>
        Right now: {ACTIVE_LABEL[t.active]}.{" "}
        {t.active === "whisper"
          ? "Recordings never leave this Mac. Check names in the transcript carefully: on-device transcription misses more of them."
          : t.active === "elevenlabs"
            ? "Recordings are sent to ElevenLabs, which keeps deleted data in backups for up to 30 days."
            : "Voice notes only return placeholder text until transcription is set up. You can type your notes instead."}
        {!t.localReady && " To transcribe on this Mac, run npm run tester:setup and restart the app."}
      </p>
      {error && (
        <p role="alert" className="fs-13 text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
