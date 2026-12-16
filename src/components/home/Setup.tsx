"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { connectWebsite } from "@/lib/site/actions";
import { VoiceNote } from "../VoiceNote";
import { Sheet } from "./Sheets";

/**
 * The two pop-ups of setup on Home (lib/firstSetup.ts): telling the shoot
 * in your own words, and where your blog lives. Same sheet as the tiles'
 * pop-ups: from the bottom on a phone, a card in the middle on a wide screen.
 */

/** "Say it my way": speak or type the shoot the way you'd tell a friend. */
export function YourWordsSheet({ start = "", onRewrite, onClose }: { start?: string; onRewrite: (words: string, how: "said" | "typed") => void; onClose: () => void }) {
  const [way, setWay] = useState<"speak" | "type">("type");
  const [text, setText] = useState(start);
  const [how, setHow] = useState<"said" | "typed">("typed");
  const [provider, setProvider] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    api<{ transcription: string }>("/api/status")
      .then((s) => on && setProvider(s.transcription))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, []);
  const words = text.trim();
  return (
    <Sheet
      title="Tell me about this shoot, your way."
      sub="Like you'd tell a friend. I'll rewrite the headline, the post, the blog and the Reel in your words. I only keep your words, never the recording."
      done="Rewrite it"
      doneDisabled={words.length < 3}
      onDone={() => onRewrite(words, how)}
      onClose={onClose}
    >
      <div className="nh-seg" role="group" aria-label="How you'll tell it">
        <button type="button" aria-pressed={way === "speak"} onClick={() => setWay("speak")}>
          Speak
        </button>
        <button type="button" aria-pressed={way === "type"} onClick={() => setWay("type")}>
          Type
        </button>
      </div>
      {way === "speak" && (
        <div className="nh-speak">
          <VoiceNote
            provider={provider}
            disabled={false}
            cues={[]}
            title="Say it out loud"
            button="Start talking"
            saveLabel="Use these words"
            intro="Who was it, and what do you remember? Ums and all."
            onSave={async (said) => {
              setText((t) => (t.trim() ? `${t.trim()} ${said}` : said));
              setHow("said");
              setWay("type");
            }}
          />
        </div>
      )}
      {way === "type" && (
        <label className="nh-field">
          <span>{how === "said" ? "This is what I heard. Fix anything I got wrong before I learn from it." : "About this shoot"}</span>
          <textarea
            value={text}
            rows={5}
            maxLength={1500}
            placeholder="Who was it, and what do you remember?"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      )}
    </Sheet>
  );
}

/** "Add my website": its address, then the blog takes the site's look. */
export function WebsiteSheet({ onSaved, onClose }: { onSaved: (host: string) => void; onClose: () => void }) {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!address.trim() || busy) return;
    setBusy(true);
    setError("");
    const problem = await connectWebsite(address.trim());
    setBusy(false);
    if (problem) setError(problem);
    else onSaved(hostOf(address));
  };
  return (
    <Sheet
      title="Where does your blog live?"
      sub="I'll show the blog on your own site, in its look. I only read the public page, like a link preview."
      done={busy ? "Looking…" : "Find it"}
      doneDisabled={!address.trim() || busy}
      onDone={() => void save()}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="nh-field">
          <span>Your website</span>
          <input
            type="url"
            inputMode="url"
            autoComplete="url"
            placeholder="yourstudio.com"
            value={address}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "nh-site-error" : undefined}
            onChange={(e) => setAddress(e.target.value)}
          />
        </label>
        {error && (
          <p id="nh-site-error" className="nh-error" role="alert">
            {error}
          </p>
        )}
        {busy && (
          <p className="nh-voice" role="status">
            Looking at your site…
          </p>
        )}
      </form>
    </Sheet>
  );
}

/** "https://www.yourstudio.com/blog" → "yourstudio.com". Pure. */
export function hostOf(address: string): string {
  return address
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();
}
