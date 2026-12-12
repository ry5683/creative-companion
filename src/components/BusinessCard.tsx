"use client";

import { useEffect, useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import { companionReact } from "@/lib/companion/store";
import { MAX_BOOK_CHARS, MAX_BUSINESS_CHARS, cleanWritingRules, knowsBusiness } from "@/lib/writingRules";
import { QuickStartCard } from "./QuickStart";
import { Button, inputClass } from "./ui";

/**
 * Home's one ask. Until the app knows your business (what you shoot, where
 * you work, where people book you), it asks for that: it's what turns a nice
 * caption into one that brings work (local search words, hashtags, a booking
 * line; lib/writingRules.ts). Once it knows, or you say "Not now" for this
 * visit, the voice card (QuickStartCard) takes its place. Never both at once.
 */

const LATER_KEY = "cc-business-later";

function saidLater(): boolean {
  try {
    return window.sessionStorage.getItem(LATER_KEY) === "1";
  } catch {
    return false;
  }
}

type Fields = { shoots: string; area: string; book: string };

export function HomeAsk() {
  /** null while loading; "ask" shows the business card; "voice" hands over to the voice card. */
  const [show, setShow] = useState<"ask" | "thanks" | "voice" | null>(null);
  const [fields, setFields] = useState<Fields>({ shoots: "", area: "", book: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<{ settings: { writing?: unknown } }>("/api/settings")
      .then((r) => {
        if (!live) return;
        setShow(knowsBusiness(cleanWritingRules(r.settings.writing)) || saidLater() ? "voice" : "ask");
      })
      // Settings unreadable: don't ask for something we couldn't save.
      .catch(() => live && setShow("voice"));
    return () => {
      live = false;
    };
  }, []);

  if (show === null) return null;
  if (show === "voice") return <QuickStartCard />;
  if (show === "thanks") {
    return (
      <section className="cc-card cc-rise" aria-live="polite">
        <h2>Got it</h2>
        <p className="cc-sub m-0">Your next posts use your area in their search words and hashtags, and end by pointing people to where they book you. Change it any time in Settings › Writing.</p>
      </section>
    );
  }

  const ready = !!(fields.shoots.trim() || fields.area.trim() || fields.book.trim());
  const set = (key: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement>) => setFields((now) => ({ ...now, [key]: e.target.value }));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings", jsonRequest("PATCH", { writing: fields }));
      companionReact("joy");
      setShow("thanks");
    } catch {
      setError("Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cc-card cc-rise" aria-labelledby="biz-card">
      <h2 id="biz-card">Three things so your posts bring you work</h2>
      <p className="cc-sub m-0">I&apos;ll use them in every post: words people nearby search for, hashtags that fit, and a short line telling them where to book.</p>
      <form
        className="grid gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) void save();
        }}
      >
        <label className="grid gap-1">
          <span className="fs-13.5 font-medium">What you shoot</span>
          <input className={inputClass} value={fields.shoots} maxLength={MAX_BUSINESS_CHARS} placeholder="Weddings and elopements" onChange={set("shoots")} />
        </label>
        <label className="grid gap-1">
          <span className="fs-13.5 font-medium">Where you work</span>
          <input className={inputClass} value={fields.area} maxLength={MAX_BUSINESS_CHARS} placeholder="Sonoma County" onChange={set("area")} />
        </label>
        <label className="grid gap-1">
          <span className="fs-13.5 font-medium">Where people book you</span>
          <input className={inputClass} value={fields.book} maxLength={MAX_BOOK_CHARS} placeholder="yourstudio.com/contact" onChange={set("book")} />
        </label>
        {error && (
          <p role="alert" className="cc-rise m-0 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="cc-actions">
          <Button
            type="button"
            variant="quiet"
            onClick={() => {
              try {
                window.sessionStorage.setItem(LATER_KEY, "1");
              } catch {
                /* private mode: it just asks again next time */
              }
              setShow("voice");
            }}
          >
            Not now
          </Button>
          <Button type="submit" variant="primary" disabled={!ready || busy}>
            {busy ? "Saving…" : "Use these"}
          </Button>
        </div>
      </form>
    </section>
  );
}
