"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, api, jsonRequest } from "@/lib/client";
import { noteWritingRules, notePlatforms } from "@/lib/companion/readContext";
import { askUpgrade } from "@/lib/planClient";
import { PAID_PLATFORMS } from "@/lib/plans";
import { PLATFORMS, PLATFORM_RULES, type Platform } from "@/lib/platforms";
import {
  DEFAULT_WRITING_RULES,
  HASHTAG_CHOICES,
  MAX_BOOK_CHARS,
  MAX_BUSINESS_CHARS,
  MAX_CTA_CHARS,
  MAX_SIGN_OFF_CHARS,
  cleanWritingRules,
  hashtagLabel,
  type EmojiRule,
  type WritingRules,
} from "@/lib/writingRules";
import { BrandMark } from "./platformIcons";
import { PLATFORMS_EVENT } from "./PostPreview";
import { Group, Row, field, hint } from "./SettingsParts";
import { Seg } from "./ui";

/**
 * Settings > Writing: the house rules every post follows (lib/writingRules.ts)
 * and where your posts go by default. Like Accessibility, each change is kept
 * the moment you make it (no Save): the words you type are saved when you
 * pause or leave the box. The server reads the rules when it writes a draft,
 * and the companion holds your captions to them.
 */

type Settings = { settings: { platforms?: Platform[]; writing?: unknown }; platformLimit?: number | null };

const EMOJI: [EmojiRule, string][] = [
  ["voice", "Match my voice"],
  ["none", "None"],
  ["few", "One or two"],
  ["some", "A few"],
];

const EMOJI_HINT: Record<EmojiRule, string> = {
  voice: "Whatever your own posts do. I learn it from them.",
  none: "Never in a caption.",
  few: "One or two where they fit.",
  some: "Three to five where they fit.",
};

/** The hashtag choices as the segmented control's keys ("voice", "0", "1"...). */
const TAGS: [string, string][] = HASHTAG_CHOICES.map((c) => [c === null ? "voice" : String(c), hashtagLabel(c)]);

/** The rules you type rather than pick. */
type WordKey = "cta" | "signOff" | "shoots" | "area" | "book";
const WORD_KEYS: WordKey[] = ["cta", "signOff", "shoots", "area", "book"];
const NO_WORDS: Record<WordKey, string> = { cta: "", signOff: "", shoots: "", area: "", book: "" };
const wordsOf = (rules: WritingRules): Record<WordKey, string> =>
  Object.fromEntries(WORD_KEYS.map((key) => [key, rules[key]])) as Record<WordKey, string>;

export function WritingRulesSection() {
  const [rules, setRules] = useState<WritingRules>(DEFAULT_WRITING_RULES);
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  // What the boxes show while you type; saved after a pause or when you leave the box.
  const [words, setWords] = useState<Record<WordKey, string>>(NO_WORDS);
  const { cta, signOff } = words;
  const typing = useRef<number | undefined>(undefined);
  const saved = useRef<WritingRules>(DEFAULT_WRITING_RULES);
  // The rules as shown right now, for saves that run after a pause (a state value there could be stale).
  const current = useRef<WritingRules>(DEFAULT_WRITING_RULES);
  const show = (next: WritingRules) => {
    current.current = next;
    setRules(next);
    noteWritingRules(next);
  };

  useEffect(() => {
    let cancelled = false;
    api<Settings>("/api/settings")
      .then((r) => {
        if (cancelled) return;
        const loaded = cleanWritingRules(r.settings.writing);
        saved.current = loaded;
        current.current = loaded;
        setRules(loaded);
        setWords(wordsOf(loaded));
        setPlatforms(r.settings.platforms?.length ? r.settings.platforms : ["instagram"]);
        setLimit(typeof r.platformLimit === "number" ? r.platformLimit : null);
      })
      .catch(() => !cancelled && setStatus({ text: "Couldn't load your writing rules. Reload to try again.", error: true }));
    return () => {
      cancelled = true;
      window.clearTimeout(typing.current);
    };
  }, []);

  /** Saves a change to the rules at once; puts the last saved rules back if it fails. */
  const save = (patch: Partial<WritingRules>) => {
    show(cleanWritingRules({ ...current.current, ...patch }));
    api<Settings>("/api/settings", jsonRequest("PATCH", { writing: patch }))
      .then((r) => {
        saved.current = cleanWritingRules(r.settings.writing);
        setStatus({ text: "Saved. Your next drafts follow these." });
      })
      .catch(() => {
        show(saved.current);
        setWords(wordsOf(saved.current));
        setStatus({ text: "Couldn't save that. Try again.", error: true });
      });
  };

  /** Saves typed words after a short pause, so every key press isn't a request. */
  const typed = (key: WordKey, value: string) => {
    setWords((now) => ({ ...now, [key]: value }));
    window.clearTimeout(typing.current);
    typing.current = window.setTimeout(() => commit(key, value), 900);
  };
  const commit = (key: WordKey, value: string) => {
    window.clearTimeout(typing.current);
    if (value.replace(/\s+/g, " ").trim() !== current.current[key]) save({ [key]: value });
  };

  /** Turns a platform on or off, keeping at least one and the plan's limits. */
  const toggle = (platform: Platform) => {
    if (!platforms) return;
    const on = platforms.includes(platform);
    if (on && platforms.length === 1) return;
    if (!on && limit !== null && PAID_PLATFORMS.includes(platform)) {
      askUpgrade({ plan: "creator", message: `${PLATFORM_RULES[platform].name} comes with Creator.` });
      return;
    }
    if (!on && limit !== null && platforms.length >= limit) {
      askUpgrade({ plan: "creator", message: `Free posts to ${limit} platforms at a time. Every platform comes with Creator.` });
      return;
    }
    const previous = platforms;
    const next = PLATFORMS.filter((p) => (p === platform ? !on : platforms.includes(p)));
    setPlatforms(next);
    notePlatforms(next);
    window.dispatchEvent(new CustomEvent(PLATFORMS_EVENT, { detail: next }));
    api("/api/settings", jsonRequest("PATCH", { platforms: next }))
      .then(() => setStatus({ text: "Saved. New posts are written for these." }))
      .catch((error) => {
        setPlatforms(previous);
        notePlatforms(previous);
        window.dispatchEvent(new CustomEvent(PLATFORMS_EVENT, { detail: previous }));
        // A plan refusal opens the upgrade sheet on its own; anything else is a real failure.
        if (!(error instanceof ApiError && error.status === 402)) setStatus({ text: "Couldn't save your platforms. Try again.", error: true });
      });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 px-1 fs-13.5 leading-snug text-[var(--ink-muted)]">
        Every post in your voice follows these, and each change is kept at once. Posts in a client&apos;s voice keep the client&apos;s own style.
      </p>
      <Group>
        <Row label="What you shoot" top>
          <input
            className={`${field} sm:max-w-[420px]`}
            value={words.shoots}
            maxLength={MAX_BUSINESS_CHARS}
            placeholder="Weddings and elopements"
            aria-label="What you shoot"
            onChange={(e) => typed("shoots", e.target.value)}
            onBlur={(e) => commit("shoots", e.target.value)}
          />
        </Row>
        <Row label="Where you work" top>
          <input
            className={`${field} sm:max-w-[420px]`}
            value={words.area}
            maxLength={MAX_BUSINESS_CHARS}
            placeholder="Sonoma County"
            aria-label="Where you work"
            onChange={(e) => typed("area", e.target.value)}
            onBlur={(e) => commit("area", e.target.value)}
          />
          <p className={hint}>Your hashtags and search words use it, so people nearby find you.</p>
        </Row>
        <Row label="Where people book you" top>
          <input
            className={`${field} sm:max-w-[420px]`}
            value={words.book}
            maxLength={MAX_BOOK_CHARS}
            placeholder="yourstudio.com/contact"
            aria-label="Where people book you"
            onChange={(e) => typed("book", e.target.value)}
            onBlur={(e) => commit("book", e.target.value)}
          />
          <p className={hint}>Your posts end with a short line pointing here. On Instagram it says &ldquo;link in bio&rdquo;, since links there don&apos;t open.</p>
        </Row>
      </Group>
      <Group>
        <Row label="Where you post" top>
          {platforms ? (
            <div role="group" aria-label="Where you post" className="flex flex-wrap gap-1.5">
              {PLATFORMS.map((platform) => {
                const on = platforms.includes(platform);
                const last = on && platforms.length === 1;
                return (
                  <button
                    key={platform}
                    type="button"
                    aria-pressed={on}
                    aria-disabled={last || undefined}
                    title={last ? "Keep at least one platform" : undefined}
                    onClick={() => toggle(platform)}
                    className={`cc-chip ${on ? "" : "text-stone-500"} ${last ? "cursor-default" : ""}`}
                  >
                    <BrandMark brand={platform} size={16} tooSmall="hide" row={PLATFORMS} />
                    {PLATFORM_RULES[platform].name}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className={hint}>Loading…</p>
          )}
          <p className={hint}>Each new social post is written and previewed for these. You can still change it on any post.</p>
        </Row>
        <Row label="Emoji" top>
          <Seg label="Emoji" value={rules.emoji} options={EMOJI} onChange={(emoji) => save({ emoji })} />
          <p key={rules.emoji} className={`${hint} cc-rise`}>{EMOJI_HINT[rules.emoji]}</p>
        </Row>
        <Row label="Hashtags" top>
          <Seg
            label="Hashtags"
            value={rules.hashtags === null ? "voice" : String(rules.hashtags)}
            options={TAGS}
            onChange={(v) => save({ hashtags: v === "voice" ? null : (Number(v) as WritingRules["hashtags"]) })}
          />
          <p className={hint}>Instagram takes 5 at most. Pinterest and Google posts never get hashtags.</p>
        </Row>
        <Row label="Call to action" top>
          <input
            className={`${field} sm:max-w-[420px]`}
            value={cta}
            maxLength={MAX_CTA_CHARS}
            placeholder="Booking 2027 weddings. Link in bio."
            aria-label="Call to action"
            onChange={(e) => typed("cta", e.target.value)}
            onBlur={(e) => commit("cta", e.target.value)}
          />
          {rules.cta ? (
            <div className="cc-rise mt-2">
              <Seg
                small
                label="How the call to action is worded"
                value={rules.ctaExact ? "exact" : "vary"}
                options={[
                  ["vary", "In my words, a little different each time"],
                  ["exact", "Word for word"],
                ]}
                onChange={(v) => save({ ctaExact: v === "exact" })}
              />
            </div>
          ) : null}
          <p className={hint}>
            {rules.cta || !rules.book
              ? "Ends your social posts and blog posts. In a week of posts, only two carry it, so it never reads like an ad."
              : "Empty, so your posts end with a short line pointing to where people book you. Write your own to say it your way."}
          </p>
        </Row>
        <Row label="Sign-off" top>
          <input
            className={field}
            value={signOff}
            maxLength={MAX_SIGN_OFF_CHARS}
            placeholder="– Your name"
            aria-label="Sign-off"
            onChange={(e) => typed("signOff", e.target.value)}
            onBlur={(e) => commit("signOff", e.target.value)}
          />
          <p className={hint}>The last line of every social post and blog post, exactly as you write it.</p>
        </Row>
      </Group>
      <p role="status" aria-live="polite" className={`min-h-5 px-1 fs-13.5 ${status?.error ? "text-red-700" : "text-[var(--ink-muted)]"}`}>
        {status && (
          <span key={status.text} className="cc-rise">
            {status.text}
          </span>
        )}
      </p>
    </div>
  );
}
