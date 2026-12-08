"use client";

import { OnlyWhen, StoredWhere } from "./PrivacyNote";
import { Button } from "./ui";

/**
 * Where a recording goes, shown once before the first one is sent to
 * ElevenLabs (useSpeakInto's "notice" stage). Used by "Say it" (VoiceNote)
 * and by the mic on any text box (FieldMic).
 */
export function RecordingNotice({ onNotNow, onAccept }: { onNotNow: () => void; onAccept: () => void }) {
  return (
    <div className="space-y-2 text-sm text-stone-800" role="group" aria-label="Before you record">
      <p className="font-medium">Before you record</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          Your recording is sent to ElevenLabs, a third-party transcription service, to be turned into text.
        </li>
        <li>This app does not save the audio. Only the transcript you approve is kept, <StoredWhere />.</li>
        <li>
          This app asks ElevenLabs to delete each transcript, and with it the recording, straight away.
          ElevenLabs may still keep copies in its backups for up to 30 days, and its debugging and moderation
          logs may keep data about the request. It is not zero retention.
        </li>
        <li>The ElevenLabs account for this app is set so recordings are not used to train its models.</li>
        <li>Avoid saying anything you would not want a third party to hold. You can always type instead.</li>
        <OnlyWhen hosted>
          <li>Keep each recording to about three minutes. Longer ones are too large to send.</li>
        </OnlyWhen>
      </ul>
      <div className="cc-actions pt-1">
        <Button variant="quiet" onClick={onNotNow}>
          Not now
        </Button>
        <Button variant="primary" onClick={onAccept}>
          I understand, start recording
        </Button>
      </div>
    </div>
  );
}
