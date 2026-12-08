"use client";

import { GOOGLE_BUTTONS, GOOGLE_BUTTON_WORDS, PIN_TITLE_LIMIT, type GoogleButton, type Platform } from "@/lib/platforms";
import { useSite } from "@/lib/site/store";
import type { CarouselDraft } from "@/lib/types";
import { Button, inputClass } from "./ui";

type Pin = NonNullable<CarouselDraft["pin"]>;
type Local = NonNullable<CarouselDraft["local"]>;

/**
 * What a Pinterest pin and a Google Business Profile update need besides
 * words and photos, under the caption while that platform's preview is on
 * screen: the pin's title and link, and the Google update's button and
 * link. Nothing shows for the other platforms.
 */
export function PlaceExtras({
  platform,
  draft,
  onPin,
  onLocal,
}: {
  platform: Platform;
  draft: Pick<CarouselDraft, "pin" | "local">;
  onPin: (pin: Pin) => void;
  onLocal: (local: Local) => void;
}) {
  const site = useSite().site;
  const home = site?.host ? `https://${site.host}/` : "";
  if (platform !== "pinterest" && platform !== "google") return null;

  const linkField = (link: string, set: (link: string) => void, label: string) => (
    <label className="grid gap-1 text-sm text-stone-700">
      {label}
      <input
        className={inputClass}
        value={link}
        inputMode="url"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={300}
        placeholder={home || "yourwebsite.com/journal/this-shoot"}
        onChange={(event) => set(event.target.value)}
      />
      {!link && home && (
        <span>
          <Button variant="quiet" onClick={() => set(home)}>
            Use {site?.host}
          </Button>
        </span>
      )}
    </label>
  );

  if (platform === "pinterest") {
    const pin: Pin = draft.pin ?? { title: "", link: "" };
    return (
      <div className="cc-rise grid gap-3 rounded-xl border border-[var(--field-edge)] p-3">
        <label className="grid gap-1 text-sm text-stone-700">
          <span className="flex justify-between gap-2">
            Pin title
            <span className="text-stone-500">
              {[...pin.title].length}/{PIN_TITLE_LIMIT}
            </span>
          </span>
          <input
            className={inputClass}
            value={pin.title}
            maxLength={PIN_TITLE_LIMIT}
            placeholder="Rosewood Barn wedding in the fog"
            onChange={(event) => onPin({ ...pin, title: event.target.value })}
          />
        </label>
        {linkField(pin.link, (link) => onPin({ ...pin, link }), "Where a tap on the pin goes (your blog post or website)")}
      </div>
    );
  }

  const local: Local = draft.local ?? { button: "LEARN_MORE", link: "" };
  return (
    <div className="cc-rise grid gap-3 rounded-xl border border-[var(--field-edge)] p-3">
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-sm text-stone-700">The button under the update</legend>
        <div role="radiogroup" className="flex flex-wrap gap-1.5">
          {GOOGLE_BUTTONS.map((button: GoogleButton) => (
            <button
              key={button}
              type="button"
              role="radio"
              aria-checked={local.button === button}
              className={`cc-chip ${local.button === button ? "" : "text-stone-500"}`}
              onClick={() => onLocal({ ...local, button })}
            >
              {GOOGLE_BUTTON_WORDS[button]}
            </button>
          ))}
        </div>
      </fieldset>
      {local.button === "CALL"
        ? <p className="m-0 text-sm text-stone-600">Call now uses the phone number on your Business Profile.</p>
        : linkField(local.link, (link) => onLocal({ ...local, link }), "Where the button goes")}
    </div>
  );
}
